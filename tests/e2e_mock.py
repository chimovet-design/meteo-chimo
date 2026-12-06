"""Prueba de extremo a extremo en Chrome sin red: se simulan AEMET, Open-Meteo y Nominatim.
Uso: python tests/e2e_mock.py  (sirve la carpeta en el puerto 8765 y deja capturas en tests/out/)"""
import json, math, random, re, sys, threading, http.server, functools, os
from datetime import date, timedelta
from urllib.parse import urlparse, parse_qs
from playwright.sync_api import sync_playwright

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(RAIZ, "tests", "out"); os.makedirs(OUT, exist_ok=True)
MODO_AEMET = sys.argv[1] if len(sys.argv) > 1 else "ok"   # ok | cors | sinclave

T = [6.4,7.6,10.1,12.5,16.5,21.0,24.3,24.1,20.2,15.6,10.2,7.0]
A = [6.0,6.4,6.9,7.0,7.1,7.9,8.2,7.9,7.2,6.1,5.6,5.8]
P = [38,32,36,45,48,30,10,18,55,62,45,42]

def era5(qs):
    random.seed(1); z = float(qs["elevation"][0]); dT = -0.0065 * (z - 900)
    d0 = date.fromisoformat(qs["start_date"][0]); d1 = date.fromisoformat(qs["end_date"][0])
    t, me, mx, mn, pr = [], [], [], [], []
    d = d0
    while d <= d1:
        m = d.month - 1; ruido = random.gauss(0, 3)
        tm = T[m] + dT + ruido
        t.append(d.isoformat()); me.append(round(tm, 1)); mx.append(round(tm + A[m], 1)); mn.append(round(tm - A[m], 1))
        pr.append(round(random.expovariate(1) * P[m] / 9, 1) if random.random() < 0.3 else 0.0)
        d += timedelta(days=1)
    return {"latitude": float(qs["latitude"][0]), "longitude": float(qs["longitude"][0]), "elevation": z,
            "daily": {"time": t, "temperature_2m_mean": me, "temperature_2m_max": mx, "temperature_2m_min": mn, "precipitation_sum": pr}}

def elev(qs):
    lats = qs["latitude"][0].split(",")
    return {"elevation": [round(700 + 300 * math.sin(i), 1) for i in range(len(lats))]}

INV = [  # estaciones ficticias cerca de CHILLA-PAJAROS (40.06 N, 0.53 W)
    {"indicativo": "8489X", "nombre": "VILLAHERMOSA DEL RÍO", "provincia": "CASTELLÓN", "latitud": "400314N", "longitud": "003000W", "altitud": "870"},
    {"indicativo": "8492X", "nombre": "MONTANEJOS", "provincia": "CASTELLÓN", "latitud": "400400N", "longitud": "003500W", "altitud": "460"},
    {"indicativo": "8500A", "nombre": "CASTELLÓN ALMASSORA", "provincia": "CASTELLÓN", "latitud": "395700N", "longitud": "000400W", "altitud": "43"},
]
NORM = [dict({"indicativo": "8489X", "mes": str(i + 1), "tm_mes_md": f"{T[i]-0.5:.1f}", "tm_max_md": f"{T[i]-0.5+A[i]+1:.1f}",
              "tm_min_md": f"{T[i]-0.5-A[i]:.1f}", "p_mes_md": f"{P[i]*1.1:.1f}", "ta_min_md": f"{T[i]-0.5-A[i]-7:.1f}"}) for i in range(12)]
NORM.append({"indicativo": "8489X", "mes": "13", "tm_mes_md": "14.0"})

def rutas(route):
    u = route.request.url; p = urlparse(u); qs = parse_qs(p.query)
    cab = {"Access-Control-Allow-Origin": "*"}
    def js(obj, status=200, ctype="application/json"):
        route.fulfill(status=status, body=json.dumps(obj, ensure_ascii=False).encode("iso-8859-15" if "iso" in ctype.lower() else "utf-8"),
                      headers={**cab, "Content-Type": ctype})
    if "archive-api.open-meteo.com" in u: return js(era5(qs))
    if "api.open-meteo.com/v1/elevation" in u: return js(elev(qs))
    if "nominatim" in u:
        return js([{"category": "boundary", "type": "administrative", "name": "Villahermosa del Río", "osm_type": "relation", "osm_id": 1,
                    "address": {"village": "Villahermosa del Río", "province": "Castelló / Castellón"},
                    "geojson": {"type": "Polygon", "coordinates": [[[-0.48, 40.05], [-0.36, 40.05], [-0.36, 40.15], [-0.48, 40.15], [-0.48, 40.05]]]}}])
    if "opendata.aemet.es" in u:
        if MODO_AEMET == "cors": return route.abort()
        if "/sh/" in u:
            return js(INV if "inv" in u else (NORM if "norm8489X" in u else []), ctype="application/json;charset=ISO-8859-15")
        if "inventarioestaciones" in u: return js({"estado": 200, "datos": "https://opendata.aemet.es/opendata/sh/inv"})
        m = re.search(r"normales/estacion/([^?]+)", u)
        if m:
            if m.group(1) == "8489X": return js({"estado": 200, "datos": "https://opendata.aemet.es/opendata/sh/norm8489X"})
            return js({"estado": 404, "descripcion": "No hay datos que satisfagan esos criterios"})
    return route.continue_()

class Silencio(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass

srv = http.server.ThreadingHTTPServer(("127.0.0.1", 8765), functools.partial(Silencio, directory=RAIZ))
threading.Thread(target=srv.serve_forever, daemon=True).start()
errores = []
with sync_playwright() as pw:
    b = pw.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    ctx = b.new_context(viewport={"width": 1280, "height": 900}, accept_downloads=True)
    ctx.route(re.compile(r"https://(opendata\.aemet\.es|.*open-meteo\.com|nominatim\.openstreetmap\.org)/.*"), rutas)
    pg = ctx.new_page()
    pg.on("pageerror", lambda e: errores.append(str(e)))
    pg.on("console", lambda m: m.type == "error" and errores.append(m.text))
    pg.goto("http://127.0.0.1:8765/index.html")
    pg.wait_for_function("window.Geo && Geo.capa()")
    pg.screenshot(path=f"{OUT}/0_inicio.png")
    if MODO_AEMET != "sinclave":
        pg.click("#bAjustes")
        pg.fill("#nuevaClave", "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ4aW1vQGVqZW1wbG8uZXMiLCJqdGkiOiJ4IiwiaWF0IjoxNzMwMDAwMDAwfQ.firma")
        pg.click("#bGuardarClave"); pg.click("#bComprobar"); pg.wait_for_timeout(600)
        pg.screenshot(path=f"{OUT}/1_ajustes_{MODO_AEMET}.png")
        pg.click("dialog [data-cerrar]")
    pg.fill("#q", "CS-10161"); pg.click("#bGen")
    pg.wait_for_selector("#bJSON", timeout=60000)
    pg.screenshot(path=f"{OUT}/2_ficha_{MODO_AEMET}.png", full_page=True)
    with pg.expect_download() as d: pg.click("#bJSON")
    ruta = f"{OUT}/ficha_{MODO_AEMET}.json"; d.value.save_as(ruta)
    j = json.load(open(ruta, encoding="utf-8"))
    print("fuente:", j["fuente_principal"]["fuente"], "|", j["fuente_principal"]["motivo"])
    print("piso:", j["indices"]["rivas_martinez"]["piso_bioclimatico"], "| T", j["clima"]["anual"]["T"], "P", j["clima"]["anual"]["P"])
    print("graficos:", [(g["id"], len(g.get("png_base64", ""))) for g in j["graficos"]])
    print("generador_ptoc.meses[0]:", j["generador_ptoc"]["clima"]["meses"][0], j["generador_ptoc"]["clima"]["estacion"])
    print("avisos:", j["avisos"])
    print("texto:\n", "\n\n".join(j["texto_ptoc"]["parrafos"]))
    # municipio
    pg.click(".seg button[data-t=municipio]"); pg.fill("#q", "Villahermosa del Río"); pg.click("#bGen")
    pg.wait_for_function("document.querySelector('.cab h2') && document.querySelector('.cab h2').textContent.includes('Término')", timeout=60000)
    pg.screenshot(path=f"{OUT}/3_municipio_{MODO_AEMET}.png")
    # móvil
    pg.set_viewport_size({"width": 390, "height": 840}); pg.wait_for_timeout(300)
    pg.screenshot(path=f"{OUT}/4_movil_{MODO_AEMET}.png")
    ancho = pg.evaluate("document.documentElement.scrollWidth"); print("ancho móvil:", ancho)
    b.close()
srv.shutdown()
print("ERRORES:", errores or "ninguno")
