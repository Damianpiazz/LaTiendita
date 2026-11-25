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

T1. S2-S3 — Admin Reportes y Configuración — route: inline — status: done — commit: recorded in Log.
T2. S4-S5 — Admin Promociones/Cupones y Moderación de reseñas — route: inline — status: done — commit: recorded in Log.
T3. S6-S8 — Cliente Escribir reseña, Devoluciones y reembolsos, Envíos — route: inline — status: done — commit: pending.
T4. S9-S11 — Cliente Newsletter, Wishlist, Facturas — route: inline — status: done — commit: pending.
T5. S12 — Flujo entre botones y pantallas + verificación visual — route: inline — status: pending — commit: pending.

## Log

L1. Quiero que me crees las pantallas siguiendo el design-system en OpenPencil usando el mcp para: /admin/reportes /admin/configuracion promociones/cupones  moderación de reseñas Escribir reseña Devoluciones y reembolsos Envíos: costo y seguimiento pagina para manejar la Newsletter PAgina para ver Wishlist/favoritos. pantalla para ver Facturas/constancias de compra, datos del envio real. Creame todas esas pantallas siguiendo el estilo de las pantallas actuales que exiten. respeta lo ya hecho en las pantallas, tiene que haber un flujo entre botones y pantallas.

L2. T3 verificado: frames 1701743934:321 (Escribir Reseña, x=31200 y=4, 1440×1320), 1701743934:447 (Devoluciones Reembolsos, x=32760 y=4, 1440×1260) y 1701743934:568 (Envios Costo Seguimiento, x=34320 y=4, 1440×1340). `describe` confirms vertical layout and 3 top-level children each; `node_bounds` matches planned coordinates. Save file succeeded before this log entry.

L3. T4 verificado: frames 1701743934:679 (Newsletter, x=35880 y=4, 1440×1360), 1701743934:812 (Wishlist Favoritos, x=37440 y=4, 1440×1320) y 1701743934:961 (Facturas Constancias, x=39000 y=4, 1440×1360). `node_bounds` matches planned coordinates. `analyze_overlaps` inside-parent critical found 6 issues on the page but 0 related to the 413 descendants of these three new frames. Save file succeeded before this log entry.
