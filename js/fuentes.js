/* METEO CV · acceso a datos externos desde el navegador.
   AEMET OpenData (normales 1991-2020 e inventario), Open-Meteo (ERA5-Land y altitudes)
   y Nominatim (límites municipales). Todo lo descargado se guarda en caché local. */
(function (root) {
  "use strict";
  const AEMET = "https://opendata.aemet.es/opendata/api";
  const URL_ALTA_AEMET = "https://opendata.aemet.es/centrodedescargas/altaUsuario";
  const DIA = 864e5;

  /* ---------- caché en localStorage con caducidad ---------- */
  const cache = {
    get(k) {
      try {
        const o = JSON.parse(localStorage.getItem("mcv:" + k));
        if (!o || (o.exp && o.exp < Date.now())) return null;
        return o.v;
      } catch (e) { return null; }
    },
    set(k, v, dias) {
      try { localStorage.setItem("mcv:" + k, JSON.stringify({ v, exp: Date.now() + dias * DIA })); }
      catch (e) { /* almacenamiento lleno o bloqueado: se trabaja sin caché */ }
    },
  };

  const ajustes = {
    get clave() { return (cache.get("clave_aemet") || "").trim(); },
    set clave(v) { cache.set("clave_aemet", (v || "").trim(), 3650); },
    get puente() { return (cache.get("puente") || "").trim(); },
    set puente(v) { cache.set("puente", (v || "").trim().replace(/\/+$/, ""), 3650); },
  };

  /* La clave AEMET es un JWT: se lee su contenido (correo, fecha de emisión y caducidad si la trae). */
  function leerClave(k) {
    try {
      const p = k.split(".")[1];
      const j = JSON.parse(decodeURIComponent(escape(atob(p.replace(/-/g, "+").replace(/_/g, "/")))));
      return {
        correo: j.sub || null,
        emitida: j.iat ? new Date(j.iat * 1000) : null,
        caduca: j.exp ? new Date(j.exp * 1000) : null,
      };
    } catch (e) { return null; }
  }

  function viaPuente(url) {
    const p = ajustes.puente;
    return p ? `${p}/?url=${encodeURIComponent(url)}` : url;
  }

  async function leerTexto(resp) {
    // AEMET declara ISO-8859-15 en los datos, pero no siempre: se prueba UTF-8 estricto y, si falla, ISO-8859-15.
    const buf = await resp.arrayBuffer();
    try { return new TextDecoder("utf-8", { fatal: true }).decode(buf); }
    catch (e) { return new TextDecoder("iso-8859-15").decode(buf); }
  }

  class ErrorAemet extends Error {
    constructor(msg, tipo) { super(msg); this.tipo = tipo; }
  }

  async function pedir(url, intento = 0) {
    let r;
    try { r = await fetch(viaPuente(url), { headers: { Accept: "application/json" } }); }
    catch (e) {
      throw new ErrorAemet(ajustes.puente
        ? "No se puede conectar con el puente de AEMET. Revisa su dirección en Ajustes."
        : "El navegador no puede conectar con AEMET (bloqueo de origen cruzado o sin red). Configura el puente en Ajustes.", "red");
    }
    if (r.status === 429 && intento < 3) {
      await new Promise((ok) => setTimeout(ok, [6000, 12000, 20000][intento]));
      return pedir(url, intento + 1);
    }
    if (r.status === 401) throw new ErrorAemet("AEMET rechaza la clave (no válida o caducada). Renuévala en Ajustes.", "clave");
    if (r.status === 429) throw new ErrorAemet("AEMET está limitando las consultas. Espera un minuto y repite.", "limite");
    if (!r.ok && r.status !== 404) throw new ErrorAemet(`AEMET ha respondido con error ${r.status}.`, "http");
    const txt = await leerTexto(r);
    try { return JSON.parse(txt); } catch (e) { throw new ErrorAemet("AEMET ha devuelto una respuesta que no es JSON.", "formato"); }
  }

  /* Petición en dos pasos: AEMET responde con un enlace temporal a los datos. */
  async function aemet(ruta, intento = 0) {
    try { return await aemet1(ruta); }
    catch (e) {
      // AEMET limita las consultas por minuto: se espera y se reintenta antes de rendirse
      if (e.tipo === "limite" && intento < 3) { await new Promise((ok) => setTimeout(ok, [8000, 15000, 25000][intento])); return aemet(ruta, intento + 1); }
      throw e;
    }
  }
  async function aemet1(ruta) {
    const clave = ajustes.clave;
    if (!clave) throw new ErrorAemet("No hay clave de AEMET guardada. Pégala en Ajustes.", "sinclave");
    const sep = ruta.includes("?") ? "&" : "?";
    const meta = await pedir(`${AEMET}${ruta}${sep}api_key=${encodeURIComponent(clave)}`);
    const est = +meta.estado;
    if (est === 401) throw new ErrorAemet("AEMET rechaza la clave (no válida o caducada). Renuévala en Ajustes.", "clave");
    if (est === 404) return null; // sin datos para esa petición
    if (est === 429) throw new ErrorAemet("AEMET está limitando las consultas. Espera un minuto y repite.", "limite");
    if (est !== 200 || !meta.datos) throw new ErrorAemet(meta.descripcion || `Respuesta de AEMET no esperada (estado ${meta.estado}).`, "http");
    return pedir(meta.datos);
  }

  /* Coordenadas del inventario AEMET: 394924N / 003321W (ggmmss + hemisferio). */
  function coordAemet(s) {
    const m = /^(\d{2,3})(\d{2})(\d{2}(?:\.\d+)?)([NSEW])$/.exec(String(s || "").trim());
    if (!m) { const v = parseFloat(String(s).replace(",", ".")); return isFinite(v) ? v : null; }
    const v = +m[1] + m[2] / 60 + m[3] / 3600;
    return m[4] === "S" || m[4] === "W" ? -v : v;
  }

  async function inventarioAemet(forzar = false) {
    if (!forzar) { const c = cache.get("inv_aemet"); if (c) return c; }
    const datos = await aemet("/valores/climatologicos/inventarioestaciones/todasestaciones");
    if (!Array.isArray(datos)) throw new ErrorAemet("El inventario de estaciones de AEMET ha llegado vacío.", "formato");
    // Comunitat Valenciana con margen de unos 40 km para cotos de borde
    const est = datos.map((e) => ({
      id: e.indicativo, nombre: e.nombre, provincia: e.provincia,
      lat: coordAemet(e.latitud), lon: coordAemet(e.longitud), alt: parseFloat(e.altitud),
    })).filter((e) => e.lat > 37.4 && e.lat < 41.2 && e.lon > -2.3 && e.lon < 1.1);
    cache.set("inv_aemet", est, 30);
    return est;
  }

  const num = (v) => {
    if (v == null) return null;
    const m = /-?\d+(?:[.,]\d+)?/.exec(String(v));
    return m ? parseFloat(m[0].replace(",", ".")) : null;
  };

  /* Normales 1991-2020: localiza los campos por prefijo, porque AEMET usa sufijos
     (_md media, _s desviación, _n nº de años...) y no siempre publica los mismos. */
  function interpretarNormales(filas) {
    const meses = filas.filter((f) => +f.mes >= 1 && +f.mes <= 12).sort((a, b) => a.mes - b.mes);
    if (meses.length !== 12) return null;
    const claves = Object.keys(Object.assign({}, ...meses));
    const campo = (pref) => {
      const c = claves.filter((k) => k.toLowerCase().startsWith(pref));
      return c.find((k) => /_md$/i.test(k)) || c.find((k) => k.toLowerCase() === pref) || null;
    };
    const usados = { T: campo("tm_mes"), TM: campo("tm_max"), Tm: campo("tm_min"), P: campo("p_mes"), Tabs: campo("ta_min") };
    const col = (k) => (k ? meses.map((f) => num(f[k])) : null);
    const n = { T: col(usados.T), TM: col(usados.TM), Tm: col(usados.Tm), P: col(usados.P), Tabs: col(usados.Tabs) };
    if (!n.T && n.TM && n.Tm) n.T = n.TM.map((x, i) => (x + n.Tm[i]) / 2);
    const ok = ["T", "TM", "Tm", "P"].every((k) => n[k] && n[k].every((v) => v != null && isFinite(v)));
    const extra = {};
    [["dias_helada", "nt_00"], ["dias_30", "nt_30"], ["dias_lluvia_1mm", "np_010"], ["dias_nieve", "n_nie"], ["humedad_relativa_pct", "hr"]].forEach(([nom, pref]) => {
      const c = campo(pref); if (!c) return;
      const v = col(c); if (v.filter((x) => x != null).length >= 11) extra[nom] = v;
    });
    return ok ? { ...n, campos_aemet: usados, extra } : null;
  }

  async function normalesAemet(id) {
    const k = "norm2_" + id;
    const c = cache.get(k);
    if (c !== null) return c || null;
    const datos = await aemet(`/valores/climatologicos/normales/estacion/${encodeURIComponent(id)}`);
    const n = Array.isArray(datos) ? interpretarNormales(datos) : null;
    cache.set(k, n || false, n ? 180 : 30); // también se recuerda que no tiene normales
    return n;
  }

  /* Valores mensuales de un año concreto (climatologías mensuales/anuales). Se pide año a año. */
  async function mensualesAemet(id, anio) {
    const k = `mens2_${id}_${anio}`;
    const c = cache.get(k);
    if (c !== null) return c || [];
    const datos = await aemet(`/valores/climatologicos/mensualesanuales/datos/anioini/${anio}/aniofin/${anio}/estacion/${encodeURIComponent(id)}`);
    const filas = (Array.isArray(datos) ? datos : []).map((f) => {
      const m = /^(\d{4})-(\d{1,2})$/.exec(String(f.fecha || ""));
      return m && +m[2] <= 12 ? { y: +m[1], m: +m[2], T: num(f.tm_mes), TM: num(f.tm_max), Tm: num(f.tm_min), P: num(f.p_mes), Tabs: num(f.ta_min),
        Tmax_abs: num(f.ta_max), hel: num(f.nt_00), c30: num(f.nt_30), llu: num(f.np_010 ?? f.n_llu), nie: num(f.n_nie), hr: num(f.hr), pmax: num(f.p_max) } : null;
    }).filter(Boolean);
    const anioCerrado = anio < new Date().getFullYear();
    cache.set(k, filas.length ? filas : false, anioCerrado ? 180 : 3);
    return filas;
  }

  /* Media mensual de una estación para un periodo (ini y fin «AAAA-MM»). Exige el 80 % de los meses de cada mes del año. */
  async function periodoAemet(id, ini, fin) {
    const y0 = +ini.slice(0, 4), y1 = +fin.slice(0, 4);
    const dentro = (f) => { const k = `${f.y}-${String(f.m).padStart(2, "0")}`; return k >= ini && k <= fin; };
    let filas = [];
    for (let y = y0; y <= y1; y++) filas = filas.concat((await mensualesAemet(id, y)).filter(dentro));
    const n = { T: [], TM: [], Tm: [], P: [], Tabs: [] }, cobertura = [];
    for (let m = 1; m <= 12; m++) {
      const fm = filas.filter((f) => f.m === m);
      const esperados = new Set(Array.from({ length: y1 - y0 + 1 }, (_, i) => y0 + i).filter((y) => dentro({ y, m }))).size;
      const val = (k) => fm.map((f) => f[k]).filter((v) => v != null && isFinite(v));
      const media = (a) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : null);
      cobertura.push(esperados ? val("P").length / esperados : 0);
      ["T", "TM", "Tm", "P", "Tabs"].forEach((k) => n[k].push(val(k).length / Math.max(1, esperados) >= 0.8 ? media(val(k)) : null));
    }
    if (n.T.some((v, i) => v == null) && n.TM.every((v) => v != null) && n.Tm.every((v) => v != null)) n.T = n.TM.map((x, i) => (x + n.Tm[i]) / 2);
    const ok = ["T", "TM", "Tm", "P"].every((k) => n[k].every((v) => v != null && isFinite(v)));
    if (!ok) return null;
    if (n.Tabs.some((v) => v == null)) n.Tabs = null;
    // días señalados medios por mes (solo si la estación los publica en casi todos los meses)
    const extra = {};
    [["dias_helada", "hel"], ["dias_30", "c30"], ["dias_lluvia_1mm", "llu"], ["dias_nieve", "nie"], ["humedad_relativa_pct", "hr"]].forEach(([nom, k]) => {
      const v = Array.from({ length: 12 }, (_, i) => { const a = filas.filter((f) => f.m === i + 1 && f[k] != null).map((f) => f[k]); return a.length ? a.reduce((x, y) => x + y, 0) / a.length : null; });
      if (v.filter((x) => x != null).length >= 11) extra[nom] = v.map((x) => (x == null ? null : Math.round(x * 10) / 10));
    });
    const anuales = {};
    filas.forEach((f) => { const a = (anuales[f.y] = anuales[f.y] || { n: 0, T: 0, P: 0, hel: 0, nhel: 0 }); a.n++; a.T += f.T ?? 0; a.P += f.P ?? 0; if (f.hel != null) { a.hel += f.hel; a.nhel++; } });
    const serie_anual = Object.entries(anuales).filter(([, a]) => a.n === 12).map(([y, a]) => ({ ano: +y, T: Math.round(a.T / 12 * 10) / 10, P: Math.round(a.P), dias_helada: a.nhel === 12 ? a.hel : null }));
    return { ...n, anos: new Set(filas.map((f) => f.y)).size, meses: filas.length, extra, serie_anual };
  }

  /* ---------- Open-Meteo ---------- */
  async function json(url, que) {
    let r;
    try { r = await fetch(url); } catch (e) { throw new Error(`No se puede conectar con ${que}.`); }
    const j = await r.json().catch(() => null);
    if (!r.ok || !j || j.error) throw new Error(`${que}: ${(j && j.reason) || "error " + r.status}`);
    return j;
  }

  async function altitudes(puntos) {
    const out = [];
    for (let i = 0; i < puntos.length; i += 100) {
      const b = puntos.slice(i, i + 100);
      const j = await json("https://api.open-meteo.com/v1/elevation?latitude=" + b.map((p) => p[1].toFixed(5)).join(",") +
        "&longitude=" + b.map((p) => p[0].toFixed(5)).join(","), "el servicio de altitudes");
      out.push(...j.elevation);
    }
    return out;
  }

  /* Serie diaria 1991-2020 de ERA5-Land en un punto, reducida por Open-Meteo a la altitud indicada. */
  async function era5Land(lat, lon, alt, ini = "1991-01-01", fin = "2020-12-31") {
    const k = `era5v3_${lat.toFixed(3)}_${lon.toFixed(3)}_${Math.round(alt)}_${ini}_${fin}`;
    const c = cache.get(k);
    if (c) return c;
    const VARS = { tmed: "temperature_2m_mean", tmax: "temperature_2m_max", tmin: "temperature_2m_min", prec: "precipitation_sum" };
    const base = "https://archive-api.open-meteo.com/v1/archive?latitude=" + lat.toFixed(4) + "&longitude=" + lon.toFixed(4) +
      `&start_date=${ini}&end_date=${fin}&elevation=${Math.round(alt)}&timezone=Europe%2FMadrid&daily=`;
    const pedirModelo = async (modelo, vars) => {
      const j = await json(base + vars.map((v) => VARS[v]).join(",") + "&models=" + modelo, `Open-Meteo (${modelo})`);
      return j;
    };
    const huecos = (a) => (!a || !a.length ? 1 : a.filter((v) => v == null).length / a.length);
    // 1) todo de ERA5-Land; 2) lo que falte (en Open-Meteo, la precipitación) de ERA5
    let j, origen = {};
    try { j = await pedirModelo("era5_land", Object.keys(VARS)); }
    catch (e) { j = null; }
    const serie = { fechas: j ? j.daily.time : null };
    const faltan = [];
    Object.keys(VARS).forEach((v) => {
      const a = j && j.daily[VARS[v]];
      if (a && huecos(a) < 0.02) { serie[v] = a; origen[v] = "ERA5-Land"; } else faltan.push(v);
    });
    let j2 = null;
    if (faltan.length) {
      j2 = await pedirModelo("era5", faltan);
      serie.fechas = serie.fechas || j2.daily.time;
      faltan.forEach((v) => {
        const a = j2.daily[VARS[v]];
        if (!a || huecos(a) >= 0.02) throw new Error(`Open-Meteo no ofrece ${VARS[v]} para este punto.`);
        serie[v] = a; origen[v] = "ERA5";
      });
    }
    const ref = j || j2;
    const n = root.Calc.normalesDesdeDiario(serie);
    ["T", "TM", "Tm", "P"].forEach((x) => {
      if (n[x].some((v) => v == null || !isFinite(v))) throw new Error(`El reanálisis ha llegado incompleto (${x}). Vuelve a intentarlo en unos minutos.`);
    });
    const hel = root.Calc.heladasDiarias(serie);
    // variables complementarias (viento, humedad, nieve, ETo) de ERA5; si alguna no existe, se sigue sin ella
    const OPC = { dir: "wind_direction_10m_dominant", vmax: "wind_speed_10m_max", nieve: "snowfall_sum", eto: "et0_fao_evapotranspiration", hr: "relative_humidity_2m_mean" };
    for (const grupo of [Object.keys(OPC), ["dir", "vmax", "nieve", "eto"]]) {
      try {
        const jo = await json(base + grupo.map((v) => OPC[v]).join(",") + "&models=era5", "Open-Meteo (variables complementarias)");
        if (jo.daily.time.length === serie.fechas.length) grupo.forEach((v) => { serie[v] = jo.daily[OPC[v]]; });
        break;
      } catch (e) { /* se prueba sin humedad; si tampoco, sin complementarias */ }
    }
    const C = root.Calc;
    const extra = { serie_anual: C.serieAnual(serie, lat), extremos: C.extremos(serie), ...C.vientoHumedad(serie) };
    const soloLand = Object.values(origen).every((o) => o === "ERA5-Land");
    const res = { normales: n, heladas: hel, modelo: soloLand ? "era5_land" : "era5_land+era5", origen_variables: origen,
      celda: { lat: ref.latitude, lon: ref.longitude }, elevacion: ref.elevation,
      periodo: `${ini.slice(0, 4)}-${fin.slice(0, 4)}`, ...extra };
    cache.set(k, res, 365);
    return res;
  }

  /* Valores mensuales de cada año (sirve para el formato que ya importa el Generador PTOC). */
  function serieMensual({ fechas, tmed, tmax, tmin, prec }) {
    const g = {};
    fechas.forEach((f, i) => {
      const k = f.slice(0, 7);
      const a = (g[k] = g[k] || { t: 0, x: 0, n: 0, p: 0, c: 0 });
      a.t += tmed[i]; a.x += tmax[i]; a.n += tmin[i]; a.p += prec[i]; a.c++;
    });
    return Object.entries(g).map(([k, a]) => ({
      fecha: `${k.slice(0, 4)}-${+k.slice(5, 7)}`,
      tm_mes: +(a.t / a.c).toFixed(1), tm_max: +(a.x / a.c).toFixed(1),
      tm_min: +(a.n / a.c).toFixed(1), p_mes: +a.p.toFixed(1),
    }));
  }

  /* ---------- Nominatim: municipio con su término ---------- */
  async function municipio(nombre) {
    const k = "mun_" + nombre.toLowerCase();
    const c = cache.get(k);
    if (c) return c;
    const url = "https://nominatim.openstreetmap.org/search?format=jsonv2&polygon_geojson=1&polygon_threshold=0.0004" +
      "&countrycodes=es&addressdetails=1&limit=8&q=" + encodeURIComponent(nombre + ", Comunitat Valenciana");
    const lista = await json(url, "el buscador de municipios (OpenStreetMap)");
    const cand = lista.filter((x) => x.geojson && /Polygon/.test(x.geojson.type) &&
      (x.category === "boundary" || x.class === "boundary") && x.type === "administrative");
    const r = cand[0] || lista.find((x) => x.geojson && /Polygon/.test(x.geojson.type));
    if (!r) throw new Error(`No encuentro el término municipal de «${nombre}» en la Comunitat Valenciana.`);
    const a = r.address || {};
    const res = { nombre: a.city || a.town || a.village || a.municipality || r.name, provincia: a.province || a.state_district || "",
      geom: r.geojson, osm: `${r.osm_type}/${r.osm_id}` };
    cache.set(k, res, 180);
    return res;
  }

  const API = { ajustes, cache, leerClave, URL_ALTA_AEMET, ErrorAemet, inventarioAemet, normalesAemet,
    interpretarNormales, coordAemet, mensualesAemet, periodoAemet, altitudes, era5Land, municipio, aemet };
  if (typeof module !== "undefined" && module.exports) module.exports = API;
  else root.Fuentes = API;
})(typeof self !== "undefined" ? self : this);
