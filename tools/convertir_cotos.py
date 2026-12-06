"""Convierte la capa oficial de cotos (GeoPackage/Shapefile) en el JSON ligero que usa la web.

Uso:  python tools/convertir_cotos.py RUTA_CAPA [salida]
Simplifica a 15 m (sobra para muestrear altitud y medir distancias) y redondea a 5 decimales.
"""
import json, sys
import geopandas as gpd

src = sys.argv[1]
out = sys.argv[2] if len(sys.argv) > 2 else "data/cotos_cv.json"
layers = gpd.list_layers(src)
layer = next((n for n in layers.name if "caza" in n.lower() or "coto" in n.lower()), layers.name.iloc[0])
g = gpd.read_file(src, layer=layer).to_crs(25830)
g["geometry"] = g.geometry.simplify(15, preserve_topology=True)
g = g.to_crs(4326)

def txt(v):
    return "" if v is None or str(v) in ("nan", "None") else str(v).strip()

def num(v):
    try:
        return round(float(v), 2)
    except (TypeError, ValueError):
        return None

def rnd(c):
    if isinstance(c[0], (int, float)):
        return [round(c[0], 5), round(c[1], 5)]
    return [rnd(x) for x in c]

feats = []
for _, r in g.iterrows():
    if r.geometry is None or r.geometry.is_empty:
        continue
    gj = r.geometry.__geo_interface__
    feats.append({
        "m": txt(r.get("matri_deno")), "n": txt(r.get("denominacion")),
        "tipo": txt(r.get("tipo_coto")), "clase": txt(r.get("clase_ec")),
        "aprov": txt(r.get("tipo_aprov")), "titular": txt(r.get("titular")),
        "tm": [t for t in (txt(r.get(f"tm{i}")) for i in range(1, 5)) if t],
        "prov": txt(r.get("prov")), "comarca": txt(r.get("comarca")),
        "cercado": txt(r.get("cercado")),
        "sup": num(r.get("sup_ha")), "per": num(r.get("perimetro_m")),
        "scon": num(r.get("scon_ha")), "sjab": num(r.get("sjab_ha")), "sfor": num(r.get("sforestal_ha")),
        "g": {"type": gj["type"], "coordinates": rnd(gj["coordinates"])},
    })
meta = {"fuente": f"{src.split('/')[-1]} · capa {layer}", "n": len(feats)}
with open(out, "w", encoding="utf-8") as f:
    json.dump({"meta": meta, "cotos": feats}, f, ensure_ascii=False, separators=(",", ":"))
print(out, len(feats), "cotos")
