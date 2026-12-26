# Rendimiento de regiones grandes

## Diseño

- Nuevas regiones: 288×288 (26 ciudades, 34 hexágonos de separación mínima), 384×384 (31, 48) y 480×480 (36, 60). Los tamaños y semillas clásicos permanecen disponibles.
- El máximo se mantiene por debajo del stride 512 para conservar la codificación de casillas, túneles y vías elevadas.
- La vista lejana usa una textura de terreno y red cacheada. La vista cercana conserva los sectores de detalle, retiene los visitados en caché acotada y difiere la rasterización nueva mientras se mueve la cámara.
- Índice espacial por sectores para vías y vehículos, minimapa con terreno cacheado, A* con cota inferior admisible y componentes físicas para evitar búsquedas de rutas imposibles. Estas optimizaciones no alteran las restricciones de ruta.

## Medición comparativa

Prueba sintética en Chromium 158, 1360×840, WebGL por software (SwiftShader), entorno de CPU compartida. Mismo escenario artificial de 480×480, 36 centros, 8.000 nodos viales y 3.000 vehículos para comparar renderizado. No representa un teléfono ni un Mac físico.

| Medición | Antes | Nueva caché |
|---|---:|---:|
| Redibujado detallado mediano al alternar dos vistas | 3.014 ms | 9,4 ms |
| Actualizar movimiento/culling (CPU, mediana) | 4,1 ms | 1,6 ms |
| Texturas de sectores (MiB de RGBA estimados) | 38,2 | 51,8 (más 6,9 de vista general) |

La primera visita **en modo de prueba eager**, que fuerza todos los sectores inmediatamente, todavía cuesta varios segundos. No se usa ese modo durante la partida. En producción, el zoom lejano se mantuvo en vista general (reposición de cámara: 30,2 ms CPU en la prueba de estrés; creación inicial de vista general: 450 ms) y la vista de cerca carga progresivamente; vuelve a una zona visitada con ~4,5 ms de CPU en esa prueba. Los picos del renderizador por software durante la carga de detalle siguen siendo altos (no se afirma una tasa de 60 FPS).

En un ensayo alternado de Node con la misma red y vehículos, el paso de simulación mediano bajó de 61,6 a 51,8 ms después de optimizar búsquedas; p95 de 599 a 376 ms bajo alta contención. Son cifras orientativas del entorno y no una garantía de latencia.

## Reproducir

`npm run bigmap-bench` ejecuta la prueba sintética. Opciones y modos se describen en `bigmap-bench.mjs`, incluyendo soporte para `CHROMIUM_PATH`. Con Vite activo, ejecutar `npm run bigmap-smoke` y `npm run giant-integration-smoke` para comprobar construcción, guardado y consulta de ciudades en una región gigante. Las pruebas unitarias incluyen semillas, separación mínima, conexiones iniciales asequibles, integridad de capas, índice espacial y conectividad.
