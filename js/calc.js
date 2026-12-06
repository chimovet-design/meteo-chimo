/* METEO CV · cálculo climático y bioclimático.
   Funciones puras: entran normales mensuales y salen índices. Sin red ni DOM,
   para poder probarlas en Node (tests/calc.test.js). */
(function (root) {
  "use strict";

  const MESES = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio",
    "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];
  const DIAS_MES = [31, 28.25, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  const GRADIENTE = 0.0065; // °C por metro (0,65 °C/100 m)

  const r1 = (x) => (x == null || !isFinite(x) ? null : Math.round(x * 10) / 10);
  const r2 = (x) => (x == null || !isFinite(x) ? null : Math.round(x * 100) / 100);
  const sum = (a) => a.reduce((s, v) => s + v, 0);
  const mean = (a) => sum(a) / a.length;

  /* Normales mensuales: {T, TM, Tm, P, Tabs?} con arrays de 12 valores (°C, mm). */
  function validarNormales(n) {
    for (const k of ["T", "TM", "Tm", "P"]) {
      if (!Array.isArray(n[k]) || n[k].length !== 12 || n[k].some((v) => v == null || !isFinite(v)))
        throw new Error(`Normales incompletas: falta ${k} en algún mes`);
    }
    return n;
  }

  /* Traslada las temperaturas de la altitud de origen a la del ámbito.
     La precipitación no se corrige: no hay un gradiente pluviométrico general fiable. */
  function corregirAltitud(n, zOrigen, zDestino) {
    if (zOrigen == null || zDestino == null) return { ...n, correccion: null };
    const dT = -GRADIENTE * (zDestino - zOrigen);
    const f = (a) => (a ? a.map((v) => (v == null ? null : v + dT)) : a);
    return {
      ...n, T: f(n.T), TM: f(n.TM), Tm: f(n.Tm), Tabs: f(n.Tabs),
      correccion: { z_origen_m: Math.round(zOrigen), z_destino_m: Math.round(zDestino),
        delta_T_C: r2(dT), gradiente_C_100m: 0.65 },
    };
  }

  /* Duración astronómica del día a mitad de mes (FAO-56, ec. 24, 25 y 34). */
  function horasLuz(latDeg, mes) {
    const J = Math.round(30.4 * (mes + 1) - 15);
    const dec = 0.409 * Math.sin((2 * Math.PI * J) / 365 - 1.39);
    const phi = (latDeg * Math.PI) / 180;
    const ws = Math.acos(Math.max(-1, Math.min(1, -Math.tan(phi) * Math.tan(dec))));
    return (24 / Math.PI) * ws;
  }

  /* ETP de Thornthwaite (1948) con corrección por horas de luz y días del mes. */
  function etpThornthwaite(T, lat) {
    const I = sum(T.map((t) => (t > 0 ? Math.pow(t / 5, 1.514) : 0)));
    const a = 6.75e-7 * I ** 3 - 7.71e-5 * I ** 2 + 1.792e-2 * I + 0.49239;
    return T.map((t, i) => {
      let e;
      if (t <= 0) e = 0;
      else if (t >= 26.5) e = -415.85 + 32.24 * t - 0.43 * t * t; // tabla de Thornthwaite para T ≥ 26,5 °C
      else e = 16 * Math.pow((10 * t) / I, a);
      return e * (horasLuz(lat, i) / 12) * (DIAS_MES[i] / 30);
    });
  }

  /* Balance hídrico climático (Thornthwaite-Mather simplificado, cubeta).
     La reserva inicial se busca iterando el ciclo anual hasta que se estabiliza,
     en lugar de suponer el suelo lleno en enero. */
  function balanceHidrico(P, ETP, cap = 100) {
    let R = cap;
    let filas = [];
    for (let vuelta = 0; vuelta < 20; vuelta++) {
      const R0 = R;
      filas = [];
      for (let i = 0; i < 12; i++) {
        const d = P[i] - ETP[i];
        let etr, def = 0, exc = 0, var_ = 0;
        if (d >= 0) {
          const rec = Math.min(cap - R, d);
          R += rec; var_ = rec; exc = d - rec; etr = ETP[i];
        } else {
          const ext = Math.min(R, -d);
          R -= ext; var_ = -ext; etr = P[i] + ext; def = ETP[i] - etr;
        }
        filas.push({ P: P[i], ETP: ETP[i], R, VR: var_, ETR: etr, D: def, S: exc });
      }
      if (Math.abs(R - R0) < 0.01) break;
    }
    return filas;
  }

  const TERMOTIPOS = [ // Rivas-Martínez et al. (2011), macrobioclima mediterráneo
    { n: "Inframediterráneo", itc: 450, tp: 2450 },
    { n: "Termomediterráneo", itc: 350, tp: 2150 },
    { n: "Mesomediterráneo", itc: 220, tp: 1500 },
    { n: "Supramediterráneo", itc: 120, tp: 900 },
    { n: "Oromediterráneo", itc: -Infinity, tp: 450 },
    { n: "Crioromediterráneo", itc: -Infinity, tp: 0 },
  ];
  const OMBROTIPOS = [
    { n: "ultrahiperárido", max: 0.2 }, { n: "hiperárido", max: 0.4 }, { n: "árido", max: 1.0 },
    { n: "semiárido", max: 2.0 }, { n: "seco", max: 3.6 }, { n: "subhúmedo", max: 6.0 },
    { n: "húmedo", max: 12.0 }, { n: "hiperhúmedo", max: 24.0 }, { n: "ultrahiperhúmedo", max: Infinity },
  ];

  /* Índice de termicidad compensado: solo se corrige fuera del intervalo 9 ≤ Ic ≤ 18. */
  function termicidadCompensada(It, Ic) {
    if (Ic >= 9 && Ic <= 18) return { Itc: It, C: 0 };
    if (Ic < 9) { const C = -10 * (9 - Ic); return { Itc: It + C, C }; }
    const tramo = (lo, hi, k) => Math.max(0, Math.min(Ic, hi) - lo) * k;
    const C = tramo(18, 21, 5) + tramo(21, 28, 15) + tramo(28, 46, 25) + tramo(46, Infinity, 30);
    return { Itc: It + C, C };
  }

  function rivasMartinez(n) {
    const { T, TM, Tm, P } = n;
    const Tanual = mean(T);
    const iFrio = T.indexOf(Math.min(...T));
    const iCalido = T.indexOf(Math.max(...T));
    const m = Tm[iFrio], M = TM[iFrio];
    const It = 10 * (Tanual + m + M);
    const Ic = T[iCalido] - T[iFrio];
    const { Itc, C } = termicidadCompensada(It, Ic);
    const Tp = 10 * sum(T.filter((t) => t > 0));
    const Pp = sum(P.filter((_, i) => T[i] > 0));
    const Io = Tp > 0 ? (10 * Pp) / Tp : null;
    // Ios2: bimestre más cálido del trimestre estival (junio-agosto)
    const pares = [[5, 6], [6, 7]].map(([a, b]) => ({ a, b, t: T[a] + T[b] }));
    const bim = pares.sort((x, y) => y.t - x.t)[0];
    const Ios2 = (10 * (P[bim.a] + P[bim.b])) / (10 * (T[bim.a] + T[bim.b]));
    const mediterraneo = Ios2 <= 2.0;

    let termotipo;
    if (Itc >= 120) termotipo = TERMOTIPOS.find((x) => Itc >= x.itc).n;
    else termotipo = TERMOTIPOS.slice(3).find((x) => Tp >= x.tp).n;
    const ombrotipo = Io == null ? null : OMBROTIPOS.find((x) => Io < x.max).n;
    return {
      T: r1(Tanual), m: r1(m), M: r1(M), mes_frio: MESES[iFrio], mes_calido: MESES[iCalido],
      It: Math.round(It), Ic: r1(Ic), compensacion_C: Math.round(C), Itc: Math.round(Itc),
      Tp: Math.round(Tp), Pp: Math.round(Pp), Io: r2(Io), Ios2: r2(Ios2),
      macrobioclima: mediterraneo ? "Mediterráneo" : "No mediterráneo (Ios2 > 2)",
      termotipo: mediterraneo ? termotipo : null,
      ombrotipo,
      piso_bioclimatico: mediterraneo ? `${termotipo} ${ombrotipo}` : null,
      criterio_termotipo: Itc >= 120 ? "Itc" : "Tp (Itc < 120)",
    };
  }

  function clasificarThornthwaite(Im) {
    const t = [[100, "A", "perhúmedo"], [80, "B4", "húmedo"], [60, "B3", "húmedo"], [40, "B2", "húmedo"],
      [20, "B1", "húmedo"], [0, "C2", "subhúmedo húmedo"], [-20, "C1", "subhúmedo seco"],
      [-40, "D", "semiárido"], [-Infinity, "E", "árido"]];
    const f = t.find(([lim]) => Im >= lim);
    return { clave: f[1], tipo: f[2] };
  }

  function estacionalidad(P) {
    const est = { Invierno: P[11] + P[0] + P[1], Primavera: P[2] + P[3] + P[4],
      Verano: P[5] + P[6] + P[7], Otoño: P[8] + P[9] + P[10] };
    const orden = Object.entries(est).sort((a, b) => b[1] - a[1]);
    return { por_estacion_mm: Object.fromEntries(Object.entries(est).map(([k, v]) => [k, Math.round(v)])),
      regimen: orden.map(([k]) => k[0]).join(""), orden: orden.map(([k]) => k) };
  }

  /* Rachas de meses consecutivos (circular) que cumplen una condición. */
  function periodos(flags) {
    const idx = flags.map((f, i) => (f ? i : -1)).filter((i) => i >= 0);
    if (!idx.length) return [];
    if (idx.length === 12) return [{ desde: MESES[0], hasta: MESES[11], meses: 12 }];
    let start = flags.findIndex((f, i) => f && !flags[(i + 11) % 12]);
    const out = [];
    for (let k = 0, i = start; k < 12; k++, i = (i + 1) % 12) {
      if (flags[i] && !flags[(i + 11) % 12]) out.push({ ini: i, n: 0 });
      if (flags[i]) out[out.length - 1].n++;
    }
    return out.map((p) => ({ desde: MESES[p.ini], hasta: MESES[(p.ini + p.n - 1) % 12], meses: p.n }));
  }

  /* Heladas a partir de normales (criterio de Emberger) y, si hay serie diaria, de la serie. */
  function heladas(n, diario) {
    const segura = n.Tm.map((t) => t <= 0);
    const probable = n.Tabs ? n.Tabs.map((t, i) => t != null && t <= 0 && !segura[i]) : null;
    const out = {
      meses_helada_segura: MESES.filter((_, i) => segura[i]),
      meses_helada_probable: probable ? MESES.filter((_, i) => probable[i]) : null,
      criterio: "Emberger: helada segura si la media de mínimas ≤ 0 °C; probable si la mínima absoluta media ≤ 0 °C",
    };
    if (diario && diario.fechas && diario.fechas.length > 365 * 5) Object.assign(out, heladasDiarias(diario));
    return out;
  }

  function heladasDiarias({ fechas, tmin }) {
    const anos = {};
    fechas.forEach((f, i) => {
      const t = tmin[i];
      if (t == null) return;
      const d = new Date(f + "T12:00:00Z");
      // año agrícola de heladas: de julio a junio, para no partir el invierno
      const y = d.getUTCMonth() >= 6 ? d.getUTCFullYear() : d.getUTCFullYear() - 1;
      const a = (anos[y] = anos[y] || { dias: 0, n: 0, primera: null, ultima: null });
      a.n++;
      if (t <= 0) {
        a.dias++;
        const dj = Math.round((d - Date.UTC(y, 6, 1)) / 864e5); // días desde el 1 de julio
        if (a.primera == null || dj < a.primera) a.primera = dj;
        if (a.ultima == null || dj > a.ultima) a.ultima = dj;
      }
    });
    const completos = Object.values(anos).filter((a) => a.n >= 360);
    if (!completos.length) return {};
    const conHel = completos.filter((a) => a.dias > 0);
    const fecha = (dj) => {
      const d = new Date(Date.UTC(2001, 6, 1) + Math.round(dj) * 864e5);
      return `${d.getUTCDate()} de ${MESES[d.getUTCMonth()].toLowerCase()}`;
    };
    const pIni = conHel.length ? mean(conHel.map((a) => a.primera)) : null;
    const pFin = conHel.length ? mean(conHel.map((a) => a.ultima)) : null;
    return {
      dias_helada_ano: r1(mean(completos.map((a) => a.dias))),
      anos_con_helada_pct: Math.round((100 * conHel.length) / completos.length),
      primera_helada_media: pIni == null ? null : fecha(pIni),
      ultima_helada_media: pFin == null ? null : fecha(pFin),
      periodo_libre_heladas_dias: pIni == null ? 365 : Math.round(365 - (pFin - pIni)),
      anos_analizados: completos.length,
    };
  }

  /* Normales mensuales a partir de una serie diaria (Open-Meteo u otra). */
  function normalesDesdeDiario({ fechas, tmed, tmax, tmin, prec }) {
    const acc = Array.from({ length: 12 }, () => ({ T: [], TM: [], Tm: [], Pm: {}, abs: {} }));
    fechas.forEach((f, i) => {
      const y = +f.slice(0, 4), m = +f.slice(5, 7) - 1, a = acc[m];
      if (tmed[i] != null) a.T.push(tmed[i]);
      if (tmax[i] != null) a.TM.push(tmax[i]);
      if (tmin[i] != null) {
        a.Tm.push(tmin[i]);
        a.abs[y] = Math.min(a.abs[y] ?? Infinity, tmin[i]);
      }
      if (prec[i] != null) a.Pm[y] = (a.Pm[y] || 0) + prec[i];
    });
    return {
      T: acc.map((a) => mean(a.T)), TM: acc.map((a) => mean(a.TM)), Tm: acc.map((a) => mean(a.Tm)),
      P: acc.map((a) => mean(Object.values(a.Pm))), Tabs: acc.map((a) => mean(Object.values(a.abs))),
      anos: new Set(fechas.map((f) => f.slice(0, 4))).size,
    };
  }

  /* Ficha completa a partir de normales ya trasladadas a la altitud del ámbito. */
  function analizar(n, { lat, capacidadSuelo = 100, diario = null } = {}) {
    validarNormales(n);
    const etp = etpThornthwaite(n.T, lat);
    const bal = balanceHidrico(n.P, etp, capacidadSuelo);
    const P = sum(n.P), ETP = sum(etp), D = sum(bal.map((b) => b.D)), S = sum(bal.map((b) => b.S));
    const Ih = (100 * S) / ETP, Ia = (100 * D) / ETP, Im = Ih - 0.6 * Ia;
    const T = mean(n.T);
    const iCal = n.T.indexOf(Math.max(...n.T)), iFr = n.T.indexOf(Math.min(...n.T));
    const Mk = n.TM[iCal] + 273.15, mk = n.Tm[iFr] + 273.15;
    const seco = n.P.map((p, i) => p < 2 * n.T[i]);
    const mensual = MESES.map((mes, i) => ({
      mes, T: r1(n.T[i]), TM: r1(n.TM[i]), Tm: r1(n.Tm[i]), Tabs: n.Tabs ? r1(n.Tabs[i]) : null,
      P: r1(n.P[i]), ETP: r1(etp[i]), ETR: r1(bal[i].ETR), reserva: r1(bal[i].R),
      deficit: r1(bal[i].D), excedente: r1(bal[i].S), seco_gaussen: seco[i],
    }));
    const tc = clasificarThornthwaite(Im);
    return {
      mensual,
      anual: {
        T: r1(T), TM_mes_calido: r1(n.TM[iCal]), Tm_mes_frio: r1(n.Tm[iFr]),
        T_max_mensual: r1(Math.max(...n.T)), T_min_mensual: r1(Math.min(...n.T)),
        P: Math.round(P), ETP: Math.round(ETP), ETR: Math.round(sum(bal.map((b) => b.ETR))),
        deficit: Math.round(D), excedente: Math.round(S),
      },
      indices: {
        rivas_martinez: rivasMartinez(n),
        thornthwaite: { Ih: r1(Ih), Ia: r1(Ia), Im: r1(Im), ...tc, capacidad_suelo_mm: capacidadSuelo },
        martonne: r1(P / (T + 10)),
        martonne_tipo: [[60, "perhúmedo"], [30, "húmedo"], [20, "subhúmedo"], [10, "semiárido"], [5, "semidesértico"], [-Infinity, "desértico"]]
          .find(([l]) => P / (T + 10) >= l)[1],
        lang: r1(P / T),
        dantin_revenga: r2((100 * T) / P),
        emberger_Q2: r1((2000 * P) / (Mk * Mk - mk * mk)),
      },
      sequia: { meses_secos_gaussen: seco.filter(Boolean).length, periodos_secos: periodos(seco) },
      estacionalidad: estacionalidad(n.P),
      heladas: heladas(n, diario),
    };
  }

  /* ---------- estadísticas de la serie diaria ---------- */
  const SECTORES = ["N", "NE", "E", "SE", "S", "SO", "O", "NO"];
  const fechaTxt = (f) => { const d = new Date(f + "T12:00:00Z"); return `${d.getUTCDate()} de ${MESES[d.getUTCMonth()].toLowerCase()} de ${d.getUTCFullYear()}`; };

  /* Año a año: T, P, ETP y déficit (Thornthwaite con los meses de ese año) y días señalados. */
  function serieAnual(d, lat, cap = 100) {
    const anos = {};
    d.fechas.forEach((f, i) => {
      const y = +f.slice(0, 4), m = +f.slice(5, 7) - 1;
      const a = (anos[y] = anos[y] || { dias: 0, T: Array.from({ length: 12 }, () => []), P: Array(12).fill(0), Pn: Array(12).fill(0), hel: 0, c35: 0, tro: 0, llu: 0, pmax: 0, tmax: -99, tmin: 99 });
      a.dias++;
      if (d.tmed[i] != null) a.T[m].push(d.tmed[i]);
      if (d.prec[i] != null) { a.P[m] += d.prec[i]; a.Pn[m]++; if (d.prec[i] >= 1) a.llu++; a.pmax = Math.max(a.pmax, d.prec[i]); }
      if (d.tmin[i] != null) { if (d.tmin[i] <= 0) a.hel++; if (d.tmin[i] >= 20) a.tro++; a.tmin = Math.min(a.tmin, d.tmin[i]); }
      if (d.tmax[i] != null) { if (d.tmax[i] >= 35) a.c35++; a.tmax = Math.max(a.tmax, d.tmax[i]); }
    });
    return Object.entries(anos).filter(([, a]) => a.dias >= 360 && a.T.every((t) => t.length >= 25)).map(([y, a]) => {
      const T = a.T.map(mean);
      const etp = etpThornthwaite(T, lat);
      const bal = balanceHidrico(a.P, etp, cap);
      return { ano: +y, T: r1(mean(T)), P: Math.round(sum(a.P)), ETP: Math.round(sum(etp)), deficit: Math.round(sum(bal.map((b) => b.D))),
        meses_secos: a.P.filter((p, i) => p < 2 * T[i]).length, dias_helada: a.hel, dias_35: a.c35, noches_tropicales: a.tro,
        dias_lluvia: a.llu, p_max_24h: r1(a.pmax), t_max_abs: r1(a.tmax), t_min_abs: r1(a.tmin) };
    });
  }

  /* Extremos absolutos, días señalados por mes y rachas secas. */
  function extremos(d) {
    const nAnos = new Set(d.fechas.map((f) => f.slice(0, 4))).size || 1;
    const porMes = Array.from({ length: 12 }, () => ({ hel: 0, c30: 0, c35: 0, tro: 0, llu: 0, nie: 0 }));
    let tmax = { v: -99 }, tmin = { v: 99 }, pmax = { v: -1 }, racha = 0, rachaMax = { n: 0 }, ini = null;
    const rachasAno = {};
    d.fechas.forEach((f, i) => {
      const m = +f.slice(5, 7) - 1, pm = porMes[m];
      const x = d.tmax[i], n = d.tmin[i], p = d.prec[i];
      if (n != null) { if (n <= 0) pm.hel++; if (n >= 20) pm.tro++; if (n < tmin.v) tmin = { v: n, f }; }
      if (x != null) { if (x >= 30) pm.c30++; if (x >= 35) pm.c35++; if (x > tmax.v) tmax = { v: x, f }; }
      if (p != null) {
        if (p >= 1) pm.llu++;
        if (p > pmax.v) pmax = { v: p, f };
        if (p < 1) { if (!racha) ini = f; racha++; } else racha = 0;
        if (racha > rachaMax.n) rachaMax = { n: racha, ini, fin: f };
        const y = f.slice(0, 4); rachasAno[y] = Math.max(rachasAno[y] || 0, racha);
      }
      if (d.nieve && d.nieve[i] != null && d.nieve[i] >= 0.5) pm.nie++;
    });
    const r = (k) => porMes.map((p) => r1(p[k] / nAnos));
    const tot = (k) => r1(porMes.reduce((s, p) => s + p[k], 0) / nAnos);
    return {
      t_max_abs: { valor: r1(tmax.v), fecha: tmax.f, texto: fechaTxt(tmax.f) },
      t_min_abs: { valor: r1(tmin.v), fecha: tmin.f, texto: fechaTxt(tmin.f) },
      p_max_24h: { valor: r1(pmax.v), fecha: pmax.f, texto: fechaTxt(pmax.f) },
      racha_seca_max: { dias: rachaMax.n, desde: rachaMax.ini, hasta: rachaMax.fin, texto: rachaMax.ini ? (rachaMax.ini.slice(0, 4) === rachaMax.fin.slice(0, 4) ? `del ${fechaTxt(rachaMax.ini).replace(/ de \d{4}$/, "")} al ${fechaTxt(rachaMax.fin)}` : `del ${fechaTxt(rachaMax.ini)} al ${fechaTxt(rachaMax.fin)}`) : null },
      racha_seca_media_anual: r1(mean(Object.values(rachasAno))),
      mensual: { dias_helada: r("hel"), dias_30: r("c30"), dias_35: r("c35"), noches_tropicales: r("tro"), dias_lluvia_1mm: r("llu"), dias_nieve: d.nieve ? r("nie") : null },
      anual: { dias_helada: tot("hel"), dias_30: tot("c30"), dias_35: tot("c35"), noches_tropicales: tot("tro"), dias_lluvia_1mm: tot("llu"), dias_nieve: d.nieve ? tot("nie") : null },
      criterio: "Helada: mínima ≤ 0 °C; noche tropical: mínima ≥ 20 °C; día de lluvia: ≥ 1 mm; día de nieve: ≥ 0,5 cm de nieve; racha seca: días seguidos con menos de 1 mm.",
    };
  }

  /* Rosa de vientos (8 rumbos) con la dirección dominante diaria; velocidad y humedad mensuales. */
  function vientoHumedad(d) {
    const out = {};
    if (d.dir && d.dir.some((v) => v != null)) {
      const cnt = Array(8).fill(0), vel = Array(8).fill(0);
      let n = 0;
      d.dir.forEach((g, i) => {
        if (g == null) return;
        const s = Math.round(((g % 360) + 360) % 360 / 45) % 8;
        cnt[s]++; vel[s] += d.vmax && d.vmax[i] != null ? d.vmax[i] : 0; n++;
      });
      const est = (ms) => {
        const c = Array(8).fill(0);
        d.dir.forEach((g, i) => { if (g != null && ms.includes(+d.fechas[i].slice(5, 7))) c[Math.round(((g % 360) + 360) % 360 / 45) % 8]++; });
        return SECTORES[c.indexOf(Math.max(...c))];
      };
      out.viento = {
        rosa: SECTORES.map((s, i) => ({ rumbo: s, frecuencia_pct: r1((100 * cnt[i]) / n), racha_media_kmh: cnt[i] ? r1(vel[i] / cnt[i]) : null })),
        dominante: SECTORES[cnt.indexOf(Math.max(...cnt))],
        dominante_por_estacion: { invierno: est([12, 1, 2]), primavera: est([3, 4, 5]), verano: est([6, 7, 8]), otono: est([9, 10, 11]) },
        criterio: "Dirección dominante de cada día (de donde sopla el viento) a 10 m; velocidad: máxima diaria a 10 m.",
      };
    }
    const mens = (arr, agg) => {
      if (!arr || !arr.some((v) => v != null)) return null;
      const acc = Array.from({ length: 12 }, () => ({}));
      d.fechas.forEach((f, i) => {
        if (arr[i] == null) return;
        const y = f.slice(0, 4), m = +f.slice(5, 7) - 1, a = (acc[m][y] = acc[m][y] || { s: 0, n: 0 });
        a.s += arr[i]; a.n++;
      });
      return acc.map((o) => { const v = Object.values(o); return v.length ? r1(mean(v.map((a) => (agg === "sum" ? a.s : a.s / a.n)))) : null; });
    };
    out.humedad_relativa_pct = mens(d.hr, "mean");
    out.eto_fao56_mm = mens(d.eto, "sum");
    out.viento_max_medio_kmh = mens(d.vmax, "mean");
    out.nieve_cm = mens(d.nieve, "sum");
    return out;
  }

  /* Diferencias de un periodo frente a la normal (misma fuente y mismo punto). */
  function anomalias(per, nor) {
    const z = (x) => (Math.abs(x) < 0.05 ? 0 : r1(x));
    const m = MESES.map((mes, i) => ({ mes, dT: z(per.T[i] - nor.T[i]), P_periodo: Math.round(per.P[i]), P_normal: Math.round(nor.P[i]),
      dP_pct: nor.P[i] > 0 ? Math.round((100 * (per.P[i] - nor.P[i])) / nor.P[i]) : null }));
    const Tp = mean(per.T), Tn = mean(nor.T), Pp = sum(per.P), Pn = sum(nor.P);
    return { mensual: m, anual: { T_periodo: r1(Tp), T_normal: r1(Tn), dT: z(Tp - Tn), P_periodo: Math.round(Pp), P_normal: Math.round(Pn), dP_pct: Math.round((100 * (Pp - Pn)) / Pn) } };
  }

  const API = { MESES, GRADIENTE, serieAnual, extremos, vientoHumedad, anomalias, corregirAltitud, etpThornthwaite, balanceHidrico, rivasMartinez,
    termicidadCompensada, normalesDesdeDiario, heladas, heladasDiarias, periodos, analizar, horasLuz };
  if (typeof module !== "undefined" && module.exports) module.exports = API;
  else root.Calc = API;
})(typeof self !== "undefined" ? self : this);
