// Pruebas de cálculo con normales tipo (meseta de Requena-Utiel, ~700 m) y de geometría con la capa real.
const assert = require("assert");
global.self = global;
const Calc = require("../js/calc.js");
const Geo = require("../js/geo.js");
const n = {
  T:  [6.4, 7.6, 10.1, 12.5, 16.5, 21.0, 24.3, 24.1, 20.2, 15.6, 10.2, 7.0],
  TM: [12.4,14.0,17.0,19.5,23.6,28.9,32.5,32.0,27.4,21.7,15.9,12.8],
  Tm: [0.5, 1.2, 3.3, 5.6, 9.4, 13.2, 16.1, 16.2, 13.0, 9.5, 4.6, 1.3],
  P:  [32, 30, 33, 40, 42, 28, 9, 15, 45, 52, 41, 38],
  Tabs:[-6.1,-5.2,-3.4,-0.6,3.2,7.8,11.4,11.1,7.0,2.3,-2.4,-5.0],
};
const r = Calc.analizar(n, { lat: 39.48 });
const rm = r.indices.rivas_martinez;
console.log(JSON.stringify({ anual: r.anual, rm, th: r.indices.thornthwaite, sequia: r.sequia, hel: r.heladas, est: r.estacionalidad }, null, 1));
assert.equal(rm.termotipo, "Mesomediterráneo");
assert.equal(rm.ombrotipo, "seco");
assert.ok(rm.Ios2 < 2);
assert.ok(r.anual.ETP > 700 && r.anual.ETP < 900, "ETP Thornthwaite plausible");
// balance cerrado: P = ETR + excedente + variación de reserva (≈0 en un ciclo estable)
assert.ok(Math.abs(r.anual.P - r.anual.ETR - r.anual.excedente) <= 2);
// corrección altitudinal
const c = Calc.corregirAltitud(n, 500, 800);
assert.ok(Math.abs(c.T[0] - (6.4 - 1.95)) < 1e-9);
// costero cálido -> termo
const cost = { ...n, T: n.T.map(t => t + 4), TM: n.TM.map(t => t + 3), Tm: n.Tm.map(t => t + 5) };
assert.equal(Calc.analizar(cost, { lat: 39 }).indices.rivas_martinez.termotipo, "Termomediterráneo");
// periodos circulares
assert.deepStrictEqual(Calc.periodos([1,0,0,0,0,0,0,0,0,0,1,1].map(Boolean)), [{ desde: "Noviembre", hasta: "Enero", meses: 3 }]);
// geometría con la capa real
Geo.cargarCapa(require("../data/cotos_cv.json"));
const { coto } = Geo.buscarCoto("cs 10161");
assert.ok(coto && coto.n === "CHILLA-PAJAROS");
const aHa = Geo.area(coto.g) / 1e4;
console.log("CHILLA-PAJAROS area calc", aHa.toFixed(1), "capa", coto.sup);
assert.ok(Math.abs(aHa - coto.sup) / coto.sup < 0.03);
const pts = Geo.muestrear(coto.g, 100);
console.log("puntos muestreo", pts.length, "centroide", Geo.centroide(coto.g));
assert.ok(pts.length >= 60 && pts.length <= 100);
assert.ok(pts.every(p => Geo.dentro(p, coto.g)));
console.log("OK");
