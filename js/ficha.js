/* METEO-Chimo · genera la ficha climática de un coto o municipio:
   ámbito → altitud → fuentes (AEMET y ERA5-Land) → cálculo → gráficos → texto → JSON. */
(function (root) {
  "use strict";
  const { Calc, Geo, Fuentes, Graficos } = root;
  const VERSION = "2.2.9";
  const UMBRAL = { km: 20, dz: 400 }; // estación AEMET aceptable como fuente principal

  const mediaArr = (a) => a.reduce((s, v) => s + v, 0) / a.length;
  const sumaArr = (a) => a.reduce((s, v) => s + v, 0);
  const fmt = (x, d = 1) => (x == null ? "–" : Number(x).toLocaleString("es-ES", { minimumFractionDigits: d, maximumFractionDigits: d }));
  const minus = (s) => s.toLowerCase();
  const lista = (a) => (a.length <= 1 ? a.join("") : a.slice(0, -1).join(", ") + (a.some((x) => / y /.test(x)) ? ", y " : " y ") + a[a.length - 1]);
  const percentil = (a, p) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
  const MENORES = new Set(["de", "del", "la", "las", "el", "los", "y", "i", "d", "l", "dels", "les"]);
  const tc = (s) => String(s || "").toLowerCase().replace(/(^|[\s\-'(/])(\p{L}+)/gu, (a, b, w) =>
    b + (b && MENORES.has(w) ? w : w[0].toUpperCase() + w.slice(1)));

  /* ---------- periodo ----------
     {normal:true} = normales 1991-2020; si no, {ini:"AAAA-MM", fin:"AAAA-MM"} */
  const MES_N = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
  function normalizarPeriodo(p) {
    if (!p || p.normal) return { normal: true, ini: "1991-01", fin: "2020-12", etiqueta: "1991-2020", anos: 30 };
    const ini = p.ini, fin = p.fin;
    if (!/^\d{4}-\d{2}$/.test(ini) || !/^\d{4}-\d{2}$/.test(fin) || ini > fin) throw new Error("El periodo elegido no es válido.");
    const meses = (+fin.slice(0, 4) - +ini.slice(0, 4)) * 12 + (+fin.slice(5) - +ini.slice(5)) + 1;
    if (meses < 12) throw new Error("El periodo debe abarcar al menos 12 meses para poder calcular los índices.");
    // ERA5 se publica con unos 5 días de retraso: el último mes debe estar cerrado
    const hoy = new Date(), lim = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate() - 6);
    const finMes = new Date(+fin.slice(0, 4), +fin.slice(5), 0);
    if (finMes > lim) {
      const ult = new Date(lim.getFullYear(), lim.getMonth(), 0);
      throw new Error(`Aún no hay datos completos de ${MES_N[+fin.slice(5) - 1]} de ${fin.slice(0, 4)}. El último mes disponible es ${MES_N[ult.getMonth()]} de ${ult.getFullYear()}.`);
    }
    const y0 = ini.slice(0, 4), y1 = fin.slice(0, 4);
    const anual = ini.endsWith("-01") && fin.endsWith("-12");
    const etiqueta = anual ? (y0 === y1 ? y0 : `${y0}-${y1}`) : `${MES_N[+ini.slice(5) - 1]} de ${y0} a ${MES_N[+fin.slice(5) - 1]} de ${y1}`;
    return { normal: false, ini, fin, etiqueta, anos: Math.round(meses / 12 * 10) / 10, meses };
  }
  const finDeMes = (ym) => { const d = new Date(+ym.slice(0, 4), +ym.slice(5), 0); return `${ym}-${String(d.getDate()).padStart(2, "0")}`; };

  /* ---------- 1. ámbito ---------- */
  async function ambito(tipo, consulta) {
    if (tipo === "coto") {
      const { coto, parecidos } = Geo.buscarCoto(consulta);
      if (!coto) {
        const e = new Error(parecidos.length ? "Hay varios cotos que encajan; elige uno." : `No encuentro el coto «${consulta}» en la cartografía cargada.`);
        e.parecidos = parecidos; throw e;
      }
      return { tipo: "coto", matricula: coto.m, denominacion: coto.n, tipo_coto: coto.tipo, clase: coto.clase,
        aprovechamiento: coto.aprov, titular: coto.titular, terminos_municipales: coto.tm.map(tc), provincia: tc(coto.prov),
        comarca: coto.comarca, cercado: coto.cercado, superficie_ha: coto.sup, perimetro_m: coto.per,
        superficie_cinegetica_ha: coto.scon, superficie_forestal_ha: coto.sfor, geom: coto.g,
        nombre_corto: `${coto.n} (${coto.m})` };
    }
    const mun = await Fuentes.municipio(consulta);
    const cotos = Geo.capa() ? Geo.cotosDeMunicipio(mun.nombre, mun.geom) : [];
    return { tipo: "municipio", municipio: mun.nombre, provincia: mun.provincia, superficie_ha: Math.round(Geo.area(mun.geom) / 1e4),
      cotos_en_el_termino: cotos.map((c) => ({ matricula: c.m, denominacion: c.n })), geom: mun.geom, osm: mun.osm,
      nombre_corto: `término municipal de ${mun.nombre}` };
  }

  /* ---------- 2. altitud ---------- */
  async function relieve(geom) {
    const pts = Geo.muestrear(geom, 100);
    const z = (await Fuentes.altitudes(pts)).filter((v) => v != null && isFinite(v));
    const media = z.reduce((s, v) => s + v, 0) / z.length;
    return { media_m: Math.round(media), min_m: Math.round(Math.min(...z)), max_m: Math.round(Math.max(...z)),
      p10_m: Math.round(percentil(z, 0.1)), p90_m: Math.round(percentil(z, 0.9)), puntos: z.length,
      fuente: "Open-Meteo Elevation API (modelo digital Copernicus GLO-90), malla regular dentro del ámbito" };
  }

  /* ---------- 3. AEMET ---------- */
  async function aemet(geom, zAmbito, avisos, progreso, per) {
    let inv;
    try { inv = await Fuentes.inventarioAemet(); }
    catch (e) { avisos.push(`AEMET: ${e.message}`); return { error: e, candidatas: [] }; }
    const cand = inv.map((s) => ({ ...s, km: Geo.distanciaKm([s.lon, s.lat], geom), dz: s.alt - zAmbito }))
      .filter((s) => s.km <= 45)
      .map((s) => ({ ...s, puntos: s.km + Math.abs(s.dz) / 50 })) // 100 m de desnivel «pesan» como 2 km
      .sort((a, b) => a.puntos - b.puntos);
    const conNormales = [];
    for (const s of cand.slice(0, 6)) {
      if (conNormales.length >= 2) break;
      progreso(`AEMET: ${per.normal ? "normales" : "valores de " + per.etiqueta} de ${tc(s.nombre)}…`);
      try {
        const n = per.normal ? await Fuentes.normalesAemet(s.id) : await Fuentes.periodoAemet(s.id, per.ini, per.fin);
        s.normales = !!n; if (n) conNormales.push({ est: s, n });
      }
      catch (e) {
        if (e.tipo === "limite") return { error: e, candidatas: cand, conNormales, limitado: tc(s.nombre) };
        avisos.push(`AEMET (${s.id}): ${e.message}`); if (["clave", "sinclave", "red"].includes(e.tipo)) return { error: e, candidatas: cand };
      }
    }
    return { candidatas: cand, conNormales };
  }

  /* ---------- 4. elección de la fuente principal ---------- */
  function elegir(modo, A, E) {
    const mejor = A.conNormales && A.conNormales[0];
    const valida = mejor && mejor.est.km <= UMBRAL.km && Math.abs(mejor.est.dz) <= UMBRAL.dz;
    if (modo === "aemet" && mejor) return { fuente: "AEMET", ...mejor, motivo: "Elegida manualmente." };
    if (modo === "era5" || !mejor) return { fuente: "ERA5-Land", motivo: mejor ? "Elegida manualmente." : A.error ?
      `AEMET no ha podido consultarse: ${A.error.message}` : "No hay ninguna estación de AEMET con datos completos de ese periodo a menos de 45 km del ámbito." };
    if (valida) return { fuente: "AEMET", ...mejor, motivo: `Estación con datos completos a ${fmt(mejor.est.km)} km del ámbito y ${fmt(Math.abs(mejor.est.dz), 0)} m de desnivel (límites: ${UMBRAL.km} km y ${UMBRAL.dz} m).` };
    return { fuente: "ERA5-Land", motivo: `La estación de AEMET con datos más adecuada (${tc(mejor.est.nombre)}) está a ${fmt(mejor.est.km)} km y con ${fmt(Math.abs(mejor.est.dz), 0)} m de desnivel; supera los límites de representatividad (${UMBRAL.km} km y ${UMBRAL.dz} m).`, alternativa: mejor };
  }

  /* ---------- 5. generación completa ---------- */
  async function generar({ tipo, consulta, fuente = "auto", capacidad = 100, periodo = null }, progreso = () => {}) {
    const avisos = [];
    const per = normalizarPeriodo(periodo);
    progreso("Localizando el ámbito…");
    const amb = await ambito(tipo, consulta);
    progreso("Calculando altitudes del terreno…");
    const rel = await relieve(amb.geom);
    const [lon, lat] = Geo.centroide(amb.geom);
    progreso(`Descargando el reanálisis ERA5 (${per.etiqueta}) y consultando AEMET…`);
    const [E, A] = await Promise.all([
      Fuentes.era5Land(lat, lon, rel.media_m, `${per.ini}-01`, finDeMes(per.fin)).catch((e) => { avisos.push(`ERA5-Land: ${e.message}`); return null; }),
      aemet(amb.geom, rel.media_m, avisos, progreso, per),
    ]);
    if (!E && !(A.conNormales && A.conNormales.length)) throw new Error("No se ha podido obtener ningún dato climático. " + avisos.join(" "));
    const el = elegir(fuente, A, E);
    // si AEMET cortó las consultas antes de revisar estaciones mejor situadas, no se da una ficha que podría usar una fuente peor
    if (A.limitado && fuente !== "era5" && el.fuente !== "AEMET")
      throw new Error(`AEMET ha limitado las consultas mientras se revisaba la estación de ${A.limitado}, así que no se han podido comprobar todas las estaciones cercanas. Espera un minuto y vuelve a pulsar «Generar ficha»: lo ya descargado queda guardado y la segunda vez va más rápido.`);
    if (el.fuente === "ERA5-Land" && !E) throw new Error("ERA5-Land no está disponible y AEMET no ofrece normales adecuadas. " + avisos.join(" "));

    // normales a la altitud del ámbito
    let normales, origen;
    if (el.fuente === "AEMET") {
      normales = Calc.corregirAltitud(el.n, el.est.alt, rel.media_m);
      origen = { organismo: "Agencia Estatal de Meteorología (AEMET)", producto: per.normal ? "Valores climatológicos normales 1991-2020 (AEMET OpenData)" : `Valores climatológicos mensuales ${per.etiqueta} (AEMET OpenData)`,
        estacion: { indicativo: el.est.id, nombre: tc(el.est.nombre), provincia: tc(el.est.provincia), lat: el.est.lat, lon: el.est.lon,
          altitud_m: el.est.alt, distancia_km: +el.est.km.toFixed(1), desnivel_m: Math.round(el.est.dz) },
        periodo: per.etiqueta, anos: per.normal ? 30 : el.n.anos, campos_aemet: el.n.campos_aemet, correccion_altitudinal: normales.correccion };
    } else {
      normales = { ...E.normales, correccion: null };
      origen = { organismo: "Copernicus Climate Change Service (ECMWF), vía Open-Meteo", producto: E.modelo === "era5_land" ? "Reanálisis ERA5-Land (≈9 km), serie diaria agregada"
          : "Reanálisis ERA5-Land (≈9 km) para las temperaturas y ERA5 (≈25 km) para la precipitación, serie diaria agregada", variables: E.origen_variables,
        celda: E.celda, periodo: per.etiqueta, anos: per.normal ? 30 : per.anos,
        correccion_altitudinal: { metodo: "reducción estadística de Open-Meteo a la altitud media del ámbito", z_destino_m: rel.media_m } };
    }
    const r = Calc.analizar(normales, { lat, capacidadSuelo: capacidad });
    if (E && E.heladas) Object.assign(r.heladas, E.heladas, { fuente_fechas: `serie diaria ERA5-Land ${per.etiqueta}` });

    // comparación entre fuentes (control de calidad)
    const comparacion = [];
    if (E) { try { const x = Calc.analizar(E.normales, { lat, capacidadSuelo: capacidad }); comparacion.push(resumenFuente("Reanálisis ERA5 (en el ámbito)", x)); } catch (e) { /* sin comparación */ } }
    (A.conNormales || []).forEach(({ est, n }) => {
      let x; try { x = Calc.analizar(Calc.corregirAltitud(n, est.alt, rel.media_m), { lat, capacidadSuelo: capacidad }); } catch (e) { return; }
      comparacion.push(resumenFuente(`AEMET ${tc(est.nombre)} (${est.id}), corregida a ${rel.media_m} m`, x));
    });
    if (A.error && A.error.tipo === "clave") avisos.unshift("La clave de AEMET no es válida o ha caducado: se ha trabajado solo con ERA5-Land. Renuévala en Ajustes.");
    if (A.error && A.error.tipo === "sinclave") avisos.unshift("Ficha hecha SIN AEMET: este navegador no tiene guardada la clave (pasa, por ejemplo, en una ventana de incógnito o en otro perfil de Chrome). Pega la clave en Ajustes y vuelve a generarla.");
    if (A.error) avisos.splice(avisos.findIndex((x) => x.endsWith(A.error.message)), 1); // ya se explica en la fuente principal
    if (amb.tipo === "coto" && rel.max_m - rel.min_m > 400) avisos.push(`El coto tiene ${rel.max_m - rel.min_m} m de desnivel: el clima de las zonas altas y bajas difiere de los valores medios (≈${fmt((rel.max_m - rel.min_m) * 0.0065)} °C entre extremos).`);

    const estaciones = (A.candidatas || []).slice(0, 8).map((s) => ({ indicativo: s.id, nombre: tc(s.nombre), altitud_m: s.alt,
      lat: +s.lat.toFixed(5), lon: +s.lon.toFixed(5),
      distancia_km: +s.km.toFixed(1), desnivel_m: Math.round(s.dz), normales_1991_2020: s.normales === undefined ? null : s.normales,
      utilizada: el.fuente === "AEMET" && s.id === el.est.id }));

    if (!per.normal && per.anos < 10) avisos.push(`El periodo ${per.etiqueta} es corto: describe las condiciones de ese periodo, no el clima del ámbito. Para caracterizar el clima en el PTOC usa la normal 1991-2020.`);
    // --- datos complementarios ---
    // heladas medidas en la estación de AEMET (más fiables que el reanálisis en hondonadas)
    const exA = el.fuente === "AEMET" ? (el.n.extra || {}) : {};
    if (exA.dias_helada) {
      const d = exA.dias_helada.reduce((a, b) => a + (b || 0), 0);
      r.heladas.dias_helada_ano_aemet = Math.round(d * 10) / 10;
      r.heladas.estacion_heladas = `${tc(el.est.nombre)} (${el.est.alt} m)`;
      if (r.heladas.dias_helada_ano != null && d > 1.4 * r.heladas.dias_helada_ano + 3) {
        r.heladas.era5_infravalora = true;
        avisos.push(`La estación de AEMET registra ${fmt(d, 0)} días de helada al año frente a ${fmt(r.heladas.dias_helada_ano, 0)} del reanálisis: ERA5 suaviza las mínimas en hondonadas y fondos de valle, así que para las heladas manda el dato de AEMET.`);
      }
    }
    // clima en la zona baja y en la zona alta del ámbito
    const gradiente = [["zona_baja", rel.p10_m], ["media", rel.media_m], ["zona_alta", rel.p90_m]].map(([k, z]) => {
      const x = Calc.analizar(Calc.corregirAltitud(normales, rel.media_m, z), { lat, capacidadSuelo: capacidad });
      const rm = x.indices.rivas_martinez;
      return { zona: k, altitud_m: z, T: x.anual.T, Tm_mes_frio: x.anual.Tm_mes_frio, TM_mes_calido: x.anual.TM_mes_calido, P: x.anual.P, ETP: x.anual.ETP,
        Itc: rm.Itc, Io: rm.Io, termotipo: rm.termotipo, ombrotipo: rm.ombrotipo, piso: rm.piso_bioclimatico, meses_helada_segura: x.heladas.meses_helada_segura.length };
    });
    // comparación con la normal 1991-2020 (misma fuente y mismo punto: ERA5)
    let anom = null;
    if (!per.normal && E) {
      progreso("Comparando con la normal 1991-2020…");
      const En = await Fuentes.era5Land(lat, lon, rel.media_m).catch(() => null);
      if (En) anom = { ...Calc.anomalias(E.normales, En.normales), fuente: "ERA5", referencia: "Reanálisis ERA5 en el mismo punto y altitud, 1991-2020", normal_serie_anual: En.serie_anual };
    }
    // si la fuente principal es una estación de AEMET con normal publicada, se compara la estación consigo misma
    let anomEra5 = anom;
    if (!per.normal && el.fuente === "AEMET") {
      const Na = await Fuentes.normalesAemet(el.est.id).catch(() => null);
      const completo = (n) => n && ["T", "P"].every((k) => Array.isArray(n[k]) && n[k].length === 12 && n[k].every((v) => v != null));
      if (completo(Na) && completo(el.n)) anom = { ...Calc.anomalias(el.n, Na), fuente: "AEMET", referencia: `Normal 1991-2020 de la estación de AEMET ${tc(el.est.nombre)} (${el.est.id})` };
      else if (anom) {
        const Pe = anom.anual.P_periodo, Pa = Math.round(el.n.P.reduce((x, y) => x + (y || 0), 0));
        if (Pa > 0 && Math.abs(Pe - Pa) / Pa > 0.25) anom.cautela_P = { P_estacion: Pa, P_reanalisis: Pe };
      }
    }
    const complementos = E ? { extremos: E.extremos, viento: E.viento || null, humedad_relativa_pct: exA.humedad_relativa_pct || E.humedad_relativa_pct,
      eto_fao56_mm: E.eto_fao56_mm, nieve_cm: E.nieve_cm, viento_max_medio_kmh: E.viento_max_medio_kmh } : { extremos: null };
    if (exA.dias_helada && complementos.extremos) complementos.dias_aemet = exA;
    const serieAnual = { era5: E ? E.serie_anual : [], aemet: el.fuente === "AEMET" && el.n.serie_anual ? el.n.serie_anual : [] };

    const f = { per, amb, rel, centro: { lat: +lat.toFixed(5), lon: +lon.toFixed(5) }, el, origen, r, comparacion, estaciones, avisos, capacidad, E,
      gradiente, anom, anomEra5, complementos, serieAnual };
    progreso("Dibujando gráficos y redactando el texto…");
    f.graficos = dibujar(f);
    f.texto = redactar(f);
    return f;
  }

  const resumenFuente = (nombre, x) => ({ fuente: nombre, T: x.anual.T, P: x.anual.P, ETP: x.anual.ETP,
    piso: x.indices.rivas_martinez.piso_bioclimatico, Itc: x.indices.rivas_martinez.Itc, Io: x.indices.rivas_martinez.Io });

  /* ---------- gráficos ---------- */
  function dibujar(f) {
    const { r, amb, rel } = f;
    const fuenteTxt = f.el.fuente === "AEMET" ? `AEMET ${f.origen.estacion.nombre} (${f.origen.estacion.indicativo}) corregida a ${rel.media_m} m` : `ERA5-Land a ${rel.media_m} m`;
    const tit = amb.tipo === "coto" ? `${amb.denominacion} · ${amb.matricula}` : `Término municipal de ${amb.municipio}`;
    const flags = (meses) => r.mensual.map((m) => (meses || []).includes(m.mes));
    const climo = Graficos.climodiagrama({ titulo: tit, subtitulo: `Climodiagrama de Walter-Lieth · ${fuenteTxt}`, periodo: f.origen.periodo,
      mensual: r.mensual, anual: r.anual, heladas_seguras: flags(r.heladas.meses_helada_segura), heladas_probables: flags(r.heladas.meses_helada_probable) });
    const bal = Graficos.balance({ titulo: `Balance hídrico · ${tit}`, mensual: r.mensual, anual: r.anual, capacidad: f.capacidad });
    // en el mapa: la estación utilizada y las de menos de 25 km, para no perder escala con estaciones lejanas
    const pts = f.estaciones.filter((s) => s.lon != null && (s.utilizada || s.distancia_km <= 25)).slice(0, 6).map((s) => ({ tipo: "aemet", lon: s.lon, lat: s.lat,
      etiqueta: `${s.nombre} (${s.altitud_m} m)`, usada: s.utilizada, normales: s.normales_1991_2020 }));
    if (f.E) pts.push({ tipo: "era5", lon: f.E.celda.lon, lat: f.E.celda.lat, etiqueta: "ERA5-Land" });
    const mapa = Graficos.mapa({ titulo: `Situación de ${amb.tipo === "coto" ? "las estaciones respecto al coto" : "las estaciones respecto al término"}`, geom: amb.geom, puntos: pts });
    return [
      { id: "climodiagrama", titulo: "Climodiagrama de Walter-Lieth", svg: climo, ancho_cm: 16 },
      { id: "balance_hidrico", titulo: "Balance hídrico de Thornthwaite", svg: bal, ancho_cm: 16 },
      { id: "mapa_estaciones", titulo: "Situación de las estaciones meteorológicas", svg: mapa, ancho_cm: 15 },
      ...(f.serieAnual.era5.length >= 2 ? [{ id: "serie_anual", titulo: "Temperatura y precipitación año a año", ancho_cm: 16,
        svg: Graficos.serieAnual({ titulo: `Año a año · ${tit}`, serie: f.serieAnual.era5, normal: f.anomEra5 ? f.anomEra5.anual : (f.per.normal ? { T_normal: f.E.normales && mediaArr(f.E.normales.T), P_normal: f.E.normales && sumaArr(f.E.normales.P) } : null) }) }] : []),
      ...(f.complementos.viento ? [{ id: "rosa_vientos", titulo: "Rosa de vientos", ancho_cm: 11,
        svg: Graficos.rosa({ titulo: `Rosa de vientos · ${tit}`, rosa: f.complementos.viento.rosa, subtitulo: `ERA5 · ${f.per.etiqueta} · dirección dominante diaria` }) }] : []),
    ];
  }

  /* ---------- texto para el apartado de clima del PTOC ---------- */
    // texto de la racha seca a partir de las fechas (no del texto guardado en caché)
  const MES_R = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
  const diaTxt = (f, ano) => { const [y, m, d] = f.split("-").map(Number); return `${d} de ${MES_R[m - 1]}${ano ? ` de ${y}` : ""}`; };
  function textoRacha(r) {
    if (!r || !r.desde || !r.hasta) return (r && r.texto) || "";
    const mismo = r.desde.slice(0, 4) === r.hasta.slice(0, 4);
    return `del ${diaTxt(r.desde, !mismo)} al ${diaTxt(r.hasta, true)}`;
  }

function redactar(f) {
    const { r, amb, rel, el, origen } = f;
    const a = r.anual, rm = r.indices.rivas_martinez, th = r.indices.thornthwaite;
    const dondeArt = amb.tipo === "coto" ? "el acotado" : "el término municipal";
    const del = amb.tipo === "coto" ? "del acotado" : "del término municipal";
    const p = [];
    if (el.fuente === "AEMET") {
      const e = origen.estacion, c = origen.correccion_altitudinal;
      const pr = f.per;
      let s = `${pr.normal ? `Para caracterizar el clima ${del} se han utilizado los valores climatológicos normales del periodo 1991-2020` : `Para describir las condiciones meteorológicas ${del} en ${/^\d/.test(pr.etiqueta) ? (pr.etiqueta.includes("-") ? "el periodo " : "el año ") : "el periodo de "}${pr.etiqueta} se han utilizado los valores climatológicos mensuales`} de la estación de AEMET ${e.nombre} (indicativo ${e.indicativo}), situada a ${e.altitud_m} m de altitud y ${e.distancia_km === 0 ? "dentro del propio ámbito" : `a ${fmt(e.distancia_km)} km de su límite`}.`;
      if (c && Math.abs(rel.media_m - e.altitud_m) >= 50)
        s += ` Como la altitud media ${del} es de ${rel.media_m} m (entre ${rel.min_m} y ${rel.max_m} m), las temperaturas se han trasladado a esa cota con un gradiente de 0,65 °C por cada 100 m, lo que supone ${c.delta_T_C > 0 ? "sumar" : "restar"} ${fmt(Math.abs(c.delta_T_C))} °C a los valores de la estación; la precipitación se ha mantenido sin corregir.`;
      else s += ` La altitud media ${del} (${rel.media_m} m, entre ${rel.min_m} y ${rel.max_m} m) es muy similar a la de la estación, por lo que no se ha aplicado corrección altitudinal.`;
      p.push(s);
    } else {
      const alt = el.alternativa;
      const mixto = f.E && f.E.modelo !== "era5_land";
      const pr = f.per, quePer = pr.normal ? "1991-2020" : pr.etiqueta;
      p.push(`${pr.normal ? `Para caracterizar el clima ${del}` : `Para describir las condiciones meteorológicas ${del} en ${quePer}`} se ha empleado la serie diaria ${pr.normal ? "1991-2020 " : ""}del reanálisis ${mixto ? "ERA5-Land del programa Copernicus para las temperaturas y ERA5 para la precipitación" : "ERA5-Land del programa Copernicus"}, tomada en el centro del ámbito y ajustada a su altitud media de ${rel.media_m} m (el terreno oscila entre ${rel.min_m} y ${rel.max_m} m). ` +
        (alt ? `Se ha preferido a la estación de AEMET más próxima con datos completos, ${tc(alt.est.nombre)}, porque está a ${fmt(alt.est.km)} km y con ${fmt(Math.abs(alt.est.dz), 0)} m de diferencia de altitud, demasiado lejos para representar bien ${dondeArt}.`
          : /^AEMET no ha podido/.test(el.motivo || "") ? "" : "En el entorno no hay estaciones de AEMET con datos completos de ese periodo que puedan representar adecuadamente la zona."));
    }
    const mf = r.mensual.find((m) => m.mes === rm.mes_frio), mc = r.mensual.find((m) => m.mes === rm.mes_calido);
    p.push(`La temperatura media anual es de ${fmt(a.T)} °C. El mes más frío es ${minus(rm.mes_frio)}, con ${fmt(mf.T)} °C de media y unas mínimas medias de ${fmt(mf.Tm)} °C, y el más cálido ${minus(rm.mes_calido)}, con ${fmt(mc.T)} °C de media y máximas medias de ${fmt(mc.TM)} °C, de modo que la amplitud térmica anual alcanza ${fmt(rm.Ic)} °C.`);
    const est = r.estacionalidad, pe = est.por_estacion_mm;
    const sec = r.sequia;
    let sp = `La precipitación media es de ${fmt(a.P, 0)} mm al año. ${est.orden[0]} es la estación más lluviosa (${pe[est.orden[0]]} mm) y ${minus(est.orden[3])} la más seca (${pe[est.orden[3]]} mm), con un régimen estacional de tipo ${est.regimen}.`;
    sp += sec.meses_secos_gaussen
      ? ` Aplicando el criterio de Gaussen (precipitación inferior al doble de la temperatura) resultan ${sec.meses_secos_gaussen} meses secos, ${lista(sec.periodos_secos.map((x) => x.meses === 1 ? `en ${minus(x.desde)}` : x.meses === 2 ? `en ${minus(x.desde)} y ${minus(x.hasta)}` : `de ${minus(x.desde)} a ${minus(x.hasta)}`))}.`
      : " Según el criterio de Gaussen no hay ningún mes seco.";
    p.push(sp);
    const mDef = r.mensual.filter((m) => m.deficit > 5).map((m) => minus(m.mes));
    // meses de déficit como tramos seguidos ("de mayo a octubre"), mismo texto en todos los párrafos
    const tramosDef = (() => {
      const on = r.mensual.map((m) => m.deficit > 5), T = [];
      for (let i = 0; i < 12; i++) if (on[i] && !on[(i + 11) % 12]) { let j = i; while (on[(j + 1) % 12] && (j + 1) % 12 !== i) j = (j + 1) % 12; T.push(i === j ? `en ${minus(r.mensual[i].mes)}` : (j - i + 12) % 12 === 1 ? `en ${minus(r.mensual[i].mes)} y ${minus(r.mensual[j].mes)}` : `de ${minus(r.mensual[i].mes)} a ${minus(r.mensual[j].mes)}`); }
      if (!T.length && on.every(Boolean)) T.push("todo el año");
      return lista(T);
    })();
    const mExc = r.mensual.filter((m) => m.excedente > 5).map((m) => minus(m.mes));
    p.push(`La evapotranspiración potencial estimada por el método de Thornthwaite es de ${fmt(a.ETP, 0)} mm anuales. Con una reserva útil del suelo de ${f.capacidad} mm, el balance hídrico arroja un déficit de ${fmt(a.deficit, 0)} mm${mDef.length ? `, concentrado ${tramosDef}` : ""}` +
      (a.excedente > 5 ? `, y un excedente de ${fmt(a.excedente, 0)} mm${mExc.length ? ` en ${lista(mExc)}` : ""}.` : ", sin excedentes en ningún mes.") +
      ` El índice hídrico de Thornthwaite (Im = ${fmt(th.Im)}) corresponde a un clima ${th.tipo} (${th.clave}).`);
    if (rm.termotipo) {
      p.push(`En la clasificación bioclimática de Rivas-Martínez, ${dondeArt} pertenece al macrobioclima mediterráneo (Ios2 = ${fmt(rm.Ios2, 2)}). El índice de termicidad${rm.compensacion_C ? " compensado" : ""} (Itc = ${rm.Itc}) corresponde al piso ${minus(rm.termotipo)} y el índice ombrotérmico (Io = ${fmt(rm.Io, 2)}) a un ombrotipo ${rm.ombrotipo}, de modo que el ámbito se encuadra en el piso bioclimático ${minus(rm.piso_bioclimatico)}. El índice de aridez de Martonne es de ${fmt(r.indices.martonne)} (${r.indices.martonne_tipo}) y el cociente pluviotérmico de Emberger, de ${fmt(r.indices.emberger_Q2)}.`);
    } else {
      p.push(`El índice ombrotérmico estival (Ios2 = ${fmt(rm.Ios2, 2)}) supera el umbral de 2, de modo que ${dondeArt} no cumple la condición de macrobioclima mediterráneo de Rivas-Martínez; el índice de termicidad es Itc = ${rm.Itc} y el ombrotérmico Io = ${fmt(rm.Io, 2)} (${rm.ombrotipo}).`);
    }
    const h = r.heladas;
    let hs = "";
    const sinHeladas = h.dias_helada_ano_aemet != null && h.dias_helada_ano_aemet < 0.5;
    if (sinHeladas) {
      hs = `Las heladas son prácticamente inexistentes: la estación de AEMET ${h.estacion_heladas} no llega a registrar de media un día de helada al año, y el reanálisis tampoco.`;
    } else if (h.era5_infravalora) {
      hs = "";
    } else if (h.dias_helada_ano != null && h.dias_helada_ano >= 0.5) {
      hs = `Según la serie diaria ERA5-Land${f.per.normal ? "" : ` de ${f.per.etiqueta}`}, ${h.dias_helada_ano_aemet != null ? "" : `se registran de media ${fmt(h.dias_helada_ano)} días de helada al año; `}la primera helada suele presentarse hacia el ${h.primera_helada_media} y la última hacia el ${h.ultima_helada_media}, lo que deja un periodo libre de heladas de unos ${h.periodo_libre_heladas_dias} días.`;
    } else if (h.dias_helada_ano != null) hs = "Las heladas son excepcionales: la serie diaria ERA5-Land no llega a registrar de media un día de helada al año.";
    const hp = h.meses_helada_probable || [];
    if (h.meses_helada_segura.length || hp.length)
      hs = (h.meses_helada_segura.length ? `Siguiendo el criterio de Emberger, la helada es segura en ${lista(h.meses_helada_segura.map(minus))}` : "Siguiendo el criterio de Emberger, no hay meses de helada segura") +
        (hp.length ? `${h.meses_helada_segura.length ? " y probable en" : ", aunque es probable en"} ${lista(hp.map(minus))}. ` : ". ") + hs;
    if (hs && h.dias_helada_ano_aemet == null && h.dias_helada_ano != null) hs += " Conviene tener presente que el reanálisis suaviza las temperaturas mínimas, de modo que en hondonadas y fondos de valle las heladas pueden ser más frecuentes y prolongadas.";
    if (hs) p.push(hs.trim());
    // heladas medidas en estación
    if (h.dias_helada_ano_aemet != null && !sinHeladas)
      p.push(`En cuanto al número de heladas, la estación de AEMET ${h.estacion_heladas} registra de media ${fmt(h.dias_helada_ano_aemet)} días al año, dato medido que se toma como referencia porque el reanálisis tiende a suavizar las mínimas${f.rel.media_m < f.el.est.alt ? ", teniendo en cuenta que la estación está algo más alta que la media del ámbito" : ""}.${h.era5_infravalora ? " Por la misma razón no se incluyen las fechas de primera y última helada del reanálisis, que acortarían en exceso el periodo de heladas." : ""}`);
    // extremos
    const ex = f.complementos.extremos;
    if (ex) {
      const ea = ex.anual;
      p.push(`Según la serie diaria del reanálisis para ${f.per.etiqueta}, la temperatura más alta fue de ${fmt(ex.t_max_abs.valor)} °C (${ex.t_max_abs.texto}) y la más baja de ${fmt(ex.t_min_abs.valor)} °C (${ex.t_min_abs.texto}). De media se cuentan ${fmt(ea.dias_35)} días al año con máximas de 35 °C o más${ea.noches_tropicales >= 1 ? ` y ${fmt(ea.noches_tropicales)} noches tropicales` : ""}. Llueve al menos 1 mm unos ${fmt(ea.dias_lluvia_1mm, 0)} días al año; la mayor precipitación en un día fue de ${fmt(ex.p_max_24h.valor)} mm (${ex.p_max_24h.texto}) y la racha seca más larga duró ${ex.racha_seca_max.dias} días, ${textoRacha(ex.racha_seca_max)}.${ea.dias_nieve != null && ea.dias_nieve >= 0.5 ? ` La nieve aparece unos ${fmt(ea.dias_nieve)} días al año.` : ""}`);
    }
    // gradiente interno
    const gb = f.gradiente[0], ga = f.gradiente[2];
    if (ga.altitud_m - gb.altitud_m >= 100) {
      const mismo = gb.piso === ga.piso;
      p.push(`Dentro del ${amb.tipo === "coto" ? "coto" : "término"}, entre las zonas bajas (en torno a ${gb.altitud_m} m) y las altas (en torno a ${ga.altitud_m} m) la temperatura media pasa de ${fmt(gb.T)} a ${fmt(ga.T)} °C. ${mismo ? `Todo el ámbito queda dentro del piso ${minus(gb.piso || "")}.` : `Las zonas bajas corresponden al piso ${minus(gb.piso || "")} y las altas al ${minus(ga.piso || "")}, diferencia que se refleja en la vegetación y en el uso del territorio por la fauna.`}`);
    }
    // viento y humedad
    const vi = f.complementos.viento, hr = f.complementos.humedad_relativa_pct;
    const RUMBO = { N: "norte", NE: "nordeste", E: "levante", SE: "sudeste", S: "sur", SO: "suroeste", O: "poniente", NO: "noroeste" };
    if (vi || hr) {
      let t = "";
      if (vi) {
        const pe = vi.dominante_por_estacion;
        t += `El viento dominante es de ${RUMBO[vi.dominante]}${pe.verano !== vi.dominante ? `, aunque en verano predomina el de ${RUMBO[pe.verano]}` : ""}${pe.invierno !== vi.dominante && pe.invierno !== pe.verano ? ` y en invierno el de ${RUMBO[pe.invierno]}` : ""}.`;
      }
      if (hr && hr.every((v) => v != null)) {
        const iMin = hr.indexOf(Math.min(...hr)), iMax = hr.indexOf(Math.max(...hr));
        t += ` La humedad relativa media oscila entre el ${fmt(hr[iMin], 0)} % de ${MES_N[iMin]} y el ${fmt(hr[iMax], 0)} % de ${MES_N[iMax]}.`;
      }
      p.push(t.trim());
    }
    // comparación con la normal
    if (f.anom) {
      const an = f.anom.anual;
      const secos = f.anom.mensual.filter((m) => m.dP_pct != null && m.dP_pct <= -40 && m.P_normal >= 10).map((m) => minus(m.mes));
      const cmp = `${f.per.etiqueta} fue ${Math.abs(an.dT) < 0.15 ? "similar en temperatura" : `${fmt(Math.abs(an.dT))} °C más ${an.dT > 0 ? "cálido" : "frío"}`} y ${Math.abs(an.dP_pct) < 5 ? "parecido en precipitación" : `un ${Math.abs(an.dP_pct)} % más ${an.dP_pct < 0 ? "seco" : "lluvioso"}`} (${an.P_periodo} mm frente a ${an.P_normal} mm)${secos.length ? `, con lluvias muy por debajo de lo normal en ${lista(secos)}` : ""}`;
      if (f.anom.fuente === "AEMET")
        p.push(`Comparado con la normal 1991-2020 de la propia estación de ${tc(f.el.est.nombre)}, ${cmp}. Ambas cifras son las de la estación, sin la corrección por altitud.`);
      else
        p.push(`Para comparar con la normal 1991-2020 se ha usado el reanálisis ERA5 en el mismo punto para los dos periodos${f.el.fuente === "AEMET" ? ", porque la estación no tiene normal publicada; por eso las cifras difieren de las de la estación" : ""}. Con esa referencia, ${cmp}.${f.anom.cautela_P ? ` El reanálisis da aquí bastante más lluvia que la estación (${f.anom.cautela_P.P_reanalisis} frente a ${f.anom.cautela_P.P_estacion} mm en el periodo), por lo que la comparación de la precipitación debe tomarse con cautela.` : ""}`);
    }
    if (sec.meses_secos_gaussen >= 2)
      p.push(`Desde el punto de vista de la gestión cinegética, el periodo seco y el déficit hídrico, ${mDef.length ? `concentrado ${tramosDef}` : "propio de los meses de verano"}, limitan la disponibilidad de agua y de alimento verde para la fauna, aspecto que se tiene en cuenta al planificar los puntos de agua y las mejoras de hábitat.`);
    if (!f.per.normal && f.per.anos < 10)
      p.push(`Conviene tener en cuenta que ${/^\d{4}$/.test(f.per.etiqueta) ? "un solo año" : "un periodo tan corto"} no basta para definir el clima, que se caracteriza con series de al menos treinta años; estos valores describen las condiciones de ${f.per.etiqueta} y pueden compararse con la normal 1991-2020 para valorar si fue un periodo más cálido, más frío, más seco o más lluvioso de lo habitual.`);
    return { titulo: f.per.normal ? "Clima" : `Condiciones meteorológicas ${f.per.etiqueta}`, parrafos: p };
  }

  /* ---------- JSON para la plataforma ---------- */
  async function json(f, conPng = true) {
    const { amb, rel, r, el, origen } = f;
    const graficos = [];
    for (const g of f.graficos) {
      const o = { id: g.id, titulo: g.titulo, ancho_cm: g.ancho_cm, svg: g.svg };
      if (conPng && Graficos.aPng) o.png_base64 = (await Graficos.aPng(g.svg)).split(",")[1];
      graficos.push(o);
    }
    const { geom, nombre_corto, ...ambSinGeom } = amb;
    const estacionTxt = el.fuente === "AEMET"
      ? `${origen.estacion.nombre} (indicativo ${origen.estacion.indicativo}, ${origen.estacion.altitud_m} m de altitud), valores corregidos a ${rel.media_m} m`
      : `Reanálisis ERA5-Land en el centro del ámbito (${f.centro.lat.toFixed(3)} N, ${Math.abs(f.centro.lon).toFixed(3)} ${f.centro.lon < 0 ? "W" : "E"}), ajustado a ${rel.media_m} m`;
    return {
      schema: "meteo-chimo.ficha-climatica",
      schema_version: VERSION,
      generado: new Date().toISOString(),
      aplicacion: { nombre: "METEO-Chimo", version: VERSION, autor: "Joaquín Gómez Bau" },
      ambito: { ...ambSinGeom, centro: f.centro, altitud: rel, geometria: geom },
      fuente_principal: { fuente: el.fuente, motivo: el.motivo, ...origen },
      estaciones_aemet_proximas: f.estaciones,
      comparacion_fuentes: f.comparacion,
      periodo: { tipo: f.per.normal ? "normal_climatologica" : "periodo", inicio: f.per.ini, fin: f.per.fin, etiqueta: f.per.etiqueta, anos: f.per.anos },
      clima: { periodo: origen.periodo, altitud_referencia_m: rel.media_m, mensual: r.mensual, anual: r.anual },
      indices: r.indices,
      sequia: r.sequia,
      serie_anual: f.serieAnual,
      extremos: f.complementos.extremos,
      dias_senalados_aemet: f.complementos.dias_aemet || null,
      gradiente_interno: f.gradiente,
      viento: f.complementos.viento || null,
      humedad_relativa_mensual_pct: f.complementos.humedad_relativa_pct || null,
      eto_fao56_mensual_mm: f.complementos.eto_fao56_mm || null,
      nieve_mensual_cm: f.complementos.nieve_cm || null,
      comparacion_normal: f.anom,
      estacionalidad: r.estacionalidad,
      heladas: r.heladas,
      graficos,
      texto_ptoc: f.texto,
      // Bloque con la misma forma que S.clima del Generador PTOC, para importarlo sin transformaciones
      generador_ptoc: {
        clima: {
          meses: r.mensual.map((m) => ({ t: m.T, x: m.TM, n: m.Tm, p: m.P })),
          anios: Math.round(origen.anos || 30),
          estacion: estacionTxt,
          periodo: origen.periodo,
          fuente: el.fuente === "AEMET" ? `AEMET OpenData (${f.per.normal ? "valores climatológicos normales 1991-2020" : "valores climatológicos mensuales " + f.per.etiqueta})` : `Copernicus ${f.E && f.E.modelo !== "era5_land" ? "ERA5-Land (temperatura) y ERA5 (precipitación)" : "ERA5-Land"} vía Open-Meteo (serie diaria ${f.per.etiqueta})`,
          lat: f.centro.lat,
        },
      },
      metodologia: {
        temperatura: "Corrección altitudinal con gradiente térmico de 0,65 °C/100 m; precipitación sin corregir.",
        etp: "Thornthwaite (1948), con corrección por duración del día (FAO-56) y días del mes.",
        balance: `Balance hídrico mensual de cubeta con reserva útil de ${f.capacidad} mm; reserva inicial obtenida por iteración del ciclo anual.`,
        bioclimatologia: "Rivas-Martínez, Rivas-Sáenz y Penas (2011), Worldwide Bioclimatic Classification System: It/Itc, Io, Ios2, termotipos y ombrotipos.",
        sequia: "Criterio de Gaussen: mes seco si P < 2T.",
        heladas: "Emberger (helada segura si la media de mínimas ≤ 0 °C; probable si la mínima absoluta media ≤ 0 °C) y serie diaria ERA5-Land para fechas y días de helada.",
        seleccion_fuente: `AEMET como fuente principal si la estación con normales está a ≤ ${UMBRAL.km} km y ≤ ${UMBRAL.dz} m de desnivel; si no, ERA5-Land.`,
      },
      avisos: f.avisos,
    };
  }

  const API = { generar, json, redactar, normalizarPeriodo, VERSION, UMBRAL };
  root.Ficha = API;
})(typeof self !== "undefined" ? self : this);
