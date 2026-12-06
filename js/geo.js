/* METEO CV · geometría: cotos, búsqueda, muestreo de puntos y distancias.
   Se trabaja en una proyección local equirectangular (error < 0,5 % a escala de coto). */
(function (root) {
  "use strict";
  const R = 6371008.8;
  const norm = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "")
    .toUpperCase().replace(/[^A-Z0-9]/g, "");

  function proyector(lat0) {
    const k = Math.cos((lat0 * Math.PI) / 180);
    return {
      a: ([lon, lat]) => [(R * lon * Math.PI * k) / 180, (R * lat * Math.PI) / 180],
      de: ([x, y]) => [(x * 180) / (Math.PI * R * k), (y * 180) / (Math.PI * R)],
    };
  }

  const anillos = (g) => (g.type === "Polygon" ? [g.coordinates] : g.coordinates); // lista de polígonos

  function bbox(g) {
    let b = [Infinity, Infinity, -Infinity, -Infinity];
    anillos(g).forEach((pol) => pol[0].forEach(([x, y]) => {
      b = [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)];
    }));
    return b;
  }

  function dentroAnillo(p, r) {
    let d = false;
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const [xi, yi] = r[i], [xj, yj] = r[j];
      if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) d = !d;
    }
    return d;
  }
  const dentro = (p, g) => anillos(g).some((pol) => dentroAnillo(p, pol[0]) && !pol.slice(1).some((h) => dentroAnillo(p, h)));

  function areaAnillo(r, pr) {
    let a = 0;
    const q = r.map(pr.a);
    for (let i = 0, j = q.length - 1; i < q.length; j = i++) a += (q[j][0] + q[i][0]) * (q[j][1] - q[i][1]);
    return Math.abs(a / 2);
  }
  function area(g) {
    const b = bbox(g), pr = proyector((b[1] + b[3]) / 2);
    return anillos(g).reduce((s, pol) => s + areaAnillo(pol[0], pr) - pol.slice(1).reduce((h, r) => h + areaAnillo(r, pr), 0), 0);
  }

  /* Malla regular de unos n puntos dentro del polígono (para la altitud media). */
  function muestrear(g, n = 100) {
    const b = bbox(g), pr = proyector((b[1] + b[3]) / 2);
    const [x0, y0] = pr.a([b[0], b[1]]), [x1, y1] = pr.a([b[2], b[3]]);
    const a = area(g);
    let paso = Math.sqrt(a / n), pts = [];
    for (let k = 0; k < 8; k++) {
      pts = [];
      for (let x = x0 + paso / 2; x < x1; x += paso)
        for (let y = y0 + paso / 2; y < y1; y += paso) {
          const p = pr.de([x, y]);
          if (dentro(p, g)) pts.push(p);
        }
      if (pts.length >= n * 0.7) break;
      paso *= 0.8; // polígonos alargados o con huecos: malla más fina
    }
    if (pts.length > n) { const s = pts.length / n; pts = Array.from({ length: n }, (_, i) => pts[Math.floor(i * s)]); }
    if (!pts.length) pts = [centroide(g)];
    return pts;
  }

  function centroide(g) {
    const b = bbox(g), pr = proyector((b[1] + b[3]) / 2);
    let A = 0, cx = 0, cy = 0;
    anillos(g).forEach((pol) => {
      const q = pol[0].map(pr.a);
      for (let i = 0, j = q.length - 1; i < q.length; j = i++) {
        const f = q[j][0] * q[i][1] - q[i][0] * q[j][1];
        A += f; cx += (q[j][0] + q[i][0]) * f; cy += (q[j][1] + q[i][1]) * f;
      }
    });
    if (!A) return [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
    const c = pr.de([cx / (3 * A), cy / (3 * A)]);
    return dentro(c, g) ? c : puntoInterior(g, c);
  }
  function puntoInterior(g, c) { // si el centroide cae fuera (coto en forma de U), el punto de la malla más cercano
    const pts = muestrearBasico(g);
    return pts.sort((p, q) => dist2(p, c) - dist2(q, c))[0] || c;
  }
  function muestrearBasico(g) {
    const b = bbox(g), out = [];
    for (let i = 1; i < 30; i++) for (let j = 1; j < 30; j++) {
      const p = [b[0] + ((b[2] - b[0]) * i) / 30, b[1] + ((b[3] - b[1]) * j) / 30];
      if (dentro(p, g)) out.push(p);
    }
    return out;
  }
  const dist2 = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2;

  /* Distancia en km de un punto al borde del polígono (0 si está dentro). */
  function distanciaKm(p, g) {
    if (dentro(p, g)) return 0;
    const pr = proyector(p[1]), P = pr.a(p);
    let min = Infinity;
    anillos(g).forEach((pol) => pol.forEach((r) => {
      for (let i = 1; i < r.length; i++) {
        const A = pr.a(r[i - 1]), B = pr.a(r[i]);
        const dx = B[0] - A[0], dy = B[1] - A[1], L = dx * dx + dy * dy;
        const t = L ? Math.max(0, Math.min(1, ((P[0] - A[0]) * dx + (P[1] - A[1]) * dy) / L)) : 0;
        min = Math.min(min, Math.hypot(P[0] - A[0] - t * dx, P[1] - A[1] - t * dy));
      }
    }));
    return min / 1000;
  }
  function kmEntre(a, b) {
    const r = Math.PI / 180, dφ = (b[1] - a[1]) * r, dλ = (b[0] - a[0]) * r;
    const h = Math.sin(dφ / 2) ** 2 + Math.cos(a[1] * r) * Math.cos(b[1] * r) * Math.sin(dλ / 2) ** 2;
    return (2 * R * Math.asin(Math.sqrt(h))) / 1000;
  }

  /* ---------- capa de cotos ---------- */
  let CAPA = null;
  function cargarCapa(obj) {
    CAPA = { meta: obj.meta || {}, cotos: obj.cotos.map((c) => ({ ...c, k: norm(c.m), kn: norm(c.n) })) };
    return CAPA;
  }
  const capa = () => CAPA;

  /* Matrícula exacta (CS-10161, cs 10161, CS10161) o, si no, coincidencias por nombre. */
  function buscarCoto(txt) {
    if (!CAPA) throw new Error("La cartografía de cotos aún no se ha cargado.");
    const q = norm(txt);
    if (!q) return { coto: null, parecidos: [] };
    const exacto = CAPA.cotos.find((c) => c.k === q);
    if (exacto) return { coto: exacto, parecidos: [] };
    const par = CAPA.cotos.filter((c) => c.k.includes(q) || c.kn.includes(q)).slice(0, 12);
    return { coto: par.length === 1 ? par[0] : null, parecidos: par.length === 1 ? [] : par };
  }

  /* Cotos de un término municipal: por la lista de términos de la capa o porque su interior cae en él. */
  function cotosDeMunicipio(nombreMun, geom) {
    const kn = norm(nombreMun);
    return CAPA.cotos.filter((c) => c.tm.some((t) => norm(t) === kn) ||
      (geom && dentro(centroide(c.g), geom))).slice(0, 60);
  }

  const API = { norm, bbox, dentro, area, muestrear, centroide, distanciaKm, kmEntre, proyector,
    cargarCapa, capa, buscarCoto, cotosDeMunicipio, anillos };
  if (typeof module !== "undefined" && module.exports) module.exports = API;
  else root.Geo = API;
})(typeof self !== "undefined" ? self : this);
