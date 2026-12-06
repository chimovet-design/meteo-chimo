// Puente de METEO-Chimo para AEMET OpenData (Cloudflare Workers, plan gratuito).
// Solo reenvía peticiones a opendata.aemet.es y añade la cabecera CORS para que la web pueda leerlas.
// No guarda nada: la clave viaja en la propia petición, como si la web hablara directamente con AEMET.
export default {
  async fetch(request) {
    const cors = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, OPTIONS",
      "Access-Control-Allow-Headers": "Accept",
    };
    if (request.method === "OPTIONS") return new Response(null, { headers: cors });
    const destino = new URL(request.url).searchParams.get("url") || "";
    if (!/^https:\/\/opendata\.aemet\.es\//.test(destino))
      return new Response("Solo se admiten direcciones de opendata.aemet.es", { status: 400, headers: cors });
    const r = await fetch(destino, { headers: { Accept: "application/json" } });
    const h = new Headers(cors);
    h.set("Content-Type", r.headers.get("Content-Type") || "application/json");
    return new Response(r.body, { status: r.status, headers: h });
  },
};
