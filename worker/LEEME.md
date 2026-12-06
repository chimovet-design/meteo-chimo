# Puente para AEMET (solo si hace falta)

Hazlo únicamente si METEO-Chimo muestra «El navegador no puede conectar con AEMET». Son unos 5 minutos y es gratis.

1. Entra en https://dash.cloudflare.com y crea una cuenta gratuita (o inicia sesión).
2. Menú **Workers & Pages → Create → Create Worker**. Llámalo `meteo-chimo` y pulsa **Deploy**.
3. Pulsa **Edit code**, borra todo lo que aparece, pega el contenido de `aemet-puente.js` y pulsa **Deploy**.
4. Copia la dirección del worker (algo como `https://meteo-chimo.tu-usuario.workers.dev`).
5. En METEO-Chimo: **Ajustes → Puente para AEMET**, pega la dirección y pulsa **Guardar**.

El puente solo acepta direcciones de `opendata.aemet.es` y no guarda nada.
