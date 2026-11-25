# Nuevas pantallas OpenPencil — design system existente

Objective: crear las pantallas solicitadas en `docs/OpenPencil/LaTiendita.fig`, respetando el design system y el flujo entre botones y pantallas.
Branch: `feature/openpencil-nuevas-pantallas` — Delivery strategy: `single-pr` — Test runner: verificación visual y estructural con OpenPencil MCP (`get_jsx`, `analyze_overlaps`, `export_image`).

## Specs

S1. "Quiero que me crees las pantallas siguiendo el design-system en OpenPencil usando el mcp para: /admin/reportes /admin/configuracion promociones/cupones  moderación de reseñas Escribir reseña Devoluciones y reembolsos Envíos: costo y seguimiento pagina para manejar la Newsletter PAgina para ver Wishlist/favoritos. pantalla para ver Facturas/constancias de compra, datos del envio real. Creame todas esas pantallas siguiendo el estilo de las pantallas actuales que exiten. respeta lo ya hecho en las pantallas, tiene que haber un flujo entre botones y pantallas."

S2. "/admin/reportes"

S3. "/admin/configuracion"

S4. "promociones/cupones"

S5. "moderación de reseñas"

S6. "Escribir reseña"

S7. "Devoluciones y reembolsos"

S8. "Envíos: costo y seguimiento"

S9. "pagina para manejar la Newsletter"

S10. "PAgina para ver Wishlist/favoritos."

S11. "pantalla para ver Facturas/constancias de compra, datos del envio real"

S12. "Creame todas esas pantallas siguiendo el estilo de las pantallas actuales que exiten. respeta lo ya hecho en las pantallas, tiene que haber un flujo entre botones y pantallas."

## Tasks

T1. S2-S3 — Admin Reportes y Configuración — route: inline — status: done — commit: 0a53d43a81ba30fcf171365114eed69e6e2aa16d.
T2. S4-S5 — Admin Promociones/Cupones y Moderación de reseñas — route: inline — status: done — commit: d7160d1ed067fe724c4639c92a3883693f8d33c5.
T3. S6-S8 — Cliente Escribir reseña, Devoluciones y reembolsos, Envíos — route: inline — status: done — commit: 5d5dd9e8ebbcfe3e8832f6565d098ae64026d817.
T4. S9-S11 — Cliente Newsletter, Wishlist, Facturas — route: inline — status: done — commit: cd663804852b4b596376a4d9562cf88f699bedbf.
T5. S12 — Flujo entre botones y pantallas + verificación visual — route: inline — status: done — commit: db06233a09e00f271d410193113f49b1edc833b1.

## Log

L1. Quiero que me crees las pantallas siguiendo el design-system en OpenPencil usando el mcp para: /admin/reportes /admin/configuracion promociones/cupones  moderación de reseñas Escribir reseña Devoluciones y reembolsos Envíos: costo y seguimiento pagina para manejar la Newsletter PAgina para ver Wishlist/favoritos. pantalla para ver Facturas/constancias de compra, datos del envio real. Creame todas esas pantallas siguiendo el estilo de las pantallas actuales que exiten. respeta lo ya hecho en las pantallas, tiene que haber un flujo entre botones y pantallas.

L2. T3 verificado: frames 1701743934:321 (Escribir Reseña, x=31200 y=4, 1440×1320), 1701743934:447 (Devoluciones Reembolsos, x=32760 y=4, 1440×1260) y 1701743934:568 (Envios Costo Seguimiento, x=34320 y=4, 1440×1340). `describe` confirms vertical layout and 3 top-level children each; `node_bounds` matches planned coordinates. Save file succeeded before this log entry.

L3. T4 verificado: frames 1701743934:679 (Newsletter, x=35880 y=4, 1440×1360), 1701743934:812 (Wishlist Favoritos, x=37440 y=4, 1440×1320) y 1701743934:961 (Facturas Constancias, x=39000 y=4, 1440×1360). `node_bounds` matches planned coordinates. `analyze_overlaps` inside-parent critical found 6 issues on the page but 0 related to the 413 descendants of these three new frames. Save file succeeded before this log entry.

L4. T5 verificado y corrección aplicada: Admin Configuración, Admin Promociones/Cupones y Admin Moderación de reseñas se guardaron truncados en el primer render (solo Sidebar parcial + Topbar); se re-renderizaron con JSX compacto usando `replace_id`, conservando x/y, y ahora tienen 1 `Flow card` y texto "Flujo desde ..." cada uno. Frames finales: 0:3501 Reportes (x=24600), 1701743934:1112 Configuración (x=26160), 1701743934:1202 Promociones (x=27720), 1701743934:1280 Moderación (x=29280), 0:3811 Escribir Reseña (x=31200), 0:3937 Devoluciones (x=32760), 0:4058 Envíos (x=34320), 0:4167 Newsletter (x=35880), 0:4300 Wishlist (x=37440), 0:4449 Facturas (x=39000), 1701743934:1096 Mapa de flujo (x=40560). Los 11 frames miden 1440px de ancho, están en y=4 y no se traslapan. Las 10 pantallas tienen flujo explícito; el mapa incluye un subtítulo corregido en español. `analyze_overlaps` critical: 0 hallazgos relacionados con los 1091 descendientes de los frames nuevos; los 6 hallazgos restantes son pre-existentes en nodos `0:*` del diseño original. No se configuraron prototype links nativos: el flujo se representa con etiquetas de botones y tarjetas de flujo. Verificación estructural únicamente; no hubo inspección visual por imagen en este runtime.
