/* Informe PDF completo de METEO-Chimo, construido a partir del mismo JSON que se descarga para el Generador PTOC. */
(function (root) {
  "use strict";
  const n0 = (v) => PDF.num(v, 0), n1 = (v) => PDF.num(v, 1), n2 = (v) => PDF.num(v, 2);
  const MES = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];
  const sinAcento = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "");
  const archivo = (s) => sinAcento(s).replace(/[^A-Za-z0-9 ._-]+/g, " ").replace(/\s+/g, " ").trim();
  const suma = (a) => a.reduce((x, y) => x + (+y || 0), 0);
  const media = (a) => (a.length ? suma(a) / a.length : null);
  const sino = (v) => (v === true ? "Sí" : v === false ? "No" : "–");

  function fuentes(j) {
    const F = j.fuente_principal || {}, f = [];
    if (F.fuente === "AEMET") f.push(`Datos climáticos: ${F.organismo || "Agencia Estatal de Meteorología (AEMET)"}, ${F.producto || "AEMET OpenData"}, estación ${F.estacion ? `${F.estacion.nombre} (${F.estacion.indicativo}, ${n0(F.estacion.altitud_m)} m)` : ""}.`);
    f.push("Reanálisis climático: Copernicus Climate Change Service, ERA5-Land y ERA5 (ECMWF), obtenidos a través de Open-Meteo (archivo histórico).");
    if ((j.estaciones_aemet_proximas || []).length) f.push("Inventario de estaciones y normales 1991-2020: AEMET OpenData.");
    f.push("Altitudes: modelo digital del terreno Copernicus GLO-90 (Open-Meteo Elevation API).");
    f.push(j.ambito && j.ambito.tipo === "coto" ? "Cotos de caza: Institut Cartogràfic Valencià, capa de espacios cinegéticos (Caza.EECC)." : "Límite municipal: OpenStreetMap (servicio Nominatim).");
    return f;
  }

  async function informe(f, VERSION) {
    const j = await Ficha.json(f);
    const A = j.ambito || {}, P = j.periodo || {}, F = j.fuente_principal || {}, C = j.clima || {}, Mn = C.mensual || [], An = C.anual || {}, I = j.indices || {}, RM = I.rivas_martinez || {}, H = j.heladas || {};
    const nombre = A.tipo === "coto" ? `${A.matricula} · ${A.denominacion || ""}` : `Término municipal de ${A.municipio || A.nombre || ""}`;
    const doc = await PDF.nuevo({ app: "METEO-Chimo", version: VERSION, tipo: "Ficha climática", ambito: nombre });
    const alt = A.altitud || {};
    const datos = (A.tipo === "coto"
      ? [["Matrícula", A.matricula], ["Denominación", A.denominacion], ["Tipo y aprovechamiento", [A.tipo_coto, A.aprovechamiento && `caza ${String(A.aprovechamiento).toLowerCase()}`].filter(Boolean).join(" · ")],
        ["Términos municipales", (A.terminos_municipales || []).join(", ")], ["Provincia y comarca", [A.provincia, A.comarca].filter(Boolean).join(" · ")], ["Superficie", A.superficie_ha != null ? `${n1(A.superficie_ha)} ha` : ""]]
      : [["Término municipal", A.municipio || A.nombre], ["Provincia", A.provincia], ["Superficie", A.superficie_ha != null ? `${n0(A.superficie_ha)} ha` : ""]])
      .concat([["Altitud", alt.media_m != null ? `media ${n0(alt.media_m)} m (de ${n0(alt.min_m)} a ${n0(alt.max_m)} m)` : ""], ["Periodo", P.tipo === "normal" ? "Normal climatológica 1991-2020" : P.etiqueta],
        ["Fuente principal", F.fuente === "AEMET" && F.estacion ? `AEMET · ${F.estacion.nombre} (${F.estacion.indicativo}), a ${n1(F.estacion.distancia_km)} km` : "Reanálisis ERA5-Land / ERA5"],
        ["Piso bioclimático", RM.piso_bioclimatico]]).filter(([, v]) => v);
    doc.portada({ titulo: "Ficha climática", subtitulo: "Caracterización climática y bioclimática para el plan técnico de ordenación cinegética", ambito: nombre, datos, fuentes: fuentes(j) });

    /* 1. Resumen */
    doc.h1("Resumen");
    doc.kpis([[`${n1(An.T)} °C`, "Temperatura media anual", ""], [`${n0(An.P)} mm`, "Precipitación anual", ""], [`${n0(An.ETP)} mm`, "Evapotranspiración potencial", "Thornthwaite"], [`${n0(An.deficit)} mm`, "Déficit hídrico anual", ""]]);
    doc.kpis([[String((j.sequia || {}).meses_secos_gaussen ?? "–"), "Meses secos (Gaussen)", ""], [n0(RM.Itc), "Índice de termicidad (Itc)", RM.termotipo || ""], [n2(RM.Io), "Índice ombrotérmico (Io)", RM.ombrotipo || ""],
      [H.dias_helada_ano_aemet != null ? n1(H.dias_helada_ano_aemet) : n1(H.dias_helada_ano), "Días de helada al año", H.dias_helada_ano_aemet != null ? "AEMET" : "reanálisis"]]);
    (j.avisos || []).forEach((t) => doc.aviso(t));

    /* 2. Ámbito y fuentes */
    doc.h1("Ámbito y fuentes de datos");
    doc.h2("Ámbito");
    doc.tabla({ titulo: "Datos del ámbito", filas: datos.slice(0, -3).concat(alt.p10_m != null ? [["Altitud (percentiles 10 y 90)", `${n0(alt.p10_m)} m y ${n0(alt.p90_m)} m`], ["Puntos de altitud muestreados", `${n0(alt.puntos)} (${alt.fuente || ""})`]] : [])
      .concat(A.superficie_forestal_ha != null ? [["Superficie forestal", `${n1(A.superficie_forestal_ha)} ha`]] : []).concat(A.centro ? [["Centro (lat., long.)", `${A.centro.lat}, ${A.centro.lon}`]] : []), anchos: [55] });
    doc.h2("Fuente principal y estaciones cercanas");
    doc.p(`${F.fuente === "AEMET" ? `Se ha tomado como fuente principal la estación de AEMET ${F.estacion ? `${F.estacion.nombre} (${F.estacion.indicativo})` : ""}.` : "Se ha tomado como fuente principal el reanálisis ERA5-Land, con la precipitación de ERA5."} ${F.motivo || ""}`);
    if (F.correccion_altitudinal) { const ca = F.correccion_altitudinal; doc.p(`Las temperaturas se han corregido de ${n0(ca.z_origen_m)} m a ${n0(ca.z_destino_m)} m con un gradiente de ${n2(ca.gradiente_C_100m)} °C por cada 100 m (${n2(ca.delta_T_C)} °C). La precipitación no se corrige.`); }
    const est = j.estaciones_aemet_proximas || [];
    if (est.length) doc.tabla({ titulo: "Estaciones de AEMET más cercanas", cab: ["Indicativo", "Estación", "Altitud (m)", "Distancia (km)", "Desnivel (m)", "Normal 1991-2020", "Usada"], der: [2, 3, 4], anchos: [20, 52], tam: 8.2,
      filas: est.map((e) => [e.indicativo, e.nombre, n0(e.altitud_m), n1(e.distancia_km), n0(e.desnivel_m), sino(e.normales_1991_2020), e.utilizada ? "Sí" : ""]) });
    const gm = (j.graficos || []).find((g) => g.id === "mapa_estaciones"); if (gm) doc.figura(gm.png_base64, gm.ancho_cm, gm.titulo);
    const cf = j.comparacion_fuentes || [];
    if (cf.length) doc.tabla({ titulo: "Comparación entre fuentes para el mismo ámbito", cab: ["Fuente", "T (°C)", "P (mm)", "ETP (mm)", "Itc", "Io", "Piso"], der: [1, 2, 3, 4, 5], anchos: [62], tam: 8.2,
      filas: cf.map((c) => [c.fuente, n1(c.T), n0(c.P), n0(c.ETP), n0(c.Itc), n2(c.Io), c.piso]) });
    const gi = j.gradiente_interno || [];
    if (gi.length) doc.tabla({ titulo: "Variación del clima dentro del ámbito según la altitud", cab: ["Zona", "Altitud (m)", "T (°C)", "Mín. mes frío", "Máx. mes cálido", "P (mm)", "ETP (mm)", "Itc", "Io", "Piso"], der: [1, 2, 3, 4, 5, 6, 7, 8], tam: 7.6,
      filas: gi.map((z) => [String(z.zona).replace("_", " "), n0(z.altitud_m), n1(z.T), n1(z.Tm_mes_frio), n1(z.TM_mes_calido), n0(z.P), n0(z.ETP), n0(z.Itc), n2(z.Io), z.piso]) });

    /* 3. Temperatura y precipitación */
    const gr = (id) => (j.graficos || []).find((g) => g.id === id);
    doc.h1("Temperatura y precipitación");
    doc.tabla({ titulo: `Valores medios mensuales (${C.periodo || P.etiqueta}; temperaturas a ${n0(C.altitud_referencia_m)} m)`, cab: ["Mes", "T media (°C)", "Media máx. (°C)", "Media mín. (°C)", "Mín. absoluta media (°C)", "P (mm)"], der: [1, 2, 3, 4, 5],
      filas: Mn.map((m) => [m.mes, n1(m.T), n1(m.TM), n1(m.Tm), n1(m.Tabs), n1(m.P)]), pie: ["Año", n1(An.T), "", "", "", n0(An.P)] });
    doc.p(`Mes más frío: ${RM.mes_frio || "–"} (media de mínimas ${n1(An.Tm_mes_frio)} °C). Mes más cálido: ${RM.mes_calido || "–"} (media de máximas ${n1(An.TM_mes_calido)} °C). Oscilación entre la media del mes más cálido y la del más frío: ${n1((An.T_max_mensual ?? 0) - (An.T_min_mensual ?? 0))} °C.`, { tam: 9.5 });
    const g1 = gr("climodiagrama"); if (g1) doc.figura(g1.png_base64, g1.ancho_cm, g1.titulo);
    const E = j.estacionalidad;
    if (E && E.por_estacion_mm) doc.tabla({ titulo: `Precipitación por estaciones (régimen ${E.regimen || "–"})`, cab: ["Estación", "Precipitación (mm)", "% del año"], der: [1, 2], anchos: [60],
      filas: Object.entries(E.por_estacion_mm).map(([k, v]) => [k, n0(v), n0(100 * v / (suma(Object.values(E.por_estacion_mm)) || 1))]) });

    /* 4. Balance hídrico */
    doc.h1("Balance hídrico y sequía");
    doc.tabla({ titulo: `Balance hídrico de Thornthwaite (reserva útil de ${n0((I.thornthwaite || {}).capacidad_suelo_mm || 100)} mm)`, cab: ["Mes", "P", "ETP", "ETR", "Reserva", "Déficit", "Excedente", "Mes seco (Gaussen)"], der: [1, 2, 3, 4, 5, 6], tam: 8.2,
      filas: Mn.map((m) => [m.mes, n1(m.P), n1(m.ETP), n1(m.ETR), n1(m.reserva), n1(m.deficit), n1(m.excedente), m.seco_gaussen ? "Sí" : ""]), pie: ["Año", n0(An.P), n0(An.ETP), n0(An.ETR), "", n0(An.deficit), n0(An.excedente), String((j.sequia || {}).meses_secos_gaussen ?? "")],
      nota: "Valores en mm. ETP: evapotranspiración potencial (Thornthwaite); ETR: evapotranspiración real. Mes seco según Gaussen: P < 2T." });
    const g2 = gr("balance_hidrico"); if (g2) doc.figura(g2.png_base64, g2.ancho_cm, g2.titulo);
    const per = (j.sequia || {}).periodos_secos || [];
    if (per.length) doc.p(`Periodos secos (Gaussen): ${per.map((x) => x.meses === 1 ? x.desde.toLowerCase() : `de ${x.desde.toLowerCase()} a ${x.hasta.toLowerCase()} (${x.meses} meses)`).join("; ")}.`);
    if ((j.eto_fao56_mensual_mm || []).length === 12) doc.tabla({ titulo: "Evapotranspiración de referencia FAO-56 (Penman-Monteith, reanálisis)", cab: ["", ...MES, "Año"], tam: 7.4, der: [...Array(13).keys()].map((i) => i + 1),
      filas: [["ETo (mm)", ...j.eto_fao56_mensual_mm.map(n0), n0(suma(j.eto_fao56_mensual_mm))]], nota: "Dato complementario del reanálisis; el balance hídrico usa la ETP de Thornthwaite." });

    /* 5. Índices */
    doc.h1("Índices bioclimáticos");
    doc.h2("Clasificación de Rivas-Martínez");
    doc.tabla({ titulo: "Parámetros e índices de Rivas-Martínez (2011)", cab: ["Parámetro", "Valor"], anchos: [100], der: [1], filas: [
      ["Temperatura media anual, T (°C)", n1(RM.T)], ["Media de mínimas del mes más frío, m (°C)", n1(RM.m)], ["Media de máximas del mes más frío, M (°C)", n1(RM.M)],
      ["Índice de termicidad, It", n0(RM.It)], ["Índice de continentalidad, Ic (°C)", n1(RM.Ic)], ["Compensación de It (°C)", n1(RM.compensacion_C)], ["Índice de termicidad compensado, Itc", n0(RM.Itc)],
      ["Temperatura positiva anual, Tp (décimas de °C)", n0(RM.Tp)], ["Precipitación positiva, Pp (mm)", n0(RM.Pp)], ["Índice ombrotérmico, Io", n2(RM.Io)], ["Índice ombrotérmico estival, Ios2", n2(RM.Ios2)],
      ["Macrobioclima", RM.macrobioclima], ["Termotipo", `${RM.termotipo || "–"} (criterio: ${RM.criterio_termotipo || "–"})`], ["Ombrotipo", RM.ombrotipo], ["Piso bioclimático", RM.piso_bioclimatico]] });
    doc.h2("Otros índices");
    const T = I.thornthwaite || {};
    doc.tabla({ titulo: "Índices climáticos clásicos", cab: ["Índice", "Valor", "Clasificación"], der: [1], anchos: [80, 25], filas: [
      ["Thornthwaite: índice de humedad, Ih", n1(T.Ih), ""], ["Thornthwaite: índice de aridez, Ia", n1(T.Ia), ""], ["Thornthwaite: índice hídrico, Im", n1(T.Im), `${T.clave || ""} · ${T.tipo || ""}`],
      ["De Martonne", n1(I.martonne), I.martonne_tipo || ""], ["Lang (factor de lluvia)", n1(I.lang), ""], ["Dantín-Revenga", n2(I.dantin_revenga), ""], ["Emberger, Q2", n1(I.emberger_Q2), ""]] });

    /* 6. Heladas y extremos */
    doc.h1("Heladas, días señalados y extremos");
    doc.tabla({ titulo: "Heladas", cab: ["Concepto", "Valor"], anchos: [100], filas: [
      ["Meses de helada segura (Emberger)", (H.meses_helada_segura || []).join(", ") || "Ninguno"], ["Meses de helada probable (Emberger)", (H.meses_helada_probable || []).join(", ") || "Ninguno"],
      ...(H.dias_helada_ano_aemet != null ? [[`Días de helada al año, AEMET ${H.estacion_heladas || ""}`, n1(H.dias_helada_ano_aemet)]] : []),
      ["Días de helada al año, reanálisis", n1(H.dias_helada_ano)], ["Años con alguna helada (reanálisis)", H.anos_con_helada_pct != null ? `${n0(H.anos_con_helada_pct)} %` : "–"],
      ["Primera helada media (reanálisis)", H.primera_helada_media || "–"], ["Última helada media (reanálisis)", H.ultima_helada_media || "–"], ["Periodo libre de heladas (reanálisis)", H.periodo_libre_heladas_dias != null ? `${n0(H.periodo_libre_heladas_dias)} días` : "–"],
      ["Años analizados", n0(H.anos_analizados)], ["Fuente de las fechas", H.fuente_fechas || "–"]], nota: H.criterio });
    const X = j.extremos || {}, XM = X.mensual || {};
    if (Object.keys(XM).length) {
      const fila = (et, k, d = 1) => (XM[k] ? [et, ...XM[k].map((v) => PDF.num(v, d)), PDF.num(suma(XM[k]), d)] : null);
      doc.tabla({ titulo: "Días señalados por mes (media anual, reanálisis)", cab: ["", ...MES, "Año"], tam: 7.2, der: [...Array(13).keys()].map((i) => i + 1), anchos: [30],
        filas: [fila("Días de helada", "dias_helada"), fila("Días > 30 °C", "dias_30"), fila("Días > 35 °C", "dias_35"), fila("Noches tropicales", "noches_tropicales"), fila("Días lluvia ≥ 1 mm", "dias_lluvia_1mm"), fila("Días de nieve", "dias_nieve")].filter(Boolean) });
    }
    const DS = j.dias_senalados_aemet;
    if (DS) {
      const fila = (et, k, d = 1) => (DS[k] ? [et, ...DS[k].map((v) => PDF.num(v, d)), k === "humedad_relativa_pct" ? PDF.num(media(DS[k]), 0) : PDF.num(suma(DS[k]), d)] : null);
      doc.tabla({ titulo: "Días señalados por mes según la estación de AEMET", cab: ["", ...MES, "Año"], tam: 7.2, der: [...Array(13).keys()].map((i) => i + 1), anchos: [30],
        filas: [fila("Días de helada", "dias_helada"), fila("Días > 30 °C", "dias_30"), fila("Días lluvia ≥ 1 mm", "dias_lluvia_1mm"), fila("Días de nieve", "dias_nieve"), fila("Humedad relativa (%)", "humedad_relativa_pct", 0)].filter(Boolean) });
    }
    const ex = [];
    if (X.t_max_abs) ex.push(["Temperatura máxima absoluta", `${n1(X.t_max_abs.valor)} °C (${X.t_max_abs.texto})`]);
    if (X.t_min_abs) ex.push(["Temperatura mínima absoluta", `${n1(X.t_min_abs.valor)} °C (${X.t_min_abs.texto})`]);
    if (X.p_max_24h) ex.push(["Precipitación máxima en un día", `${n1(X.p_max_24h.valor)} mm (${X.p_max_24h.texto})`]);
    if (X.racha_seca_max) ex.push(["Racha seca más larga", `${n0(X.racha_seca_max.dias)} días (${X.racha_seca_max.texto || `${X.racha_seca_max.desde} a ${X.racha_seca_max.hasta}`})`]);
    if (X.racha_seca_media_anual != null) ex.push(["Racha seca más larga, media anual", `${n1(X.racha_seca_media_anual)} días`]);
    if (ex.length) doc.tabla({ titulo: "Valores extremos del periodo (reanálisis)", cab: ["Concepto", "Valor"], anchos: [70], filas: ex, nota: X.criterio });

    /* 7. Viento, humedad, nieve */
    const V = j.viento;
    doc.h1("Viento, humedad y nieve");
    if (V && V.rosa) {
      doc.tabla({ titulo: `Rosa de vientos (dirección dominante: ${V.dominante || "–"})`, cab: ["Rumbo", "Frecuencia (%)", "Racha media (km/h)"], der: [1, 2], anchos: [40, 40], filas: V.rosa.map((r) => [r.rumbo, n1(r.frecuencia_pct), n1(r.racha_media_kmh)]), nota: V.criterio });
      if (V.dominante_por_estacion) doc.p(`Dirección dominante por estación: ${Object.entries(V.dominante_por_estacion).map(([k, v]) => `${k.replace("otono", "otoño")}, ${v}`).join("; ")}.`, { tam: 9.5 });
      const g3 = gr("rosa_vientos"); if (g3) doc.figura(g3.png_base64, g3.ancho_cm, g3.titulo);
    }
    const hr = j.humedad_relativa_mensual_pct, nv = j.nieve_mensual_cm;
    const filasHN = [hr && hr.length === 12 ? ["Humedad relativa (%)", ...hr.map(n0), n0(media(hr))] : null, nv && nv.length === 12 ? ["Nieve (cm)", ...nv.map(n1), n1(suma(nv))] : null].filter(Boolean);
    if (filasHN.length) doc.tabla({ titulo: "Humedad relativa media y nieve por mes", cab: ["", ...MES, "Año"], tam: 7.4, der: [...Array(13).keys()].map((i) => i + 1), anchos: [30], filas: filasHN });

    /* 8. Serie anual */
    const S = j.serie_anual || {};
    if ((S.era5 || []).length || (S.aemet || []).length) {
      doc.h1("Evolución año a año");
      const g4 = gr("serie_anual"); if (g4) doc.figura(g4.png_base64, g4.ancho_cm, g4.titulo);
      if ((S.aemet || []).length) doc.tabla({ titulo: "Serie anual de la estación de AEMET", cab: Object.keys(S.aemet[0]).map((k) => ({ ano: "Año", T: "T (°C)", P: "P (mm)", dias_helada: "Días de helada", dias_30: "Días > 30 °C", dias_lluvia: "Días de lluvia", dias_nieve: "Días de nieve" }[k] || (k.charAt(0).toUpperCase() + k.slice(1)).replace(/_/g, " "))), tam: 7.6,
        filas: S.aemet.map((r) => Object.entries(r).map(([k, v]) => (k === "ano" ? String(v) : typeof v === "number" ? PDF.num(v, Number.isInteger(v) ? 0 : 1) : String(v ?? "–")))) });
      if ((S.era5 || []).length) doc.tabla({ titulo: "Serie anual del reanálisis en el ámbito", cab: ["Año", "T (°C)", "P (mm)", "ETP", "Déficit", "Meses secos", "Días helada", "Días > 35 °C", "Noches trop.", "Días lluvia", "P máx. 24 h", "T máx.", "T mín."], tam: 7, der: [...Array(12).keys()].map((i) => i + 1),
        filas: S.era5.map((r) => [String(r.ano), n1(r.T), n0(r.P), n0(r.ETP), n0(r.deficit), n0(r.meses_secos), n0(r.dias_helada), n0(r.dias_35), n0(r.noches_tropicales), n0(r.dias_lluvia), n1(r.p_max_24h), n1(r.t_max_abs), n1(r.t_min_abs)]) });
    }

    /* 9. Comparación con la normal */
    const CN = j.comparacion_normal;
    if (CN && (CN.mensual || []).length) {
      doc.h1("Comparación con la normal 1991-2020");
      doc.p(`Referencia: ${CN.referencia || ""}.`, { tam: 9.5 });
      doc.tabla({ titulo: "Diferencias mensuales respecto a la normal 1991-2020", cab: ["Mes", "Diferencia de T (°C)", "P del periodo (mm)", "P normal (mm)", "Diferencia de P (%)"], der: [1, 2, 3, 4],
        filas: CN.mensual.map((m) => [m.mes, (m.dT > 0 ? "+" : "") + n1(m.dT), n0(m.P_periodo), n0(m.P_normal), (m.dP_pct > 0 ? "+" : "") + n0(m.dP_pct)]),
        pie: CN.anual ? ["Año", (CN.anual.dT > 0 ? "+" : "") + n1(CN.anual.dT), n0(CN.anual.P_periodo), n0(CN.anual.P_normal), (CN.anual.dP_pct > 0 ? "+" : "") + n0(CN.anual.dP_pct)] : undefined });
    }

    /* 10. Texto */
    doc.h1("Texto propuesto para el apartado de clima del PTOC");
    ((j.texto_ptoc || {}).parrafos || []).forEach((t) => doc.p(t));

    /* 11. Fuentes y metodología */
    doc.h1("Fuentes, metodología y avisos");
    doc.h2("Origen de los datos"); doc.vinetas(fuentes(j), { tam: 9.5 });
    doc.h2("Metodología");
    const NOM = { temperatura: "Temperatura", etp: "Evapotranspiración", balance: "Balance hídrico", bioclimatologia: "Bioclimatología", sequia: "Sequía", heladas: "Heladas", seleccion_fuente: "Selección de la fuente" };
    doc.vinetas(Object.entries(j.metodologia || {}).map(([k, v]) => `${NOM[k] || k}: ${v}`), { tam: 9.5 });
    if ((j.avisos || []).length) { doc.h2("Avisos"); j.avisos.forEach((t) => doc.aviso(t)); }

    doc.guardar(`${archivo(`METEO-Chimo ${A.tipo === "coto" ? A.matricula : A.municipio || "municipio"} ${P.etiqueta || ""}`)}.pdf`);
  }

  root.PdfMeteo = { informe };
})(window);
