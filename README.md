# METEO-Chimo

Ficha climática de cotos y municipios de la Comunitat Valenciana. Escribes una matrícula (CS-10161) o un municipio (Requena), pulsas **Generar ficha** y obtienes:

- altitud real del ámbito (media, mínima y máxima),
- normales 1991-2020 de la estación AEMET más representativa, corregidas a la altitud del coto, o, si no hay ninguna adecuada, el reanálisis ERA5-Land en el propio coto,
- tabla mensual con balance hídrico, índices de Rivas-Martínez (It/Itc, Io, Ios2, termotipo, ombrotipo, piso bioclimático), Thornthwaite, Martonne, Lang, Dantín-Revenga y Emberger, sequía y heladas,
- climodiagrama de Walter-Lieth, balance hídrico y mapa de estaciones,
- el texto del apartado de clima ya redactado,
- un JSON para subir al Generador PTOC.

Es una web estática: todo se calcula en el navegador. No hay servidor, base de datos ni variables de entorno.

## Publicarla en GitHub Pages (una sola vez)

1. En GitHub crea un repositorio nuevo llamado `meteo-chimo` (público).
2. **Add file → Upload files** y arrastra todo el contenido de esta carpeta (incluidas `js/`, `data/`, `worker/`, `tools/` y el archivo `.nojekyll`). **Commit changes**.
3. **Settings → Pages → Branch: `main` / `(root)` → Save**.
4. Al minuto estará en `https://chimovet-design.github.io/meteo-chimo/`. Guárdala en marcadores.
5. Ábrela, entra en **Ajustes** y pega tu clave de AEMET. Pulsa **Comprobar clave**.

Enlaces directos que puedes guardar: `…/meteo-chimo/?coto=CS-10161` o `…/meteo-chimo/?municipio=Requena`.

## Renovar la clave de AEMET

Ajustes → **Renovar clave** (abre el formulario de AEMET) → pones tu correo → AEMET te manda la clave → la pegas en **Nueva clave** → **Guardar clave**.

## Si AEMET no responde desde la web

Si aparece «El navegador no puede conectar con AEMET», monta el puente gratuito de Cloudflare siguiendo `worker/LEEME.md` (5 minutos) y pega su dirección en Ajustes. ERA5-Land funciona siempre, con o sin AEMET.

## Cartografía de cotos

`data/cotos_cv.json` sale de la capa oficial «Caza. Espacios cinegéticos de la Comunitat Valenciana» (ICV, servicio WFS `0504_CazaPesca`, capa `Caza.EECC`): 1.000 espacios cinegéticos (cotos, zonas de caza controlada y reservas), comprobado contra el propio servicio el 06/12/2026.

Para actualizarla cuando la Generalitat publique cambios:

- desde la propia web: Ajustes → Cartografía → carga el GeoJSON (en coordenadas geográficas), o
- para dejarla fija en la web: `python tools/convertir_cotos.py Caza_y_Pesca.gpkg data/cotos_cv.json` y sube el nuevo `data/cotos_cv.json` a GitHub.

## Formato del JSON

Objeto con `"schema": "meteo-chimo.ficha-climatica"`. Bloques principales: `ambito`, `fuente_principal`, `estaciones_aemet_proximas`, `comparacion_fuentes`, `clima` (mensual y anual), `indices`, `sequia`, `estacionalidad`, `heladas`, `graficos` (SVG y PNG en base64 con ancho en cm), `texto_ptoc`, `metodologia`, `avisos` y `generador_ptoc.clima`, que tiene exactamente la forma de `S.clima` del Generador PTOC.

El Generador PTOC todavía no reconoce este JSON. En Ajustes → **Copiar instrucciones** tienes el texto para pegarlo en el chat donde lo mejoras.

## Pruebas

- `node tests/calc.test.js`: cálculo e índices con normales tipo y geometría con la capa real.
- `python tests/e2e_mock.py [ok|cors|sinclave]`: prueba completa en Chrome simulando AEMET, Open-Meteo y Nominatim.
