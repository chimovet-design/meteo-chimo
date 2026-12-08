/* METEO-Chimo · interfaz. */
{
  const $ = (s) => document.querySelector(s);
  const { Fuentes, Geo, Ficha, Graficos } = self;
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmt = (x, d = 1) => (x == null ? "–" : Number(x).toLocaleString("es-ES", { minimumFractionDigits: d, maximumFractionDigits: d }));
  let tipo = "coto", actual = null, ocupado = false;

  /* ---------- avisos breves ---------- */
  let tToast;
  function toast(m, malo) {
    const t = $("#toast");
    t.textContent = m; t.style.background = malo ? "#c8313c" : "#103b55";
    t.style.opacity = 1; t.style.transform = "none";
    clearTimeout(tToast); tToast = setTimeout(() => { t.style.opacity = 0; t.style.transform = "translateY(8px)"; }, 4200);
  }
  function estado(html, clase = "") {
    const e = $("#estado");
    e.className = "estado" + (html ? " on " + clase : "");
    e.innerHTML = html || "";
  }

  /* ---------- IndexedDB para la capa de cotos que cargue el usuario ---------- */
  const idb = {
    abrir: () => new Promise((ok, mal) => { const r = indexedDB.open("meteo-chimo", 1); r.onupgradeneeded = () => r.result.createObjectStore("kv"); r.onsuccess = () => ok(r.result); r.onerror = () => mal(r.error); }),
    async get(k) { try { const db = await this.abrir(); return await new Promise((ok) => { const q = db.transaction("kv").objectStore("kv").get(k); q.onsuccess = () => ok(q.result); q.onerror = () => ok(null); }); } catch (e) { return null; } },
    async set(k, v) { try { const db = await this.abrir(); await new Promise((ok, mal) => { const t = db.transaction("kv", "readwrite"); t.objectStore("kv").put(v, k); t.oncomplete = ok; t.onerror = () => mal(t.error); }); return true; } catch (e) { return false; } },
    async del(k) { try { const db = await this.abrir(); db.transaction("kv", "readwrite").objectStore("kv").delete(k); } catch (e) { /* nada */ } },
  };

  async function cargarCapa() {
    const propia = await idb.get("capa");
    if (propia) Geo.cargarCapa(propia);
    else {
      const r = await fetch("data/cotos_cv.json");
      if (!r.ok) throw new Error("No se ha podido cargar la cartografía de cotos.");
      Geo.cargarCapa(await r.json());
    }
    const c = Geo.capa();
    $("#dlCotos").innerHTML = c.cotos.map((x) => `<option value="${esc(x.m)}">${esc(x.n)} · ${esc(x.tm[0] || "")}</option>`).join("");
    $("#capaInfo").innerHTML = `<b>${c.cotos.length.toLocaleString("es-ES")}</b> espacios cinegéticos cargados · ${esc(c.meta.fuente || "")}`;
  }

  /* GeoJSON oficial → formato ligero de la aplicación */
  function desdeGeoJSON(gj) {
    const txt = (v) => (v == null ? "" : String(v).trim());
    const n = (v) => (v == null || v === "" || isNaN(+v) ? null : Math.round(+v * 100) / 100);
    const cotos = gj.features.filter((f) => f.geometry && /Polygon/.test(f.geometry.type)).map((f) => {
      const p = f.properties || {};
      return { m: txt(p.matri_deno || p.matricula), n: txt(p.denominacion || p.nombre), tipo: txt(p.tipo_coto), clase: txt(p.clase_ec),
        aprov: txt(p.tipo_aprov), titular: txt(p.titular), tm: [p.tm1, p.tm2, p.tm3, p.tm4].map(txt).filter(Boolean), prov: txt(p.prov),
        comarca: txt(p.comarca), cercado: txt(p.cercado), sup: n(p.sup_ha), per: n(p.perimetro_m), scon: n(p.scon_ha), sjab: n(p.sjab_ha),
        sfor: n(p.sforestal_ha), g: f.geometry };
    });
    const c0 = cotos[0] && Geo.bbox(cotos[0].g);
    if (!c0 || Math.abs(c0[0]) > 180 || Math.abs(c0[1]) > 90)
      throw new Error("El GeoJSON no está en coordenadas geográficas (EPSG:4326). Expórtalo así desde QGIS o conviértelo con tools/convertir_cotos.py.");
    return { meta: { fuente: "capa cargada por el usuario", n: cotos.length }, cotos };
  }

  /* ---------- clave AEMET ---------- */
  function pintarClave() {
    const k = Fuentes.ajustes.clave, d = k ? Fuentes.leerClave(k) : null;
    const est = $("#claveEst"), b = $("#bClave");
    const caducada = d && d.caduca && d.caduca < new Date();
    b.classList.toggle("ko", !k || caducada);
    est.textContent = !k ? "sin clave" : caducada ? "caducada" : "guardada";
    const f = (x) => x.toLocaleDateString("es-ES", { day: "numeric", month: "long", year: "numeric" });
    $("#claveInfo").innerHTML = !k ? `<b class="ko">No hay ninguna clave guardada.</b> Sin clave se trabaja solo con ERA5-Land.`
      : `Estado: <b class="${caducada ? "ko" : "ok"}">${caducada ? "caducada" : "guardada"}</b>` +
        (d && d.correo ? ` · a nombre de <b>${esc(d.correo)}</b>` : "") +
        (d && d.emitida ? ` · emitida el ${f(d.emitida)}` : "") +
        (d && d.caduca ? ` · ${caducada ? "caducó" : "caduca"} el <b>${f(d.caduca)}</b>` : " · AEMET no indica fecha de caducidad en la clave; si deja de funcionar, renuévala");
    $("#aRenovar").href = Fuentes.URL_ALTA_AEMET;
  }

  /* ---------- periodo ---------- */
  const MESN = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
  const ym = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
  function ultimoMesCerrado() { // ERA5 llega con ~5 días de retraso
    const h = new Date(), lim = new Date(h.getFullYear(), h.getMonth(), h.getDate() - 6);
    const ultDia = new Date(lim.getFullYear(), lim.getMonth() + 1, 0).getDate();
    return lim.getDate() === ultDia ? new Date(lim.getFullYear(), lim.getMonth(), 1) : new Date(lim.getFullYear(), lim.getMonth() - 1, 1);
  }
  const UMC = ultimoMesCerrado();
  const Y = UMC.getMonth() === 11 ? UMC.getFullYear() : UMC.getFullYear() - 1; // último año completo
  const ini12 = new Date(UMC.getFullYear(), UMC.getMonth() - 11, 1);
  const PERIODOS = [
    ["normal", "Normal climática 1991-2020", null],
    ["12m", `Últimos 12 meses (${MESN[ini12.getMonth()].slice(0, 3)} ${ini12.getFullYear()} – ${MESN[UMC.getMonth()].slice(0, 3)} ${UMC.getFullYear()})`, { ini: ym(ini12), fin: ym(UMC) }],
    ...[0, 1, 2, 3].map((k) => [String(Y - k), `Año ${Y - k}`, { ini: `${Y - k}-01`, fin: `${Y - k}-12` }]),
    ["5a", `Últimos 5 años (${Y - 4}-${Y})`, { ini: `${Y - 4}-01`, fin: `${Y}-12` }],
    [`${Y - 9}-${Y}`, `Últimos 10 años (${Y - 9}-${Y})`, { ini: `${Y - 9}-01`, fin: `${Y}-12` }],
    ["otro", "Otro periodo…", null],
  ];
  $("#selPeriodo").innerHTML = PERIODOS.map(([v, t]) => `<option value="${v}">${esc(t)}</option>`).join("");
  $("#selPeriodo").value = "5a"; // periodo por defecto elegido por Chimo
  $("#pIni").max = $("#pFin").max = ym(UMC);
  $("#selPeriodo").addEventListener("change", () => $("#otro").classList.toggle("on", $("#selPeriodo").value === "otro"));
  function periodoElegido() {
    const v = $("#selPeriodo").value;
    if (v === "otro") {
      const ini = $("#pIni").value, fin = $("#pFin").value;
      if (!ini || !fin) throw new Error("Indica el mes de inicio y el de fin del periodo.");
      return { ini, fin, clave: `${ini}_${fin}` };
    }
    const p = PERIODOS.find((x) => x[0] === v);
    return p[2] ? { ...p[2], clave: v } : { normal: true, clave: "normal" };
  }
  function ponerPeriodo(clave) { // desde la URL: normal, 12m, 2024, 2016-2025 o 2024-03_2025-02
    if (!clave) return;
    if (PERIODOS.some((x) => x[0] === clave)) { $("#selPeriodo").value = clave; return; }
    let m = /^(\d{4})(?:-(\d{4}))?$/.exec(clave);
    if (m) { $("#selPeriodo").value = "otro"; $("#pIni").value = `${m[1]}-01`; $("#pFin").value = `${m[2] || m[1]}-12`; }
    m = /^(\d{4}-\d{2})_(\d{4}-\d{2})$/.exec(clave);
    if (m) { $("#selPeriodo").value = "otro"; $("#pIni").value = m[1]; $("#pFin").value = m[2]; }
    $("#otro").classList.toggle("on", $("#selPeriodo").value === "otro");
  }

  /* ---------- recientes ---------- */
  const recientes = () => Fuentes.cache.get("recientes") || [];
  function pintarRecientes() {
    $("#recientes").innerHTML = recientes().map((r, i) => `<button type="button" data-rec="${i}">${esc(r.etiqueta)}</button>`).join("");
  }
  function anotarReciente(t, q, etiqueta, periodo) {
    const l = recientes().filter((r) => !(r.tipo === t && r.q === q && (r.periodo || "normal") === periodo));
    l.unshift({ tipo: t, q, etiqueta, periodo });
    Fuentes.cache.set("recientes", l.slice(0, 8), 3650);
    pintarRecientes();
  }

  function ponerTipo(t) {
    tipo = t;
    document.querySelectorAll(".seg button").forEach((b) => b.classList.toggle("on", b.dataset.t === t));
    const q = $("#q");
    q.placeholder = t === "coto" ? "Matrícula o nombre del coto (p. ej. CS-10161)" : "Nombre del municipio (p. ej. Requena)";
    q.setAttribute("list", t === "coto" ? "dlCotos" : "");
  }

  /* ---------- generar ---------- */
  async function generar(t, q) {
    if (ocupado) return;
    q = String(q || "").trim();
    if (!q) { toast("Escribe una matrícula o un municipio.", true); return; }
    ocupado = true; $("#bGen").disabled = true;
    $("#vacio").style.display = "none";
    const t0 = performance.now();
    const prog = (m) => estado(`${esc(m)}<div class="barra"><i></i></div>`);
    try {
      const per = periodoElegido();
      const f = await Ficha.generar({ tipo: t, consulta: q, fuente: $("#selFuente").value, capacidad: +$("#capSuelo").value || 100, periodo: per }, prog);
      actual = f;
      pintarFicha(f);
      const etiqueta = f.amb.tipo === "coto" ? f.amb.matricula : f.amb.municipio;
      anotarReciente(t, etiqueta, etiqueta + (per.clave !== "normal" ? ` · ${f.per.etiqueta}` : ""), per.clave);
      const u = new URL(location.href); u.search = `?${t}=${encodeURIComponent(etiqueta)}` + (per.clave !== "normal" ? `&periodo=${encodeURIComponent(per.clave)}` : ""); history.replaceState(null, "", u);
      estado("");
      toast(`Ficha generada en ${((performance.now() - t0) / 1000).toFixed(1)} s.`);
    } catch (e) {
      console.error(e);
      let h = `<b>No se ha podido generar la ficha.</b> ${esc(e.message)}`;
      if (e.parecidos && e.parecidos.length)
        h += `<div class="parecidos">${e.parecidos.map((c) => `<button class="btn" type="button" data-coto="${esc(c.m)}">${esc(c.m)} · ${esc(c.n)}</button>`).join("")}</div>`;
      estado(h, "err");
    } finally { ocupado = false; $("#bGen").disabled = false; }
  }

  /* ---------- pintar la ficha ---------- */
  function pintarFicha(f) {
    const { amb, rel, r, el, origen } = f, a = r.anual, rm = r.indices.rivas_martinez, th = r.indices.thornthwaite;
    const titulo = amb.tipo === "coto" ? `${esc(amb.denominacion)} <small class="n">${esc(amb.matricula)}</small>` : `Término municipal de ${esc(amb.municipio)}`;
    const sub = amb.tipo === "coto"
      ? `${esc(amb.terminos_municipales.join(", "))} · ${esc(amb.provincia)} · ${fmt(amb.superficie_ha, 0)} ha · ${esc(amb.tipo_coto)} · caza ${esc(amb.aprovechamiento.toLowerCase())}`
      : `${esc(amb.provincia)} · ${fmt(amb.superficie_ha, 0)} ha · ${amb.cotos_en_el_termino.length} cotos en el término`;
    const fuenteTxt = el.fuente === "AEMET"
      ? `<b>Periodo ${esc(f.per.etiqueta)} · fuente principal: AEMET ${esc(origen.estacion.nombre)}</b> (${esc(origen.estacion.indicativo)}, ${origen.estacion.altitud_m} m, a ${fmt(origen.estacion.distancia_km)} km), ${f.per.normal ? "normales" : "valores mensuales"} corregidos a ${rel.media_m} m.`
      : `<b>Periodo ${esc(f.per.etiqueta)} · fuente principal: reanálisis ERA5</b> en el centro del ámbito, serie diaria ajustada a ${rel.media_m} m.`;
    const T = (m) => (m == null ? "–" : fmt(m));
    const filas = r.mensual.map((m) => `<tr><td>${m.mes}</td><td>${T(m.T)}</td><td>${T(m.TM)}</td><td>${T(m.Tm)}</td><td>${T(m.Tabs)}</td><td${m.seco_gaussen ? ' class="seco"' : ""}>${T(m.P)}</td><td>${T(m.ETP)}</td><td>${T(m.ETR)}</td><td>${T(m.reserva)}</td><td>${T(m.deficit)}</td><td>${T(m.excedente)}</td></tr>`).join("");
    const h = r.heladas;
    $("#ficha").innerHTML = `
      <div class="cab"><div><h2>${titulo}</h2><p>${sub}</p></div>
        <div class="acciones"><button class="btn pri" type="button" id="bJSON">Descargar JSON para el Generador PTOC</button><button class="btn" type="button" id="bTexto">Copiar texto</button><button class="btn" type="button" id="bEnlace">Copiar enlace</button><button class="btn" type="button" id="bPDF">Descargar PDF</button></div></div>
      <div class="kpi">
        <div><span>Temperatura media</span><b>${fmt(a.T)} °C</b></div>
        <div><span>Precipitación anual</span><b>${fmt(a.P, 0)} mm</b></div>
        <div><span>ETP (Thornthwaite)</span><b>${fmt(a.ETP, 0)} mm</b></div>
        <div><span>Piso bioclimático</span><b class="txt">${esc(rm.piso_bioclimatico || rm.macrobioclima)}</b></div>
        <div><span>Meses secos (Gaussen)</span><b>${r.sequia.meses_secos_gaussen}</b></div>
        <div><span>Altitud media (mín.–máx.)</span><b>${rel.media_m} m</b><span>${rel.min_m}–${rel.max_m} m</span></div>
      </div>
      <div class="fuente">${fuenteTxt}<br><small>${esc(el.motivo)}</small></div>
      ${f.avisos.length ? `<ul class="avisos">${f.avisos.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : ""}
      ${amb.tipo === "municipio" && amb.cotos_en_el_termino.length ? `<section class="bloque"><h3>Cotos del término municipal</h3><div class="chips">${amb.cotos_en_el_termino.map((c) => `<button type="button" data-coto="${esc(c.matricula)}">${esc(c.matricula)} · ${esc(c.denominacion)}</button>`).join("")}</div></section>` : ""}
      <section class="bloque"><h3>Gráficos</h3><div class="figs">${f.graficos.map((g, i) => `<figure>${g.svg}<figcaption><span>${esc(g.titulo)}</span><button class="btn" type="button" data-png="${i}">PNG</button></figcaption></figure>`).join("")}</div></section>
      <section class="bloque"><h3>Valores mensuales <small class="n">°C y mm · en rojo, meses secos</small></h3><div class="scroll"><table>
        <thead><tr><th>Mes</th><th>T</th><th>T máx</th><th>T mín</th><th>T mín abs</th><th>P</th><th>ETP</th><th>ETR</th><th>Reserva</th><th>Déficit</th><th>Excedente</th></tr></thead>
        <tbody>${filas}<tr class="tot"><td>Año</td><td>${fmt(a.T)}</td><td>${fmt(a.TM_mes_calido)}*</td><td>${fmt(a.Tm_mes_frio)}*</td><td></td><td>${fmt(a.P, 0)}</td><td>${fmt(a.ETP, 0)}</td><td>${fmt(a.ETR, 0)}</td><td></td><td>${fmt(a.deficit, 0)}</td><td>${fmt(a.excedente, 0)}</td></tr></tbody></table></div>
        <small class="n">* Máxima media del mes más cálido y mínima media del mes más frío.</small></section>
      <section class="bloque"><h3>Índices climáticos y bioclimáticos</h3><div class="idx">
        <div><h4>Rivas-Martínez</h4><p>It = ${rm.It} · Ic = ${fmt(rm.Ic)}${rm.compensacion_C ? ` · Itc = ${rm.Itc}` : ""}</p><p>Io = ${fmt(rm.Io, 2)} · Ios2 = ${fmt(rm.Ios2, 2)} · Tp = ${rm.Tp}</p><p><b>${esc(rm.piso_bioclimatico || rm.macrobioclima)}</b></p></div>
        <div><h4>Thornthwaite</h4><p>Im = ${fmt(th.Im)} · Ih = ${fmt(th.Ih)} · Ia = ${fmt(th.Ia)}</p><p>Clima ${esc(th.tipo)} (${esc(th.clave)})</p></div>
        <div><h4>Otros índices</h4><p>Martonne ${fmt(r.indices.martonne)} (${esc(r.indices.martonne_tipo)})</p><p>Lang ${fmt(r.indices.lang)} · Dantín-Revenga ${fmt(r.indices.dantin_revenga, 2)}</p><p>Emberger Q2 ${fmt(r.indices.emberger_Q2)}</p></div>
        <div><h4>Heladas</h4><p>Seguras: ${esc(h.meses_helada_segura.join(", ") || "ninguna")}</p><p>Probables: ${esc((h.meses_helada_probable || []).join(", ") || "ninguna")}</p>${h.dias_helada_ano != null ? `<p>${fmt(h.dias_helada_ano)} días/año${h.primera_helada_media ? ` · del ${esc(h.primera_helada_media)} al ${esc(h.ultima_helada_media)}` : ""}</p>` : ""}</div>
        <div><h4>Precipitación</h4><p>Régimen ${esc(r.estacionalidad.regimen)}</p><p>${Object.entries(r.estacionalidad.por_estacion_mm).map(([k, v]) => `${k} ${v}`).join(" · ")} mm</p></div>
      </div></section>
      ${bloquesExtra(f)}
      <section class="bloque texto"><h3>Texto para el apartado de clima <button class="btn" type="button" id="bTexto2">Copiar</button></h3>${f.texto.parrafos.map((p) => `<p>${esc(p)}</p>`).join("")}</section>
      <section class="bloque"><h3>Fuentes y control</h3>
        <p><b>Comparación entre fuentes</b> (si difieren mucho, conviene revisar cuál representa mejor el coto):</p>
        <div class="scroll"><table><thead><tr><th>Fuente</th><th>T (°C)</th><th>P (mm)</th><th>ETP</th><th>Itc</th><th>Io</th><th>Piso</th></tr></thead><tbody>
        ${f.comparacion.map((c) => `<tr><td>${esc(c.fuente)}</td><td>${fmt(c.T)}</td><td>${fmt(c.P, 0)}</td><td>${fmt(c.ETP, 0)}</td><td>${c.Itc}</td><td>${fmt(c.Io, 2)}</td><td>${esc(c.piso || "–")}</td></tr>`).join("")}</tbody></table></div>
        <p style="margin-top:14px"><b>Estaciones AEMET más próximas</b></p>
        <div class="scroll"><table><thead><tr><th>Estación</th><th>Indicativo</th><th>Altitud</th><th>Distancia</th><th>Desnivel</th><th>Normales</th></tr></thead><tbody>
        ${f.estaciones.map((s) => `<tr><td>${s.utilizada ? "<b>" : ""}${esc(s.nombre)}${s.utilizada ? "</b> (utilizada)" : ""}</td><td>${esc(s.indicativo)}</td><td>${s.altitud_m} m</td><td>${fmt(s.distancia_km)} km</td><td>${s.desnivel_m > 0 ? "+" : ""}${s.desnivel_m} m</td><td>${s.normales_1991_2020 == null ? "no consultada" : s.normales_1991_2020 ? "sí" : "no"}</td></tr>`).join("") || `<tr><td colspan="6">Sin datos de AEMET</td></tr>`}</tbody></table></div>
      </section>`;
  }

  /* ---------- tablas complementarias ---------- */
  function bloquesExtra(f) {
    const M3 = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];
    const v = (x, d = 1) => (x == null ? "–" : fmt(x, d));
    let h = "";
    const g = f.gradiente;
    if (g) h += `<section class="bloque"><h3>Clima dentro del ${f.amb.tipo === "coto" ? "coto" : "término"} <small class="n">zonas baja (percentil 10 de altitud), media y alta (percentil 90)</small></h3><div class="scroll"><table>
      <thead><tr><th>Zona</th><th>Altitud</th><th>T media</th><th>Mín. mes frío</th><th>Máx. mes cálido</th><th>P</th><th>ETP</th><th>Itc</th><th>Io</th><th>Piso bioclimático</th></tr></thead><tbody>
      ${g.map((z) => `<tr><td>${{ zona_baja: "Baja", media: "Media", zona_alta: "Alta" }[z.zona]}</td><td>${z.altitud_m} m</td><td>${v(z.T)}</td><td>${v(z.Tm_mes_frio)}</td><td>${v(z.TM_mes_calido)}</td><td>${v(z.P, 0)}</td><td>${v(z.ETP, 0)}</td><td>${z.Itc}</td><td>${v(z.Io, 2)}</td><td>${esc(z.piso || "–")}</td></tr>`).join("")}
      </tbody></table></div><small class="n">Temperaturas trasladadas con 0,65 °C/100 m; la precipitación no se corrige con la altitud.</small></section>`;
    const an = f.anom;
    if (an) h += `<section class="bloque"><h3>Comparación con la normal 1991-2020 <small class="n">${esc(an.referencia)}</small></h3>
      <div class="kpi"><div><span>Temperatura</span><b>${an.anual.dT > 0 ? "+" : ""}${v(an.anual.dT)} °C</b><span>${v(an.anual.T_periodo)} frente a ${v(an.anual.T_normal)} °C</span></div>
      <div><span>Precipitación</span><b>${an.anual.dP_pct > 0 ? "+" : ""}${an.anual.dP_pct} %</b><span>${an.anual.P_periodo} frente a ${an.anual.P_normal} mm</span></div></div>
      <div class="scroll"><table><thead><tr><th>Mes</th>${M3.map((m) => `<th>${m}</th>`).join("")}</tr></thead><tbody>
      <tr><td>ΔT (°C)</td>${an.mensual.map((m) => `<td>${Math.abs(m.dT) < 0.05 ? "0,0" : (m.dT > 0 ? "+" : "") + v(m.dT)}</td>`).join("")}</tr>
      <tr><td>P periodo (mm)</td>${an.mensual.map((m) => `<td>${m.P_periodo}</td>`).join("")}</tr>
      <tr><td>P normal (mm)</td>${an.mensual.map((m) => `<td>${m.P_normal}</td>`).join("")}</tr>
      <tr><td>ΔP (%)</td>${an.mensual.map((m) => `<td${m.dP_pct <= -40 ? ' class="seco"' : ""}>${m.dP_pct == null ? "–" : (m.dP_pct > 0 ? "+" : "") + m.dP_pct}</td>`).join("")}</tr>
      </tbody></table></div></section>`;
    const sa = f.serieAnual;
    if (sa && sa.era5.length) {
      const ae = Object.fromEntries((sa.aemet || []).map((a) => [a.ano, a]));
      const conA = (sa.aemet || []).length > 0;
      h += `<section class="bloque"><h3>Serie año a año <small class="n">reanálisis ERA5 en el ámbito${conA ? " y estación AEMET" : ""}</small></h3><div class="scroll"><table>
        <thead><tr><th>Año</th><th>T</th><th>P</th><th>ETP</th><th>Déficit</th><th>Meses secos</th><th>Días helada</th><th>Días ≥ 35 °C</th><th>Noches trop.</th><th>Días lluvia</th><th>P máx. 24 h</th>${conA ? "<th>T AEMET</th><th>P AEMET</th><th>Helada AEMET</th>" : ""}</tr></thead><tbody>
        ${sa.era5.map((a) => `<tr><td>${a.ano}</td><td>${v(a.T)}</td><td>${a.P}</td><td>${a.ETP}</td><td>${a.deficit}</td><td>${a.meses_secos}</td><td>${a.dias_helada}</td><td>${a.dias_35}</td><td>${a.noches_tropicales}</td><td>${a.dias_lluvia}</td><td>${v(a.p_max_24h)}</td>${conA ? `<td>${v(ae[a.ano] && ae[a.ano].T)}</td><td>${ae[a.ano] ? ae[a.ano].P : "–"}</td><td>${ae[a.ano] && ae[a.ano].dias_helada != null ? ae[a.ano].dias_helada : "–"}</td>` : ""}</tr>`).join("")}
        </tbody></table></div><small class="n">ERA5 tiende a dar menos heladas y extremos más suaves que una estación, sobre todo en hondonadas.</small></section>`;
    }
    const c = f.complementos || {}, ex = c.extremos;
    if (ex) {
      const ea = ex.anual, em = ex.mensual, A = c.dias_aemet;
      const fila = (t, arr, d = 1) => (arr ? `<tr><td>${t}</td>${arr.map((x) => `<td>${v(x, d)}</td>`).join("")}</tr>` : "");
      h += `<section class="bloque"><h3>Extremos y días clave <small class="n">serie diaria ${esc(f.per.etiqueta)}</small></h3>
        <div class="kpi">
          <div><span>Máxima absoluta</span><b>${v(ex.t_max_abs.valor)} °C</b><span>${esc(ex.t_max_abs.texto)}</span></div>
          <div><span>Mínima absoluta</span><b>${v(ex.t_min_abs.valor)} °C</b><span>${esc(ex.t_min_abs.texto)}</span></div>
          <div><span>Máx. lluvia en 24 h</span><b>${v(ex.p_max_24h.valor)} mm</b><span>${esc(ex.p_max_24h.texto)}</span></div>
          <div><span>Racha seca más larga</span><b>${ex.racha_seca_max.dias} días</b><span>${esc(ex.racha_seca_max.texto || "")}</span></div>
          <div><span>Días de helada / año</span><b>${v(ea.dias_helada)}</b><span>${f.r.heladas.dias_helada_ano_aemet != null ? `AEMET: ${v(f.r.heladas.dias_helada_ano_aemet)}` : "reanálisis"}</span></div>
          <div><span>Días ≥ 35 °C / año</span><b>${v(ea.dias_35)}</b><span>noches tropicales: ${v(ea.noches_tropicales)}</span></div>
        </div>
        <div class="scroll"><table><thead><tr><th>Media por mes</th>${M3.map((m) => `<th>${m}</th>`).join("")}</tr></thead><tbody>
        ${fila("Días de helada", em.dias_helada)}${A && A.dias_helada ? fila("Días de helada (AEMET)", A.dias_helada) : ""}
        ${fila("Días ≥ 30 °C", em.dias_30)}${fila("Días ≥ 35 °C", em.dias_35)}${fila("Noches tropicales", em.noches_tropicales)}
        ${fila("Días de lluvia ≥ 1 mm", em.dias_lluvia_1mm)}${fila("Días de nieve", em.dias_nieve)}
        ${fila("Humedad relativa (%)", c.humedad_relativa_pct, 0)}${fila("ETo FAO-56 (mm)", c.eto_fao56_mm, 0)}${fila("Racha máx. viento (km/h)", c.viento_max_medio_kmh, 0)}
        </tbody></table></div><small class="n">${esc(ex.criterio)}</small></section>`;
    }
    if (c.viento) {
      const vi = c.viento, pe = vi.dominante_por_estacion;
      h += `<section class="bloque"><h3>Viento <small class="n">dirección dominante diaria</small></h3><div class="scroll"><table>
        <thead><tr><th>Rumbo</th>${vi.rosa.map((x) => `<th>${x.rumbo}</th>`).join("")}</tr></thead><tbody>
        <tr><td>Frecuencia (%)</td>${vi.rosa.map((x) => `<td>${v(x.frecuencia_pct)}</td>`).join("")}</tr>
        <tr><td>Racha media (km/h)</td>${vi.rosa.map((x) => `<td>${v(x.racha_media_kmh, 0)}</td>`).join("")}</tr></tbody></table></div>
        <p>Dominante: <b>${vi.dominante}</b> · invierno ${pe.invierno} · primavera ${pe.primavera} · verano ${pe.verano} · otoño ${pe.otono}</p></section>`;
    }
    return h;
  }

  function descargar(nombre, contenido, tipoMime) {
    const a = document.createElement("a");
    a.href = typeof contenido === "string" && contenido.startsWith("data:") ? contenido : URL.createObjectURL(new Blob([contenido], { type: tipoMime }));
    a.download = nombre; document.body.appendChild(a); a.click(); a.remove();
  }
  const nombreBase = (f) => ("METEO-Chimo_" + (f.amb.tipo === "coto" ? f.amb.matricula : f.amb.municipio) + "_" + f.per.etiqueta).replace(/[^\p{L}\p{N}._-]+/gu, "_");
  async function copiar(t, ok) {
    try { await navigator.clipboard.writeText(t); toast(ok); } catch (e) { toast("El navegador no deja copiar; selecciona el texto a mano.", true); }
  }

  const INSTR = `Quiero que el Generador PTOC importe también el JSON que genera mi aplicación METEO-Chimo (datos climáticos del apartado 3.4). No cambies nada más del generador.

Cómo reconocerlo: es un objeto JSON (no un array) con "schema": "meteo-chimo.ficha-climatica". Ahora mismo cae en la rama de error de los .json; añade una rama igual que la de "biodiversidad-cv.report".

Qué hacer al importarlo:
1. El bloque j.generador_ptoc.clima ya tiene la misma forma que S.clima: { meses:[{t,x,n,p}×12], anios, estacion, periodo, fuente, lat }. Basta con S.clima = Object.assign(S.clima||{}, j.generador_ptoc.clima).
2. Guarda además en S.clima.meteo los bloques j.indices (Rivas-Martínez: It, Itc, Io, Ios2, termotipo, ombrotipo, piso_bioclimatico; Thornthwaite; Martonne; Emberger), j.heladas, j.sequia, j.estacionalidad, j.ambito.altitud y j.fuente_principal, para usarlos al redactar el 3.4 y el 3.5 (piso bioclimático).
3. j.texto_ptoc.parrafos es el texto del apartado de clima ya redactado: ofrécelo como texto propuesto del 3.4, editable.
4. j.graficos es una lista de figuras {id, titulo, ancho_cm, svg, png_base64}: climodiagrama de Walter-Lieth, balance hídrico y mapa de estaciones. Para el Word usa png_base64 (PNG a 2×) con el ancho_cm indicado y el título como pie de figura.
5. En el resumen de importación indica la fuente (j.fuente_principal.fuente y j.fuente_principal.motivo), el periodo (j.periodo.etiqueta) y muestra j.avisos si los hay.
6. Bloques complementarios para tablas del Word (todos opcionales; si vienen a null, no se ponen):
   - j.serie_anual.era5 y j.serie_anual.aemet: tabla año a año (T, P, ETP, déficit, meses secos, días de helada, días ≥ 35 °C, noches tropicales, días de lluvia, P máxima en 24 h).
   - j.extremos: máxima y mínima absolutas con fecha, lluvia máxima en 24 h, racha seca más larga y días señalados por mes (j.extremos.mensual) y por año (j.extremos.anual).
   - j.gradiente_interno: clima y piso bioclimático en la zona baja, media y alta del coto (útil para el 3.5 de vegetación).
   - j.comparacion_normal: diferencias mensuales y anuales del periodo frente a 1991-2020.
   - j.viento (rosa de vientos y dominante por estación), j.humedad_relativa_mensual_pct, j.eto_fao56_mensual_mm, j.nieve_mensual_cm, j.dias_senalados_aemet.
   - j.heladas.dias_helada_ano_aemet: si existe, es el número de heladas de referencia (medido en estación).`;

  /* ---------- eventos ---------- */
  document.addEventListener("click", async (ev) => {
    const b = ev.target.closest("button,[data-cerrar]");
    if (!b) return;
    if (b.matches(".seg button")) { ponerTipo(b.dataset.t); $("#q").focus(); return; }
    if (b.dataset.coto) { ponerTipo("coto"); $("#q").value = b.dataset.coto; generar("coto", b.dataset.coto); scrollTo({ top: 0, behavior: "smooth" }); return; }
    if (b.dataset.rec != null) { const r = recientes()[+b.dataset.rec]; if (r) { ponerTipo(r.tipo); $("#q").value = r.q; ponerPeriodo(r.periodo || "normal"); generar(r.tipo, r.q); } return; }
    if (b.dataset.png != null && actual) { const g = actual.graficos[+b.dataset.png]; descargar(`${nombreBase(actual)}_${g.id}.png`, await Graficos.aPng(g.svg), "image/png"); return; }
    if (b.hasAttribute("data-cerrar")) { b.closest("dialog").close(); return; }
    switch (b.id) {
      case "bAjustes": case "bClave": pintarClave(); $("#dAjustes").showModal(); break;
      case "bJSON": {
        b.disabled = true;
        try { const j = await Ficha.json(actual); j.instrucciones_generador_ptoc = INSTR; descargar(`${nombreBase(actual)}.json`, JSON.stringify(j, null, 1), "application/json"); toast("JSON descargado. Súbelo al Generador PTOC."); }
        catch (e) { toast("No se ha podido crear el JSON: " + e.message, true); }
        b.disabled = false; break;
      }
      case "bPDF": {
        const txt = b.textContent; b.disabled = true; b.textContent = "Preparando PDF…";
        try { await PdfMeteo.informe(actual, Ficha.VERSION); toast("PDF descargado."); }
        catch (e) { console.error(e); toast("No se ha podido crear el PDF: " + e.message, true); }
        b.disabled = false; b.textContent = txt; break;
      }
      case "bTexto": case "bTexto2": copiar(actual.texto.parrafos.join("\n\n"), "Texto copiado."); break;
      case "bEnlace": copiar(location.href, "Enlace copiado. Puedes guardarlo en marcadores."); break;
      case "bGuardarClave": {
        const k = $("#nuevaClave").value.replace(/\s+/g, "");
        if (!k) { toast("Pega primero la clave.", true); break; }
        if (!Fuentes.leerClave(k)) toast("Eso no parece una clave de AEMET (debería empezar por «eyJ»). Se guarda igualmente.", true);
        Fuentes.ajustes.clave = k; $("#nuevaClave").value = ""; pintarClave();
        toast("Clave guardada. Pulsa «Comprobar clave» para verificarla.");
        break;
      }
      case "bBorrarClave": Fuentes.ajustes.clave = ""; pintarClave(); toast("Clave borrada."); break;
      case "bComprobar": {
        b.disabled = true; b.textContent = "Comprobando…";
        try { const inv = await Fuentes.inventarioAemet(true); toast(`Clave válida: AEMET responde (${inv.length} estaciones en la zona).`); $("#claveInfo").insertAdjacentHTML("beforeend", `<br><b class="ok">Comprobada: AEMET la acepta.</b>`); }
        catch (e) { toast(e.message, true); $("#claveInfo").insertAdjacentHTML("beforeend", `<br><b class="ko">${esc(e.message)}</b>`); }
        b.disabled = false; b.textContent = "Comprobar clave"; break;
      }
      case "bGuardarPuente": Fuentes.ajustes.puente = $("#puente").value; toast(Fuentes.ajustes.puente ? "Puente guardado." : "Puente desactivado."); break;
      case "bCapaOrig": await idb.del("capa"); await cargarCapa(); toast("Se usa de nuevo la capa incluida."); break;
      case "bCopiarInstr": copiar(INSTR, "Instrucciones copiadas: pégalas en el chat del Generador PTOC."); break;
    }
  });

  $("#fBuscar").addEventListener("submit", (e) => { e.preventDefault(); generar(tipo, $("#q").value); });
  $("#fCapa").addEventListener("change", async (e) => {
    const file = e.target.files[0]; if (!file) return;
    try {
      const j = JSON.parse(await file.text());
      const capa = j.cotos ? j : j.type === "FeatureCollection" ? desdeGeoJSON(j) : null;
      if (!capa) throw new Error("El archivo no es una capa de cotos reconocible.");
      capa.meta = { ...(capa.meta || {}), fuente: `${file.name} (cargada el ${new Date().toLocaleDateString("es-ES")})` };
      await idb.set("capa", capa); Geo.cargarCapa(capa); await cargarCapa();
      toast(`Capa cargada: ${capa.cotos.length} cotos.`);
    } catch (err) { toast(err.message, true); }
    e.target.value = "";
  });
  ["selFuente", "capSuelo"].forEach((id) => {
    const el = $("#" + id), v = Fuentes.cache.get("aj_" + id);
    if (v != null) el.value = v;
    el.addEventListener("change", () => Fuentes.cache.set("aj_" + id, el.value, 3650));
  });
  $("#puente").value = Fuentes.ajustes.puente;

  /* ---------- arranque ---------- */
  pintarClave(); pintarRecientes();
  cargarCapa().then(() => {
    const p = new URLSearchParams(location.search);
    const t = p.has("coto") ? "coto" : p.has("municipio") ? "municipio" : null;
    if (t) { ponerTipo(t); $("#q").value = p.get(t); ponerPeriodo(p.get("periodo")); generar(t, p.get(t)); }
    else if (!Fuentes.ajustes.clave) toast("Pega tu clave de AEMET en Ajustes para usar sus estaciones.");
  }).catch((e) => estado(`<b>${esc(e.message)}</b>`, "err"));
}
