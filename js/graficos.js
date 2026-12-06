/* METEO CV · gráficos en SVG (climodiagrama de Walter-Lieth, balance hídrico y mapa).
   SVG autocontenido con Arial y fondo blanco, para verlo en pantalla y convertirlo a PNG para el Word. */
(function (root) {
  "use strict";
  // g1/g2/g3: colores de la marca METEO-Chimo (azul petróleo); T y P: convención del climodiagrama
  const C = { T: "#C0392B", P: "#1F5FA8", g1: "#103b55", g2: "#1e7180", g3: "#9fd3d6", gris: "#6b6b6b", eje: "#333" };
  const INI = ["E", "F", "M", "A", "M", "J", "J", "A", "S", "O", "N", "D"];
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const f1 = (x) => (x == null ? "–" : (Math.round(x * 10) / 10).toLocaleString("es-ES", { minimumFractionDigits: 1, maximumFractionDigits: 1 }));
  const f0 = (x) => (x == null ? "–" : Math.round(x).toLocaleString("es-ES"));
  const svg = (w, h, cuerpo) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" font-family="Arial, Helvetica, sans-serif"><rect width="${w}" height="${h}" fill="#fff"/>${cuerpo}</svg>`;
  const txt = (x, y, s, o = {}) => `<text x="${x}" y="${y}" font-size="${o.fs || 13}" fill="${o.c || C.eje}" text-anchor="${o.a || "start"}"${o.b ? ' font-weight="bold"' : ""}>${esc(s)}</text>`;

  /* ---------- Walter-Lieth ---------- */
  function climodiagrama(d) {
    const W = 820, H = 560, x0 = 92, x1 = 712, yTop = 92, yBot = 452;
    const T = d.mensual.map((m) => m.T), P = d.mensual.map((m) => m.P);
    // P en °C equivalentes: 2 mm = 1 °C hasta 100 mm; por encima, 20 mm = 1 °C (escala reducida a 1/10)
    const pc = (p) => (p <= 100 ? p / 2 : 50 + (p - 100) / 20);
    const Pc = P.map(pc);
    const tMin = Math.min(0, Math.floor(Math.min(...T) / 10) * 10);
    const tMax = Math.max(30, Math.ceil(Math.max(...T, ...Pc) / 10) * 10);
    const y = (t) => yBot - ((t - tMin) / (tMax - tMin)) * (yBot - yTop);
    const xm = (i) => x0 + ((i + 0.5) * (x1 - x0)) / 12;
    let o = "";
    o += `<defs><pattern id="sec" width="6" height="6" patternUnits="userSpaceOnUse"><circle cx="3" cy="3" r="1.1" fill="${C.T}"/></pattern>` +
      `<pattern id="hum" width="5" height="6" patternUnits="userSpaceOnUse"><line x1="2.5" y1="0" x2="2.5" y2="6" stroke="${C.P}" stroke-width="1.1"/></pattern>` +
      `<pattern id="hp" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="5" stroke="#000" stroke-width="1.6"/></pattern></defs>`;
    // rejilla y ejes
    for (let t = tMin; t <= tMax; t += 10) {
      o += `<line x1="${x0}" x2="${x1}" y1="${y(t)}" y2="${y(t)}" stroke="#e4e4e4"/>`;
      o += txt(x0 - 8, y(t) + 4, t, { a: "end", fs: 12 });
      if (t >= 0) {
        const mm = t <= 50 ? t * 2 : 100 + (t - 50) * 20;
        o += txt(x1 + 8, y(t) + 4, mm, { fs: 12 });
      }
    }
    if (tMin < 0) o += `<line x1="${x0}" x2="${x1}" y1="${y(0)}" y2="${y(0)}" stroke="${C.eje}" stroke-width="1"/>`;
    o += `<line x1="${x0}" x2="${x0}" y1="${yTop}" y2="${yBot}" stroke="${C.T}" stroke-width="1.4"/>`;
    o += `<line x1="${x1}" x2="${x1}" y1="${yTop}" y2="${yBot}" stroke="${C.P}" stroke-width="1.4"/>`;
    o += txt(x0 - 8, yTop - 14, "°C", { a: "end", c: C.T, b: 1 }) + txt(x1 + 8, yTop - 14, "mm", { c: C.P, b: 1 });
    // áreas: seca (P < 2T), húmeda (P > 2T) y superhúmeda (P > 100 mm)
    const paso = 16;
    for (let i = 0; i < 11; i++) {
      for (let k = 0; k < paso; k++) {
        const a = k / paso, b = (k + 1) / paso;
        const xa = xm(i) + a * (xm(i + 1) - xm(i)), xb = xm(i) + b * (xm(i + 1) - xm(i));
        const ta = T[i] + a * (T[i + 1] - T[i]), tb = T[i] + b * (T[i + 1] - T[i]);
        const pa = Pc[i] + a * (Pc[i + 1] - Pc[i]), pb = Pc[i] + b * (Pc[i + 1] - Pc[i]);
        const seco = (pa + pb) / 2 < (ta + tb) / 2;
        o += `<polygon points="${xa},${y(ta)} ${xb},${y(tb)} ${xb},${y(pb)} ${xa},${y(pa)}" fill="url(#${seco ? "sec" : "hum"})" stroke="none"/>`;
        if (pa > 50 || pb > 50) {
          const ca = Math.max(pa, 50), cb = Math.max(pb, 50);
          o += `<polygon points="${xa},${y(50)} ${xb},${y(50)} ${xb},${y(cb)} ${xa},${y(ca)}" fill="${C.P}" stroke="none"/>`;
        }
      }
    }
    o += `<polyline points="${T.map((t, i) => `${xm(i)},${y(t)}`).join(" ")}" fill="none" stroke="${C.T}" stroke-width="2.6"/>`;
    o += `<polyline points="${Pc.map((p, i) => `${xm(i)},${y(p)}`).join(" ")}" fill="none" stroke="${C.P}" stroke-width="2.6"/>`;
    // meses y heladas
    const hs = d.heladas_seguras || [], hp = d.heladas_probables || [];
    const cw = (x1 - x0) / 12;
    INI.forEach((m, i) => {
      o += txt(xm(i), yBot + 20, m, { a: "middle", fs: 13 });
      const fill = hs[i] ? "#000" : hp[i] ? "url(#hp)" : "none";
      o += `<rect x="${x0 + i * cw + 1}" y="${yBot + 30}" width="${cw - 2}" height="12" fill="${fill}" stroke="#999" stroke-width=".6"/>`;
    });
    // cabecera
    o += txt(24, 32, d.titulo, { fs: 18, b: 1, c: C.g1 });
    o += txt(24, 56, d.subtitulo, { fs: 13, c: C.gris });
    o += txt(W - 24, 32, `${f1(d.anual.T)} °C   ${f0(d.anual.P)} mm`, { a: "end", fs: 18, b: 1, c: C.eje });
    o += txt(W - 24, 56, d.periodo || "", { a: "end", fs: 13, c: C.gris });
    // valores al margen (convención de Walter-Lieth)
    o += txt(18, y(tMax) + 4, f1(d.anual.TM_mes_calido), { fs: 12, c: C.gris });
    o += txt(18, yBot - 2, f1(d.anual.Tm_mes_frio), { fs: 12, c: C.gris });
    // leyenda
    const ly = H - 36;
    const ley = [["url(#sec)", "Periodo seco"], ["url(#hum)", "Periodo húmedo"], [C.P, "P > 100 mm (escala 1/10)"], ["#000", "Helada segura"], ["url(#hp)", "Helada probable"]];
    let lx = 24;
    ley.forEach(([f, t]) => {
      o += `<rect x="${lx}" y="${ly - 11}" width="16" height="12" fill="${f}" stroke="#999" stroke-width=".6"/>` + txt(lx + 22, ly, t, { fs: 12 });
      lx += 30 + t.length * 6.6;
    });
    o += txt(24, H - 12, `Margen izquierdo: media de máximas del mes más cálido y de mínimas del mes más frío (°C). Escala: 10 °C = 20 mm.`, { fs: 11, c: C.gris });
    return svg(W, H, o);
  }

  /* ---------- balance hídrico ---------- */
  function balance(d) {
    const W = 820, H = 470, x0 = 70, x1 = 790, yTop = 96, yBot = 392;
    const M = d.mensual;
    const vmax = Math.ceil(Math.max(...M.map((m) => Math.max(m.P, m.ETP))) / 20) * 20 || 20;
    const y = (v) => yBot - (v / vmax) * (yBot - yTop);
    const cw = (x1 - x0) / 12, xm = (i) => x0 + (i + 0.5) * cw;
    let o = "";
    for (let v = 0; v <= vmax; v += vmax > 120 ? 40 : 20) {
      o += `<line x1="${x0}" x2="${x1}" y1="${y(v)}" y2="${y(v)}" stroke="#e4e4e4"/>` + txt(x0 - 8, y(v) + 4, v, { a: "end", fs: 12 });
    }
    o += txt(x0 - 8, yTop - 14, "mm", { a: "end", b: 1 });
    // déficit: entre ETR y ETP
    o += `<polygon points="${M.map((m, i) => `${xm(i)},${y(m.ETP)}`).join(" ")} ${M.map((m, i) => `${xm(i)},${y(m.ETR)}`).reverse().join(" ")}" fill="#f3c9c4" stroke="none"/>`;
    M.forEach((m, i) => {
      o += `<rect x="${xm(i) - cw * 0.28}" y="${y(m.P)}" width="${cw * 0.56}" height="${yBot - y(m.P)}" fill="${C.P}" opacity=".75"/>`;
      if (m.excedente > 0.5) o += `<rect x="${xm(i) - cw * 0.28}" y="${y(m.P)}" width="${cw * 0.56}" height="${Math.max(2, yBot - y(m.excedente))}" fill="#0b3a75"/>`;
      o += txt(xm(i), yBot + 20, INI[i], { a: "middle" });
    });
    o += `<polyline points="${M.map((m, i) => `${xm(i)},${y(m.ETP)}`).join(" ")}" fill="none" stroke="#d35400" stroke-width="2.6"/>`;
    o += `<polyline points="${M.map((m, i) => `${xm(i)},${y(m.ETR)}`).join(" ")}" fill="none" stroke="${C.g2}" stroke-width="2.6" stroke-dasharray="7 4"/>`;
    o += `<line x1="${x0}" x2="${x1}" y1="${yBot}" y2="${yBot}" stroke="${C.eje}"/>`;
    o += txt(24, 32, d.titulo, { fs: 18, b: 1, c: C.g1 });
    o += txt(24, 54, `Thornthwaite · reserva útil ${d.capacidad} mm · ETP ${f0(d.anual.ETP)} mm · déficit ${f0(d.anual.deficit)} mm · excedente ${f0(d.anual.excedente)} mm`, { fs: 13, c: C.gris });
    let lx = 24; const ly = H - 22;
    [["rect", C.P, "Precipitación"], ["rect", "#0b3a75", "Excedente"], ["line", "#d35400", "ETP"], ["dash", C.g2, "ETR"], ["rect", "#f3c9c4", "Déficit"]].forEach(([k, c, t]) => {
      o += k === "rect" ? `<rect x="${lx}" y="${ly - 11}" width="16" height="12" fill="${c}"/>`
        : `<line x1="${lx}" x2="${lx + 18}" y1="${ly - 5}" y2="${ly - 5}" stroke="${c}" stroke-width="2.6"${k === "dash" ? ' stroke-dasharray="6 3"' : ""}/>`;
      o += txt(lx + 24, ly, t, { fs: 12 }); lx += 40 + t.length * 7;
    });
    return svg(W, H, o);
  }

  /* ---------- mapa de situación del ámbito y las estaciones ---------- */
  function mapa(d) {
    const W = 820, H = 600, m = 40;
    const Geo = root.Geo;
    const pts = [...d.puntos.map((p) => [p.lon, p.lat])];
    const b = Geo.bbox(d.geom);
    pts.push([b[0], b[1]], [b[2], b[3]]);
    let xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    const lat0 = (Math.min(...ys) + Math.max(...ys)) / 2, pr = Geo.proyector(lat0);
    const P = pts.map(pr.a); xs = P.map((p) => p[0]); ys = P.map((p) => p[1]);
    const [ax, bx, ay, by] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const s = Math.min((W - 2 * m) / (bx - ax || 1), (H - 2 * m - 60) / (by - ay || 1)) * 0.9;
    const cx = (ax + bx) / 2, cy = (ay + by) / 2;
    const tx = ([lon, lat]) => { const q = pr.a([lon, lat]); return [W / 2 + (q[0] - cx) * s, H / 2 + 20 - (q[1] - cy) * s]; };
    let o = "";
    Geo.anillos(d.geom).forEach((pol) => {
      const dpath = pol.map((r) => "M" + r.map((c) => tx(c).map((v) => v.toFixed(1)).join(",")).join("L") + "Z").join("");
      o += `<path d="${dpath}" fill="${C.g3}" fill-opacity=".55" stroke="${C.g1}" stroke-width="1.6" fill-rule="evenodd"/>`;
    });
    d.puntos.forEach((p) => {
      const [x, y] = tx([p.lon, p.lat]);
      if (p.tipo === "era5") o += `<rect x="${x - 6}" y="${y - 6}" width="12" height="12" fill="#fff" stroke="#7d3c98" stroke-width="2.4"/>`;
      else o += `<circle cx="${x}" cy="${y}" r="${p.usada ? 7 : 5}" fill="${p.usada ? C.T : p.normales ? C.P : "#fff"}" stroke="${p.usada ? "#000" : C.P}" stroke-width="1.6"/>`;
      o += `<text x="${x + 10}" y="${y + 4}" font-size="12" fill="${C.eje}" stroke="#fff" stroke-width="3" paint-order="stroke">${esc(p.etiqueta)}</text>`;
    });
    // escala gráfica
    const km = [1, 2, 5, 10, 20, 50].find((k) => k * 1000 * s > 90) || 50;
    o += `<rect x="${m}" y="${H - 52}" width="${km * 1000 * s}" height="6" fill="#000"/>` + txt(m, H - 58, `${km} km`, { fs: 12 });
    // norte
    o += `<path d="M ${W - 50} ${H - 70} l 10 26 l -10 -7 l -10 7 Z" fill="#000"/>` + txt(W - 50, H - 76, "N", { a: "middle", b: 1 });
    o += txt(24, 32, d.titulo, { fs: 18, b: 1, c: C.g1 });
    o += txt(24, 54, "Estaciones AEMET próximas (rojo: utilizada; azul: con normales 1991-2020; blanco: sin normales) y celda ERA5-Land (cuadrado)", { fs: 12, c: C.gris });
    return svg(W, H, o);
  }

  /* ---------- serie año a año: barras de precipitación y línea de temperatura ---------- */
  function serieAnual(d) {
    const W = 820, H = 460, x0 = 70, x1 = 750, yTop = 90, yBot = 380;
    const S = d.serie, n = S.length;
    const Pn = d.normal && d.normal.P_normal, Tn = d.normal && d.normal.T_normal;
    const pMax = Math.ceil(Math.max(...S.map((a) => a.P), Pn || 0) * 1.1 / 100) * 100;
    const ts = S.map((a) => a.T).concat(Tn != null ? [Tn] : []);
    const tMin = Math.floor(Math.min(...ts) - 1), tMax = Math.ceil(Math.max(...ts) + 1);
    const yP = (v) => yBot - (v / pMax) * (yBot - yTop);
    const yT = (v) => yBot - ((v - tMin) / (tMax - tMin)) * (yBot - yTop);
    const cw = (x1 - x0) / n, xm = (i) => x0 + (i + 0.5) * cw;
    let o = "";
    for (let v = 0; v <= pMax; v += pMax > 600 ? 200 : 100)
      o += `<line x1="${x0}" x2="${x1}" y1="${yP(v)}" y2="${yP(v)}" stroke="#e4e4e4"/>` + txt(x0 - 8, yP(v) + 4, v, { a: "end", fs: 12, c: C.P });
    for (let t = tMin; t <= tMax; t += tMax - tMin > 8 ? 2 : 1) o += txt(x1 + 8, yT(t) + 4, t, { fs: 12, c: C.T });
    o += txt(x0 - 8, yTop - 14, "mm", { a: "end", b: 1, c: C.P }) + txt(x1 + 8, yTop - 14, "°C", { b: 1, c: C.T });
    S.forEach((a, i) => {
      const seco = Pn && a.P < 0.8 * Pn;
      o += `<rect x="${xm(i) - cw * 0.32}" y="${yP(a.P)}" width="${cw * 0.64}" height="${yBot - yP(a.P)}" fill="${seco ? "#d98c3f" : C.P}" opacity=".8"/>`;
      if (n <= 15 || i % 2 === 0) o += txt(xm(i), yBot + 18, n > 12 ? String(a.ano).slice(2) : a.ano, { a: "middle", fs: 12 });
    });
    if (Pn) o += `<line x1="${x0}" x2="${x1}" y1="${yP(Pn)}" y2="${yP(Pn)}" stroke="${C.P}" stroke-dasharray="6 4" stroke-width="1.6"/>` + txt(x0 + 4, yP(Pn) - 5, `P normal ${f0(Pn)} mm`, { fs: 11, c: C.P });
    if (Tn != null) o += `<line x1="${x0}" x2="${x1}" y1="${yT(Tn)}" y2="${yT(Tn)}" stroke="${C.T}" stroke-dasharray="6 4" stroke-width="1.6"/>` + txt(x1 - 4, yT(Tn) - 5, `T normal ${f1(Tn)} °C`, { fs: 11, c: C.T, a: "end" });
    o += `<polyline points="${S.map((a, i) => `${xm(i)},${yT(a.T)}`).join(" ")}" fill="none" stroke="${C.T}" stroke-width="2.6"/>`;
    S.forEach((a, i) => { o += `<circle cx="${xm(i)}" cy="${yT(a.T)}" r="3.5" fill="${C.T}"/>`; });
    o += `<line x1="${x0}" x2="${x1}" y1="${yBot}" y2="${yBot}" stroke="${C.eje}"/>`;
    o += txt(24, 32, d.titulo, { fs: 18, b: 1, c: C.g1 });
    o += txt(24, 54, `Precipitación anual (barras; en naranja, años con menos del 80 % de la normal) y temperatura media anual (línea)`, { fs: 12, c: C.gris });
    o += txt(24, H - 18, "Fuente: reanálisis ERA5 en el ámbito. Líneas discontinuas: normal 1991-2020 en el mismo punto.", { fs: 11, c: C.gris });
    return svg(W, H, o);
  }

  /* ---------- rosa de vientos (frecuencia de la dirección dominante diaria) ---------- */
  function rosa(d) {
    const W = 560, H = 560, cx = 280, cy = 300, R = 190;
    const fmax = Math.max(...d.rosa.map((x) => x.frecuencia_pct), 1);
    const esc5 = Math.ceil(fmax / 8) * 8; // anillos cada 2, 4, 6… % exactos
    let o = "";
    for (let k = 1; k <= 4; k++) {
      const r = (R * k) / 4;
      o += `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#dcdcdc"/>` + `<text x="${cx + 4}" y="${cy - r - 3}" font-size="10" fill="${C.gris}" stroke="#fff" stroke-width="3" paint-order="stroke">${f0((esc5 * k) / 4)} %</text>`;
    }
    d.rosa.forEach((x, i) => {
      const a0 = ((i * 45 - 20) * Math.PI) / 180, a1 = ((i * 45 + 20) * Math.PI) / 180, r = (R * x.frecuencia_pct) / esc5;
      const p = (a, rr) => `${cx + rr * Math.sin(a)},${cy - rr * Math.cos(a)}`;
      o += `<path d="M ${cx} ${cy} L ${p(a0, r)} A ${r} ${r} 0 0 1 ${p(a1, r)} Z" fill="${C.g2}" fill-opacity=".8" stroke="#fff"/>`;
      const al = (i * 45 * Math.PI) / 180;
      o += txt(cx + (R + 24) * Math.sin(al), cy - (R + 24) * Math.cos(al) + 5, x.rumbo, { a: "middle", b: 1, fs: 14 });
    });
    o += txt(24, 32, d.titulo, { fs: 17, b: 1, c: C.g1 });
    o += txt(24, 52, d.subtitulo, { fs: 12, c: C.gris });
    return svg(W, H, o);
  }

  /* SVG -> PNG (data URL) a 2×, para insertarlo en el Word. Solo en navegador. */
  function aPng(svgTxt, escala = 2) {
    return new Promise((ok, mal) => {
      const img = new Image();
      const w = +/width="(\d+)"/.exec(svgTxt)[1], h = +/height="(\d+)"/.exec(svgTxt)[1];
      img.onload = () => {
        const c = document.createElement("canvas");
        c.width = w * escala; c.height = h * escala;
        const g = c.getContext("2d");
        g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
        g.drawImage(img, 0, 0, c.width, c.height);
        ok(c.toDataURL("image/png"));
      };
      img.onerror = () => mal(new Error("No se ha podido convertir el gráfico a PNG."));
      img.src = "data:image/svg+xml;base64," + btoa(unescape(encodeURIComponent(svgTxt)));
    });
  }

  const API = { climodiagrama, balance, mapa, serieAnual, rosa, aPng };
  if (typeof module !== "undefined" && module.exports) module.exports = API;
  else root.Graficos = API;
})(typeof self !== "undefined" ? self : this);
