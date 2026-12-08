# Integrar Perfil Cliente y Wishlist Favoritos con backend real

Objective: dejar las pantallas `Perfil Cliente Wireframe` y `Wishlist Favoritos Wireframe` consumiendo el backend real (sin mocks), completando los huecos del perfil ya integrado y entregando Wishlist como feature nueva end-to-end en `customer-service` (persistencia, API, gateway, frontend y diseño), sin romper el modo mock ni las pantallas existentes de `/mi-cuenta`.

Branch: `main` (trabajo directo, sin PR) — Delivery: `single-pr` lógico por unidad, sin commit/push automático (el usuario no lo pidió).
Checks: `services/customer-service/mvnw.cmd test`, `services/customer-service/mvnw.cmd verify`, `services/gateway/mvnw.cmd test` (seguridad), `frontend/npx vitest run`, `frontend/npm run lint`, `frontend/npx tsc --noEmit`, `frontend/npm run build`; diseño con `openpencil lint` + `analyze` + `export_image`; integración con stack real (login → `/mi-cuenta` → `/mi-cuenta/wishlist` → alta/baja → persistencia por usuario).

## Specs

S1 — Alcance (petición del usuario): integrar end-to-end las pantallas `Perfil Cliente Wireframe` y `Wishlist Favoritos Wireframe` con backend real, sin mocks. Aceptación: con `NEXT_PUBLIC_USE_MOCKS=false`, `/mi-cuenta` muestra datos reales del cliente autenticado y `/mi-cuenta/wishlist` lee y escribe su lista real a través del gateway. Perfil ya tiene base real (`features/customer/services/customer.service.ts`, `lib/customers/profile.ts`, ruta `/mi-cuenta`); sólo se completan huecos. Wishlist es nueva de punta a punta.

S2 — Contrato congelado (fuente de verdad). Ningún endpoint, campo o enum se implementa fuera de esta tabla; cualquier cambio futuro debe actualizar en el mismo cambio: este ODD + DTO Java + tipo TS + mapper + `docs/microservicios/customer-service.md`.

### Endpoints (todos bajo `customer-service`, ruta de gateway existente `/api/customers/**`)

| Método | Ruta | Auth | Éxito | Errores | Semántica |
| --- | --- | --- | --- | --- | --- |
| GET | `/api/customers/me/wishlist` | `authenticated()` | `200 WishlistResponse` | `401` sin `X-User-Id` | Lista del usuario `X-User-Id`. Orden `created_at DESC, product_id DESC`. Sin paginación (límite duro 200 ítems). |
| POST | `/api/customers/me/wishlist` | `authenticated()` | `201 WishlistItemDto` creado / `200 WishlistItemDto` ya existente (idempotente) | `400` body inválido; `404 ProductNotFoundException` si product-service respondió 404; `503` si product-service está caído **al crear** (ver S6) | Body `{ "productId": <number> }`. El `productId` del body no es identidad; la identidad sale sólo de `X-User-Id`. |
| DELETE | `/api/customers/me/wishlist/{productId}` | `authenticated()` | `204` siempre (idempotente) | `401` sin `X-User-Id` | Borra la fila `(X-User-Id, productId)` si existe. No revela si existía. |

Reglas transversales:
- La identidad se toma **sólo** de `X-User-Id` (`CurrentUser.id()`); nunca de body, query ni path.
- `POST` y `DELETE` son idempotentes y por usuario; dos usuarios distintos con el mismo `productId` son filas independientes.
- No se agrega un servicio nuevo ni se toca el enrutamiento del gateway: se reutiliza `/api/customers/**`.

### DTOs

`WishlistItemDto` (respuesta de GET y POST):

| Campo | Tipo Java | Tipo TS | Nulabilidad | Origen / formato |
| --- | --- | --- | --- | --- |
| `productId` | `Long` | `number` | no nulo | `wishlist_items.product_id`. |
| `name` | `String` | `string` | no nulo | `product.title`; fallback `Producto #<productId>` si product-service no resuelve. |
| `slug` | `String` | `string \| null` | nullable | `product.slug`; `null` si no resuelve. |
| `sku` | `String` | `string \| null` | nullable | `product.sku`; `null` si no resuelve. |
| `price` | `BigDecimal` | `number \| null` | nullable | `product.price`; `null` si no resuelve. |
| `imageUrl` | `String` | `string \| null` | nullable | `product.imageUrl`; si viene vacío, primera entrada de `product.images`; `null` si no resuelve. |
| `availability` | `WishlistAvailability` | `"AVAILABLE" \| "OUT_OF_STOCK" \| "UNKNOWN"` | no nulo | Derivado (S5). |
| `addedAt` | `Instant` | `string` (ISO-8601 UTC) | no nulo | `wishlist_items.created_at`. |

`WishlistResponse`: `{ items: WishlistItemDto[] }` (sin `total`, sin paginación).

`WishlistItemRequest`: `{ productId: Long }` con `@NotNull @Positive`.

`WishlistAvailability` (enum cerrado): `AVAILABLE`, `OUT_OF_STOCK`, `UNKNOWN`.

### Errores (RFC 9457 `ProblemDetail`, ya provisto por `GlobalExceptionHandler`)

| Caso | Status | `title` |
| --- | --- | --- |
| Falta `X-User-Id` | `401` | `Unauthorized` (handler existente) |
| Body inválido (`productId` nulo/≤0) | `400` | `Bad Request` (handler existente) |
| product-service responde 404 | `404` | `Product not found` (handler nuevo) |
| product-service caído en POST | `503` | `Service Unavailable` (handler nuevo, `ProductServiceUnavailableException`) |
| product-service caído en GET/DELETE | degradación, sin error (S6) | — |

S3 — Persistencia. Tabla nueva `wishlist_items` en la base de `customer-service` (DDL `spring.jpa.hibernate.ddl-auto=update`):

| Columna | Tipo | Restricción |
| --- | --- | --- |
| `id` | `uuid` | PK, `GenerationType.UUID` |
| `customer_sub` | `varchar(255)` | `NOT NULL` |
| `product_id` | `bigint` | `NOT NULL` |
| `created_at` | `timestamptz` (`Instant`) | `NOT NULL` |

- `UNIQUE (customer_sub, product_id)`.
- **Sin FK** a `customers` (el `sub` es identidad de Authorizer, no un id local).
- Índice implícito por la unique; la query ordena por `created_at DESC, product_id DESC`.

S4 — Disponibilidad (regla de producto congelada). Para cada ítem se consulta `GET /api/products/{productId}` en `product-service`:
- Resuelto y `quantity > 0` y `published != false` ⇒ `AVAILABLE`. (Nota: `published` es `WRITE_ONLY` en el JSON público, por lo que en la práctica se evalúa `quantity > 0`; si el campo no viene, se asume publicado.)
- Resuelto pero `quantity == 0` (o `published == false` si viniera) ⇒ `OUT_OF_STOCK`.
- 404 o servicio caído/no disponible ⇒ `UNKNOWN`.
- UI: `AVAILABLE` = pill `Disponible` + `Agregar al carrito` habilitado; `OUT_OF_STOCK` = pill `Sin stock` + botón deshabilitado; `UNKNOWN` = pill `No disponible` + botón deshabilitado. `Sin stock` **nunca** permite agregar al carrito.

S5 — `Sin stock` y `No disponible`. Se documenta explícitamente que un ítem no disponible no permite `Agregar al carrito` (botón `disabled` con `aria-disabled`) y que la fila sigue siendo visible y removible. No se elimina automáticamente de la wishlist.

S6 — Degradación ante caída de product-service. El cliente HTTP hacia `product-service` (patrón `RestOrderClient`, `RestClient` + `catch (RestClientException)`) no debe propagar el fallo al listado:
- `GET /wishlist`: si product-service falla, devuelve los ítems guardados con `availability=UNKNOWN`, `name` fallback, `slug/sku/price/imageUrl=null`. Nunca `500`.
- `POST /wishlist`: si product-service responde 404 ⇒ `404` (no se guarda un id inexistente). Si product-service está caído (conexión/servidor) ⇒ se guarda igualmente (degradado) y se responde `201` con `availability=UNKNOWN` (el usuario no pierde la acción). Se documenta esta decisión de bajo acoplamiento: prioriza no bloquear el guardado por una dependencia auxiliar.
- `DELETE`: nunca depende de product-service.

S7 — Gateway. En `SecurityConfig` se agregan, **antes** de las reglas admin de `/api/customers`, las tres reglas `authenticated()` para `GET`, `POST` y `DELETE` de `/api/customers/me/wishlist/**`. Reglas aditivas: no se modifican ni reordenan las existentes; `/me/wishlist` no debe caer en `/api/customers/*` (admin).

S8 — Frontend real. Con `NEXT_PUBLIC_USE_MOCKS=false`:
- `/mi-cuenta/wishlist` (Server Component) obtiene los ítems con `Bearer` desde la cookie `lt_access_token`; sin token redirige a `/ingresar?next=%2Fmi-cuenta%2Fwishlist`.
- Mutaciones por Server Actions `"use server"` con `revalidatePath("/mi-cuenta/wishlist")`: `removeWishlistItem(productId)` y `addWishlistItem(productId)` (esta última sin UI nueva, ver S10).
- Estados explícitos: `loading` (Suspense), `empty` (lista vacía), `error` (fallo no recuperable con mensaje y reintento/recarga).
- `Ver producto` navega a `/productos/<slug>` sólo si hay `slug`.
- `Agregar al carrito` usa el store local existente (`useCartStore.addItem(String(productId))`), habilitado sólo con `AVAILABLE`.

S9 — Navegación y breadcrumb (resolución de discrepancia). El wireframe dibuja 3 ítems (Resumen, Mis pedidos, Wishlist) pero el frontend real ya tiene 6 (Resumen, Mis pedidos, Actividad, Direcciones, Datos personales, Newsletter). No se elimina ninguno: se inserta `Wishlist` inmediatamente después de `Mis pedidos` en `account-nav.tsx`. Ruta activa `/mi-cuenta/wishlist`. Breadcrumb: `Inicio / Mi cuenta / Wishlist`, con `Mi cuenta` enlazado a `/mi-cuenta`. `AccountBreadcrumb` gana un prop opcional de ítem actual sin romper su uso actual en perfil y subrutas.

S10 — Punto de alta faltante (decisión de producto). El frame `Wishlist` no tiene control de quitar y `Product Detail Wireframe` no tiene control de guardar/favorito. Para que la pantalla funcione se agrega **sólo** un enlace inline `Quitar` por fila (12/400 `text/muted`, espejando el `Quitar` del carrito), documentado como adición de diseño. **No** se inventa una UI de alta fuera de las dos pantallas pedidas: se implementan `POST` + Server Action y se verifican por tests/API; el botón/ícono de "guardar en wishlist" en el detalle de producto queda como **pendiente de diseño**, registrado aquí.

S11 — Diseño. La estética sale de `docs/OpenPencil/LaTiendita.fig` (página `WireFrame`) + `docs/design-system`. El `.fig` se modifica **únicamente** para agregar el enlace `Quitar` faltante (S10), documentado en `docs/design-system/README.md`. Layout congelado del frame `Wishlist` (`1701743934:812`, 1440×1156): Header 72 / Breadcrumb 49 / Account content 601 (nav 240 + main 1080, gap 24, padding top 40 / left 48) / Benefits 124 / Footer 305. Card `Productos guardados` 1080×395; columnas Producto 570 / Precio 100 / Disponibilidad 90 / Acciones 200; filas 1040×80 (thumb 64×64, copy 413×36, price, pill 90×24, acciones 277×40 = `Ver producto` 120×40 outline + `Agregar al carrito` 149×40 inverse).

S12 — Verificación y alcance. RED→GREEN en reglas observables; unit + integración de backend; tests de servicio/acciones/componentes en frontend; `mvnw.cmd verify`, `npx vitest run`, `npm run lint`, `npx tsc --noEmit`, `npm run build`; diseño lint/analyze/export. Se registra todo check con fallo o no disponible; los defectos preexistentes se marcan fuera de alcance. No se tocan archivos ajenos ni se hacen commits/push.

## Tasks

| ID | Specs | Route | Status | Evidence |
| --- | --- | --- | --- | --- |
| T1 | S2, S3, S4, S6, S12 | inline | done | Contrato congelado en este ODD (S2–S6), sin cambios posteriores. |
| T2 | S2, S3, S4, S5, S6 | inline | done | Backend `customer-service`: `wishlist/` (entidad, repo, service, controller, DTOs, availability, cliente product-service) + `WishlistProductClientConfig`, `ProductNotFoundException`, `ProductServiceUnavailableException`, handlers en `GlobalExceptionHandler`, `product-service.base-url` en `application.properties`. Tests verdes (L6). |
| T3 | S7, S12 | inline | done | Gateway `SecurityConfig`: 3 reglas `authenticated()` de wishlist antes de admin; `GatewayRoutingIntegrationTest` 38/38 (L7). |
| T4 | S2, S11 | inline | done | `docs/microservicios/customer-service.md` (§2.2, modelo, DTOs, env, tests), `docs/design-system/README.md` §3.3, `.fig` con `Quitar` guardado (L9). |
| T5 | S8, S9, S10 | inline | done | `lib/customers/wishlist.ts`, `wishlist.service.ts`, `wishlist.actions.ts`, `wishlist-page.tsx` + ruta `(account)/mi-cuenta/wishlist`, `wishlist-panel`, `wishlist-item-row`, `wishlist-status-badge`; nav/breadcrumb/shell (L8). |
| T6 | S8, S12 | inline | done | `mocks/data/wishlist.ts`, `mocks/routes.ts` (GET/POST/DELETE), `mocks/adapter.ts` (DELETE/204/401/503); tests mapper/servicio/acciones/componente/rutas (L8, L11). |
| T7 | S12 | inline | done | Verificación integral registrada en L5–L19: `verify` real con Docker (customer-service 82/0/0, gateway 58/0/0), smoke API 14/14 y UI e2e; fallos preexistentes fuera de alcance documentados. |

## Log

L1 — Petición (verbatim): integrar end-to-end, con backend real y sin mocks, las pantallas `Perfil Cliente Wireframe` y `Wishlist Favoritos Wireframe`; usar las skills necesarias; congelar antes el contrato en este ODD.

L2 — 2026-12-08 — Mapa inicial. Perfil ya es real: `GET /api/customers/me` + `PATCH /api/customers/me` + `PUT /api/customers/me/newsletter`; `getCustomerProfile` mapea a `CustomerProfile`; `/mi-cuenta` renderiza `ProfilePage`. Wishlist no existe en ningún servicio. `customer-service` ya tiene el patrón de cliente HTTP (`customer/order/RestOrderClient`) y degradación; `product-service` expone `GET /api/products/{productIdOrSlug}` con `productId/title/sku/price/quantity/images/imageUrl/slug`. El gateway ya enruta `/api/customers/**`; sólo falta autorización para `/me/wishlist`.

L3 — 2026-12-08 — Decisiones congeladas antes de codificar: (a) Wishlist vive en `customer-service` (menor acoplamiento, reutiliza ruta de gateway; el prompt la recomienda); (b) tabla `wishlist_items` sin FK; (c) `POST` idempotente 201/200 y `DELETE` 204 idempotente; (d) disponibilidad derivada con `UNKNOWN` ante caída y `Sin stock` bloquea carrito; (e) degradación elegida: guardar en `POST` aunque product-service esté caído, pero 404 si respondió 404; (f) agregar sólo `Quitar` al `.fig` y dejar el alta en el detalle como pendiente de diseño; (g) insertar Wishlist en el nav sin borrar los ítems existentes.

L4 — 2026-12-08 — Entorno: `docker` no disponible (`DOCKER_UNAVAILABLE`), por lo que los tests de integración con Testcontainers pueden quedar bloqueados por ambiente y se registrarán como tales. `git status` limpio en HEAD `8a52c3b`.

L5 — 2026-12-08 — Backend implementado (T2). Nuevo paquete `com.latiendita.customerService.wishlist`: `WishlistAvailability`, `WishlistItemEntity`, `WishlistRepository`, `WishlistItemRequest`, `WishlistItemDto`, `WishlistResponse`, `WishlistCreation`, `ProductSnapshot`, `WishlistProductClient`, `RestWishlistProductClient`, `WishlistProductClientConfig`, `WishlistService`, `WishlistController`. Excepciones `ProductNotFoundException`/`ProductServiceUnavailableException` + handlers en `GlobalExceptionHandler`. `RestOrderClient` recibe `@Qualifier("orderRestClient")`; `application.properties` agrega `product-service.base-url`. `WishlistService.add` sin `@Transactional` de clase para capturar `DataIntegrityViolationException` en la carrera de guardado.

L6 — 2026-12-08 — Tests backend `customer-service`: dirigidos `WishlistServiceTest`(7) + `WishlistControllerTest`(6) + `RestWishlistProductClientTest`(3) = **16/16 verdes**. Suite completa `.\mvnw.cmd -q test`: **82 tests, 0 fallos, 13 errores**, y los 13 errores son todos context-load de Testcontainers por Docker no disponible (`failed to connect to the docker API at npipe:////./pipe/dockerDesktopLinuxEngine`); ningún test no-integración falló. `mvnw.cmd verify` no se puede completar por el mismo bloqueo de Docker (ver L13).

L7 — 2026-12-08 — Gateway (T3): reglas aditivas en `SecurityConfig` (`GET`/`POST` `/api/customers/me/wishlist`, `DELETE` `/api/customers/me/wishlist/*`) `authenticated()` **antes** de las reglas admin. `.\mvnw.cmd -q test`: **58 tests, 0 fallos/errores**, con `GatewayRoutingIntegrationTest` 38/38 incluidos 4 nuevos tests de auth de wishlist.

L8 — 2026-12-08 — Frontend implementado (T5/T6): `lib/customers/wishlist.ts` (DTOs/mapper/helpers), `wishlist.service.ts` (lectura con Bearer), `wishlist.actions.ts` (`"use server"`, alta/baja + `revalidatePath`, 401/403 → `/ingresar?next=…`, 404 en POST), `wishlist-status-badge.tsx`, `wishlist-item-row.tsx`, `wishlist-panel.tsx`, `pages/wishlist-page.tsx`, ruta `app/(account)/mi-cuenta/wishlist/page.tsx` + `error.tsx`; nav (Wishlist tras Mis pedidos), breadcrumb (`currentItem` opcional) y `AccountPageShell` (`breadcrumbCurrent`). Mocks: `mocks/data/wishlist.ts`, `routes.ts` GET/POST/DELETE, `adapter.ts` DELETE/204/401/503. Tests: mapper(7), servicio(4), acciones(6), fila(7), rutas wishlist(4; archivo 8). Re-ejecución dirigida de los 5 archivos: **32/32 verdes**.

L9 — 2026-12-08 — Diseño (T4/S10/S11): `.fig` `docs/OpenPencil/LaTiendita.fig` actualizado con el enlace `Quitar` por fila (nodos `1284141999:7/12/13`; `Copy` 413×36 → 413×56 dentro de fila de 80px), guardado (415.098 bytes, página `WireFrame`). `npx --yes @open-pencil/cli@0.18.0 lint … --json` ejecutado: los hallazgos del documento completo son preexistentes (298 errores / 15 warnings / 3.516 info); los nodos nuevos sólo aportan el info `no-deeply-nested` ya presente en el resto. PNG exportado a `C:\Users\fran\AppData\Local\Temp\opencode\wishlist.png` (147,3 KB); no inspeccionado visualmente porque el modelo no acepta entrada de imagen.

L10 — 2026-12-08 — Documentación: `docs/microservicios/customer-service.md` (responsabilidad, §2.2 reglas Wishlist, tabla de endpoints, modelo `wishlist_items`, DTOs, `PRODUCT_SERVICE_BASE_URL`, dependencia, casos de uso, seguridad, observabilidad, tests) y `docs/design-system/README.md` §3.3 (`Wishlist/Remove link`: 40×15 Inter 12/400 `text/muted` + `size/12`, Copy 413×56; alta en detalle pendiente de diseño). Contrato ODD sin cambios respecto de lo implementado.

L11 — 2026-12-08 — Tipado y lint frontend: `npx tsc --noEmit` **OK**. `npx eslint` restringido a los 22 archivos tocados/nuevos: **sin hallazgos**. `npm run lint` global: único fallo `features/admin/pages/admin-orders-page.tsx:44` `react-hooks/error-boundaries` en archivo **no tocado** (preexistente, fuera de alcance); ningún hallazgo en archivos nuevos de wishlist.

L12 — 2026-12-08 — Tests y build frontend: suite completa `npx vitest run` = **254 passed / 18 failed** en 10 archivos; los 18 fallos están en tests preexistentes no tocados de admin/catálogo/imágenes (p. ej. `connection()` fuera de request scope, expectativas de URL de imagen del gateway), ninguno en wishlist. `npm run build` falla en archivo **no tocado** `features/product/services/catalog.service.ts:123` (`connection()` dentro de `generateStaticParams` de `/categorias/[slug]`, último cambio en commit `b1ec57b`) — preexistente y fuera de alcance; TypeScript (`Finished TypeScript`) sí compiló dentro del build.

L13 — 2026-12-08 — Integración real bloqueada: `docker` sigue no disponible, por lo que no se puede levantar el stack real ni completar `mvnw.cmd verify`/Testcontainers. Se verificó en su lugar la paridad de modo mock (GET/POST/DELETE por usuario, aislamiento entre usuarios) y toda la lógica vía tests unitarios/de ruta; la prueba de stack real (login → `/mi-cuenta` → `/mi-cuenta/wishlist` → alta/baja → persistencia) queda **pendiente y bloqueada por entorno**. Alta de wishlist sin punto de entrada en detalle de producto queda pendiente de diseño (S10).

L14 — 2026-12-08 — Cierre de alcance: `git status` muestra sólo archivos de esta tarea (14 modificados + nuevos de wishlist/ODD/tests/docs/`.fig`); no se tocaron archivos ajenos no relacionados. No se hicieron commits ni push. HEAD sigue en `8a52c3b`.

L15 — 2026-12-08 — Docker disponible (29.9.3); se levantó el stack (`docker compose -f runtime/docker/compose.yaml`, 15 servicios healthy). `customer-service` `.\mvnw.cmd verify`: **BUILD SUCCESS**, **82 tests, 0 fallos, 0 errores**, incluido `WishlistApiIntegrationTest` (3) contra `postgres:17-alpine` real vía Testcontainers (ya no quedan errores de contexto). `gateway` `.\mvnw.cmd verify`: **BUILD SUCCESS**, **58 tests, 0 fallos, 0 errores**. Esto reemplaza el bloqueo por Docker registrado en L6/L13.

L16 — 2026-12-08 — Cambio de soporte en `runtime/docker/compose.yaml`: se agregó `PRODUCT_SERVICE_BASE_URL: http://product-service:8080` a `customer-service` (igual que `order-service`), necesario para resolver disponibilidad en la red interna del compose; sin esto el default `localhost:8080` apunta al propio contenedor. Imágenes de `customer-service` y `gateway` reconstruidas y contenedores recreados (ambos healthy).

L17 — 2026-12-08 — Smoke real de API por el gateway (`wishlist-smoke.mjs`, sin imprimir secretos): **14/14 checks verdes** — product-service alcanzable; login de dos usuarios; `GET` 200; `POST` 201 con `availability=AVAILABLE` e idempotente 200; persistencia; **aislamiento por usuario** (B no ve la fila de A); `DELETE` 204 idempotente; `POST` inválido 400; sin token 401.

L18 — 2026-12-08 — Smoke real de UI (Playwright sobre `next dev` con `NEXT_PUBLIC_USE_MOCKS=false` y `API_BASE_URL=http://127.0.0.1:8081`): login por el formulario como `ana.prueba@latiendita.test` → `/mi-cuenta` muestra datos reales ("Hola, Ana", "Ana Prueba", correo, "Cliente activo"); nav incluye `Wishlist` tras `Mis pedidos`; breadcrumb `Inicio / Mi cuenta / Wishlist`; `/mi-cuenta/wishlist` renderiza 3 filas reales con nombre, SKU, fecha, precio, `Disponible`, `Ver producto` y `Agregar al carrito`; el Server Action `removeWishlistItem(9100003)` (botón `Quitar`) actualizó la vista y la API quedó con 2 ítems (persistencia confirmada). Único error de consola: prerender de `/carrito` (`getProducts`/`connection()`), **preexistente y ajeno** a wishlist. Datos sembrados para el smoke se eliminaron al terminar (wishlist de Ana vuelve a 0) y el dev server se detuvo.

L19 — 2026-12-09 — Estado final: `customer-service`/`gateway` verificados con Docker (82/0/0 y 58/0/0), stack real e2e validado por API (14/14) y UI (login → perfil → wishlist → Quitar → persistencia). Preexistentes fuera de alcance sin cambios: build de catálogo (`connection()` en `generateStaticParams` de `/categorias/[slug]`) y warning de prerender de `/carrito`, más el fallo de lint en `admin-orders-page.tsx`. Sin commits ni push; HEAD `8a52c3b`.
