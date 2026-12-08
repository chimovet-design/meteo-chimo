/* Motor común de informes PDF (FORMATO CHIMO): A4, Arial/Helvetica 10,5 pt, verdes 1A4731 / 106A1B / A9D08E.
   Se usa igual en METEO-Chimo y en Biodiversidad-Chimo. Las librerías (jsPDF y jsPDF-AutoTable) van en js/lib
   y solo se cargan al pulsar «Descargar PDF». */
(function (root) {
  "use strict";
  const VP = [26, 71, 49], VM = [16, 106, 27], VC = [169, 208, 142], VF = [238, 245, 232], TX = [33, 33, 33], GR = [105, 105, 105];
  const A4 = { w: 210, h: 297 }, M = { izq: 20, der: 20, sup: 24, inf: 20 };
  const CUERPO = 10.5, INTER = 1.38;

  /* ---------- carga perezosa de las librerías ---------- */
  let cargando = null;
  function script(src) {
    return new Promise((ok, mal) => { const s = document.createElement("script"); s.src = src; s.onload = ok; s.onerror = () => mal(new Error("No se ha podido cargar " + src)); document.head.appendChild(s); });
  }
  function libs() {
    if (root.jspdf && root.jspdf.jsPDF && root.jspdf.jsPDF.API.autoTable) return Promise.resolve(root.jspdf.jsPDF);
    if (!cargando) cargando = script("js/lib/jspdf.umd.min.js").then(() => script("js/lib/jspdf.plugin.autotable.min.js")).then(() => root.jspdf.jsPDF)
      .catch((e) => { cargando = null; throw e; });
    return cargando;
  }

  /* ---------- texto compatible con la fuente estándar del PDF (WinAnsi) ---------- */
  const EXTRA = new Set([..."€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ"]);
  const CAMBIO = { "≥": ">=", "≤": "<=", "−": "-", "→": "->", "←": "<-", "≈": "~", "Δ": "Δ", "‑": "-", " ": " ", " ": " ", " ": " " };
  function limpiar(s) {
    s = String(s == null ? "" : s);
    let o = "";
    for (const ch of s) {
      const c = ch.codePointAt(0);
      if (c < 256 || EXTRA.has(ch)) o += ch;
      else if (ch === "Δ") o += "Incr. ";
      else if (CAMBIO[ch]) o += CAMBIO[ch];
      else { const d = ch.normalize("NFD").replace(/[̀-ͯ]/g, ""); o += [...d].every((x) => x.codePointAt(0) < 256) ? d : "?"; }
    }
    return o;
  }
  const num = (v, d = 1) => (v == null || v === "" || Number.isNaN(+v) ? "–" : (+v).toLocaleString("es-ES", { minimumFractionDigits: d, maximumFractionDigits: d }));

  /* ---------- el documento ---------- */
  class Documento {
    constructor(jsPDF, o) {
      this.d = new jsPDF({ unit: "mm", format: "a4", compress: true });
      this.o = o; // { app, version, tipo, ambito, archivo }
      this.y = M.sup; this.nFig = 0; this.nTab = 0; this.nSec = 0; this.indice = [];
      this.d.setFont("helvetica", "normal");
      this.d.setProperties({ title: limpiar(`${o.tipo} · ${o.ambito}`), creator: limpiar(`${o.app} ${o.version}`), subject: limpiar(o.tipo) });
      this.anchoUtil = A4.w - M.izq - M.der;
    }
    get dd() { return this.d; }
    color(c) { this.d.setTextColor(...c); }
    fuente(t, est = "normal") { this.d.setFont("helvetica", est); this.d.setFontSize(t); }
    hueco(mm) { if (this.y + mm > A4.h - M.inf) this.pagina(); }
    pagina() { this.d.addPage(); this.y = M.sup; }

    /* portada */
    portada({ titulo, ambito, subtitulo, datos = [], nota = "", fuentes = [] }) {
      const d = this.d;
      d.setFillColor(...VP); d.rect(0, 0, A4.w, 86, "F");
      d.setFillColor(...VM); d.rect(0, 86, A4.w, 3, "F");
      this.color([255, 255, 255]); this.fuente(11, "bold"); d.text(limpiar(this.o.app.toUpperCase()), M.izq, 24);
      this.fuente(10, "normal"); d.setTextColor(...VC); d.text(limpiar(`Versión ${this.o.version}`), M.izq, 30);
      this.color([255, 255, 255]); this.fuente(25, "bold");
      const t = d.splitTextToSize(limpiar(titulo), this.anchoUtil); d.text(t, M.izq, 52);
      this.fuente(13, "normal"); d.setTextColor(...VC);
      d.text(d.splitTextToSize(limpiar(subtitulo || ""), this.anchoUtil), M.izq, 52 + t.length * 10);
      this.color(VP); this.fuente(19, "bold");
      const am = d.splitTextToSize(limpiar(ambito), this.anchoUtil); d.text(am, M.izq, 108);
      let y = 108 + am.length * 8 + 6;
      if (datos.length) {
        d.autoTable({ startY: y, theme: "plain", margin: { left: M.izq, right: M.der }, body: datos.map(([k, v]) => [limpiar(k), limpiar(v)]),
          styles: { font: "helvetica", fontSize: 10.5, cellPadding: { top: 1.6, bottom: 1.6, left: 0, right: 3 }, textColor: TX, valign: "top" },
          columnStyles: { 0: { cellWidth: 52, textColor: GR }, 1: { fontStyle: "bold" } },
          didDrawCell: (h) => { if (h.column.index === 1) { d.setDrawColor(...VC); d.setLineWidth(0.2); d.line(M.izq, h.cell.y + h.cell.height, A4.w - M.der, h.cell.y + h.cell.height); } } });
        y = d.lastAutoTable.finalY + 6;
      }
      if (nota) { this.color(GR); this.fuente(9, "normal"); const ln = d.splitTextToSize(limpiar(nota), this.anchoUtil); d.text(ln, M.izq, y + 4); y += 4 + ln.length * 4.2; }
      // origen de los datos al pie de la portada
      const f = (fuentes || []).map(limpiar); this.fuente(8.6, "normal");
      const alto = f.reduce((s2, x) => s2 + d.splitTextToSize(x, this.anchoUtil - 4).length * 4.1 + 1.2, 0);
      let yf = Math.max(A4.h - 22 - alto, y + 12);
      d.setDrawColor(...VM); d.setLineWidth(0.6); d.line(M.izq, yf - 7, M.izq + 40, yf - 7);
      this.color(VP); this.fuente(10, "bold"); d.text("Origen de los datos", M.izq, yf); yf += 5.5;
      this.color(GR); this.fuente(8.6, "normal");
      f.forEach((x) => { const l = d.splitTextToSize(x, this.anchoUtil - 4); d.text("•", M.izq, yf); d.text(l, M.izq + 4, yf); yf += l.length * 4.1 + 1.2; });
      d.text(limpiar(`Informe generado el ${new Date().toLocaleDateString("es-ES", { day: "numeric", month: "long", year: "numeric" })} con ${this.o.app} ${this.o.version}.`), M.izq, A4.h - 12);
      this.pagina(); // página 2: índice (se rellena al final)
      this.pagIndice = this.d.getNumberOfPages();
      this.pagina();
    }

    /* títulos */
    h1(t, o = {}) {
      if (o.nueva && this.y > M.sup + 2) this.pagina();
      if (this.y > M.sup + 2) this.hueco(70);
      if (this.y > M.sup + 2) this.y += 4;
      this.anexo = !!o.anexo;
      const txt = o.anexo ? t : `${++this.nSec}. ${t}`;
      this.indice.push({ t: txt, p: this.d.getNumberOfPages(), n: 1 });
      this.color(VP); this.fuente(14, "bold"); this.d.text(limpiar(txt), M.izq, this.y);
      this.d.setDrawColor(...VM); this.d.setLineWidth(0.5); this.d.line(M.izq, this.y + 2, A4.w - M.der, this.y + 2);
      this.y += 9; this.nSub = 0;
    }
    h2(t) {
      this.hueco(30); this.y += 1.5; this.nSub = (this.nSub || 0) + 1;
      const txt = this.anexo ? t : `${this.nSec}.${this.nSub}. ${t}`;
      if (!this.anexo) this.indice.push({ t: txt, p: this.d.getNumberOfPages(), n: 2 });
      this.color(VM); this.fuente(11.5, "bold"); this.d.text(limpiar(txt), M.izq, this.y); this.y += 6.5;
    }

    /* párrafo justificado, partido entre páginas si hace falta */
    p(t, o = {}) {
      const tam = o.tam || CUERPO, ancho = this.anchoUtil - (o.sangria || 0), x = M.izq + (o.sangria || 0);
      this.fuente(tam, o.estilo || "normal"); this.color(o.color || TX);
      const alto = tam * 0.3528 * INTER, lineas = this.d.splitTextToSize(limpiar(t), ancho);
      lineas.forEach((l, i) => {
        this.hueco(alto); this.fuente(tam, o.estilo || "normal"); this.color(o.color || TX);
        const ultima = i === lineas.length - 1, pal = l.trim().split(/\s+/);
        if (ultima || pal.length < 2 || o.izq) this.d.text(l.trim(), x, this.y);
        else {
          const anchos = pal.map((w) => this.d.getTextWidth(w)), hueco = (ancho - anchos.reduce((a, b) => a + b, 0)) / (pal.length - 1);
          let xx = x; pal.forEach((w, k) => { this.d.text(w, xx, this.y); xx += anchos[k] + hueco; });
        }
        this.y += alto;
      });
      this.y += o.despues == null ? 2.2 : o.despues;
    }
    vinetas(items, o = {}) {
      items.forEach((t) => {
        const y0 = this.y; this.hueco(6); this.fuente(o.tam || CUERPO); this.color(VM);
        this.d.text("•", M.izq + 1.5, this.y === y0 ? this.y : this.y);
        this.p(t, { sangria: 6, despues: 1, tam: o.tam, izq: true });
      });
      this.y += 1.5;
    }
    aviso(t) {
      const d = this.d; this.fuente(9.5); const l = d.splitTextToSize(limpiar(t), this.anchoUtil - 10), h = l.length * 4.6 + 6;
      this.hueco(h + 2);
      d.setFillColor(255, 248, 225); d.setDrawColor(230, 180, 60); d.setLineWidth(0.3); d.roundedRect(M.izq, this.y - 4, this.anchoUtil, h, 1.5, 1.5, "FD");
      this.color([110, 75, 0]); d.text(l, M.izq + 5, this.y + 0.8); this.y += h + 2;
    }

    /* cifras destacadas */
    kpis(lista) {
      const n = lista.length, gap = 3, w = (this.anchoUtil - gap * (n - 1)) / n, h = 21; this.hueco(h + 4);
      lista.forEach(([valor, etiqueta, nota], i) => {
        const x = M.izq + i * (w + gap);
        this.d.setFillColor(...VF); this.d.setDrawColor(...VC); this.d.setLineWidth(0.3); this.d.roundedRect(x, this.y, w, h, 1.5, 1.5, "FD");
        this.color(GR); this.fuente(7.8); this.d.text(this.d.splitTextToSize(limpiar(etiqueta), w - 4), x + 2.5, this.y + 4.8);
        this.color(VP); this.fuente(14, "bold"); this.d.text(limpiar(valor), x + 2.5, this.y + 13.2);
        if (nota) { this.color(GR); this.fuente(7); this.d.text(this.d.splitTextToSize(limpiar(nota), w - 4)[0], x + 2.5, this.y + 18); }
      });
      this.y += h + 5;
    }

    /* tabla con título numerado; repite cabecera al cambiar de página */
    tabla({ titulo, cab, filas, anchos, der = [], cursiva = [], tam = 8.6, nota, pie, apaisada }) {
      if (!filas || !filas.length) return;
      this.hueco(titulo ? 26 : 16);
      if (titulo) { this.nTab++; this.color(VP); this.fuente(9.5, "bold"); this.d.text(this.d.splitTextToSize(limpiar(`Tabla ${this.nTab}. ${titulo}`), this.anchoUtil), M.izq, this.y); this.y += 2.5 + (this.d.splitTextToSize(limpiar(`Tabla ${this.nTab}. ${titulo}`), this.anchoUtil).length - 1) * 4.2; }
      const cs = {}; (anchos || []).forEach((w, i) => { if (w) cs[i] = { cellWidth: w }; });
      der.forEach((i) => { cs[i] = { ...(cs[i] || {}), halign: "right" }; });
      this.d.autoTable({
        startY: this.y + 1, head: cab ? [cab.map(limpiar)] : undefined, body: filas.map((r) => r.map((c) => limpiar(c))), foot: pie ? [pie.map(limpiar)] : undefined,
        margin: { left: M.izq, right: M.der, top: M.sup, bottom: M.inf + 2 }, theme: "grid", showHead: "everyPage", showFoot: "lastPage", rowPageBreak: "avoid",
        styles: { font: "helvetica", fontSize: tam, cellPadding: 1.25, textColor: TX, lineColor: [205, 215, 200], lineWidth: 0.15, overflow: "linebreak", valign: "middle" },
        headStyles: { fillColor: VP, textColor: [255, 255, 255], fontStyle: "bold", halign: "left" },
        footStyles: { fillColor: VC, textColor: VP, fontStyle: "bold" },
        alternateRowStyles: { fillColor: VF }, columnStyles: cs,
        didParseCell: (h) => { if (h.section === "body" && cursiva.includes(h.column.index)) h.cell.styles.fontStyle = "italic"; if (h.section === "head" && der.includes(h.column.index)) h.cell.styles.halign = "right"; },
      });
      this.y = this.d.lastAutoTable.finalY + 2.5;
      if (nota) this.p(nota, { tam: 8, color: GR, despues: 2, izq: true }); else this.y += 2;
    }

    /* figura a partir de una imagen PNG (data URL o base64) */
    figura(png, anchoCm, titulo) {
      if (!png) return;
      const src = png.startsWith("data:") ? png : "data:image/png;base64," + png;
      const pr = this.d.getImageProperties(src);
      let w = Math.min((anchoCm || 16) * 10, this.anchoUtil), h = w * pr.height / pr.width;
      const maxH = A4.h - M.sup - M.inf - 14; if (h > maxH) { h = maxH; w = h * pr.width / pr.height; }
      this.hueco(h + 12);
      const x = M.izq + (this.anchoUtil - w) / 2;
      this.d.addImage(src, "PNG", x, this.y, w, h, undefined, "FAST");
      this.y += h + 4.5; this.nFig++;
      this.color(GR); this.fuente(9, "italic");
      const l = this.d.splitTextToSize(limpiar(`Figura ${this.nFig}. ${titulo}`), this.anchoUtil);
      this.d.text(l, A4.w / 2, this.y, { align: "center" }); this.y += l.length * 4.2 + 4;
    }

    /* índice, cabeceras y pies; descarga */
    cerrar() {
      const d = this.d, total = d.getNumberOfPages(), hoy = new Date().toLocaleDateString("es-ES");
      d.setPage(this.pagIndice); let y = M.sup + 4;
      this.color(VP); this.fuente(16, "bold"); d.text("Índice", M.izq, y); y += 10;
      this.indice.forEach((e) => {
        if (y > A4.h - M.inf - 6) return;
        this.fuente(e.n === 1 ? 10.5 : 9.5, e.n === 1 ? "bold" : "normal"); this.color(e.n === 1 ? VP : TX);
        const x = M.izq + (e.n === 1 ? 0 : 6), t = d.splitTextToSize(limpiar(e.t), this.anchoUtil - 20 - (x - M.izq))[0];
        d.text(t, x, y); d.text(String(e.p), A4.w - M.der, y, { align: "right" });
        d.setDrawColor(...VC); d.setLineDashPattern([0.4, 1.2], 0); d.setLineWidth(0.2);
        d.line(x + d.getTextWidth(t) + 2, y - 0.6, A4.w - M.der - d.getTextWidth(String(e.p)) - 2, y - 0.6); d.setLineDashPattern([], 0);
        y += e.n === 1 ? 7 : 5.6;
      });
      for (let i = 2; i <= total; i++) {
        d.setPage(i);
        d.setDrawColor(...VC); d.setLineWidth(0.3); d.line(M.izq, 14, A4.w - M.der, 14);
        this.fuente(8, "bold"); this.color(VM); d.text(limpiar(this.o.app), M.izq, 11.5);
        this.fuente(8, "normal"); this.color(GR); d.text(d.splitTextToSize(limpiar(`${this.o.tipo} · ${this.o.ambito}`), 130)[0], A4.w - M.der, 11.5, { align: "right" });
        d.line(M.izq, A4.h - 13, A4.w - M.der, A4.h - 13);
        d.text(limpiar(`Generado el ${hoy} con ${this.o.app} ${this.o.version}`), M.izq, A4.h - 8.5);
        d.text(`Página ${i} de ${total}`, A4.w - M.der, A4.h - 8.5, { align: "right" });
      }
      return d;
    }
    guardar(nombre) { this.cerrar().save(nombre); }
  }

  async function nuevo(o) { const jsPDF = await libs(); return new Documento(jsPDF, o); }
  root.PDF = { nuevo, libs, limpiar, num };
})(typeof window !== "undefined" ? window : globalThis);
