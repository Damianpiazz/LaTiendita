# Reseñas end-to-end — publicación inmediata

Objective: implementar el ciclo completo de reseñas: compra verificada, alta, visibilidad inmediata en el producto y baja por administrador, en backend, frontend y modo mock.
Branch: `feature/reviews-end-to-end` — Delivery strategy: `single-pr` — Test runner: `services/review-service/mvnw.cmd verify`, `frontend/npx vitest run`, `npm run lint`, `npm run build`.

## Specs

S1. "Bueno ahora quiero que me implementes todas las funcionalidades relacionadas con las reseñas. tanto que la persona pueda escribir una reseña a un producto que haya comprado. y e visualice en las reseñaqs de ese producto."

S2. "Publicación inmediata" — decidida por el usuario: la reseña se crea como `approved`, la ve cualquier persona en el producto y suma al promedio/contador; el administrador conserva la baja (`approved -> rejected` con motivo).

S3. Backend: `POST /api/reviews` mantiene validación de rating 1..5, producto existente, orden `PAID|SHIPPED|DELIVERED` que contenga el producto, duplicado por `(customerId, productId)` y estado inicial `approved`. Debe recalcular `product_ratings` y emitir `REVIEW_APPROVED` en el outbox dentro de la misma transacción.

S4. Frontend real: el formulario de `ReviewsSection` publica contra `/api/reviews`, revalida el producto y `/mi-cuenta`, y confirma "Reseña publicada."; la reseña aparece en la lista del producto sin esperar moderación.

S5. Modo mock: los mismos casos que el backend para `POST /api/reviews`, voto `helpful` y baja administrativa, sin romper las rutas GET actuales.

S6. Administración: la navegación y la pantalla de moderación permiten listar reseñas publicadas y dar de baja una con motivo obligatorio usando `/api/admin/reviews` y `PATCH /api/admin/reviews/{reviewId}/status`.

S7. Contratos y documentación: `docs/microservicios/review-service.md` refleja publicación inmediata, baja administrativa y eventos; se conservan los estados `pending`/`rejected` para datos legacy.

S8. Verificación: RED→GREEN en reglas observables; `mvnw.cmd verify`, `npx vitest run`, `npm run lint` y `npm run build` sin fallos nuevos; sin tocar los cambios ajenos del worktree.

## Tasks

T1. S1-S3,S8 — Backend: publicación inmediata con rating/outbox y tests — route: inline — status: green (unit) / integration blocked by Docker — commit: 816b554.
T2. S1,S4,S8 — Frontend real: alta y visibilidad inmediata con tests — route: inline — status: green — commit: f8e0204.
T3. S5,S8 — Mock parity de reseñas con tests — route: inline — status: green — commit: d1d1a42.
T4. S6,S8 — Moderación administrativa en frontend con tests — route: inline — status: green (14/14, 158/158 suite ampliada, tsc limpio) — commit: 431247e.
T5. S2,S7,S8 — Contratos, docs y verificación final — route: inline — status: partial (docs + 234/234 tests + lint verdes; `next build` bloqueado por defecto preexistente ajeno) — commit: a0d8f32.

## Log

L1. "Bueno ahora quiero que me implementes todas las funcionalidades relacionadas con las reseñas. tanto que la persona pueda escribir una reseña a un producto que haya comprado. y e visualice en las reseñaqs de ese producto."

L2. 2026-12-01 — Decisión del usuario ante la pregunta "¿Cómo querés que se vea la reseña recién escrita en el producto?": "Publicación inmediata". El backend original creaba `pending` y solo publicaba tras aprobación admin; se cambia a `approved` y se mantiene la baja administrativa como control correctivo.

L3. 2026-12-01 — T1 RED→GREEN: `ReviewServiceTest` falló con `expected: "approved" but was: "pending"` y pasó tras guardar `approved`, recalcular `product_ratings` y publicar `REVIEW_APPROVED` en `create`. `ReviewApiIntegrationTest` quedó actualizado para visibilidad inmediata y baja admin, pero no pudo ejecutarse: Testcontainers informó `Could not find a valid Docker environment`; es un bloqueo ambiental conocido, no un fallo de aserción.

L4. 2026-12-01 — T2 RED→GREEN: el nuevo `review.actions.test.ts` falló esperando `"Reseña publicada."` y recibiendo `"Reseña enviada. Se publicará después de la moderación."`. Tras el cambio pasaron 2/2 pruebas de la acción y 10/10 del módulo `features/review`; se conservaron el payload, el bearer, las revalidaciones y el error 409.

L5. 2026-12-01 — T3 RED→GREEN: `mocks/routes.test.ts` falló porque el store no existía y luego porque `createReviewMock` devolvía 409 en el test de duplicado; se extendió el adaptador con `PATCH`, headers y `MockHttpError`, se implementó el store mutable con validaciones y baja admin, y se hizo dinámico `/api/reviews/me`. Una prueba nueva expuso que `Number("auriculares-inalambricos")` producía `NaN`; `parseProductId` conserva slugs y sigue enviando números al backend real. Verde: 3/3 en `review.actions.test.ts`, 15/15 en `mocks features/review`, `tsc --noEmit` sin errores.

L6. 2026-12-03 — T4 RED→GREEN: los dos archivos nuevos fallaron por módulos inexistentes (`review-actions`, `admin-reviews-workspace`). Se implementaron tipos (`AdminReview*`), servicio server-side con mapeo de `ReviewDto`, acciones con `revalidatePath` y traducción de 400/409, y la UI de moderación: header con contadores, tabs por estado con contador, orden por fecha, tabla con `Ver`/`Dar de baja`, popup de detalle y popup de baja con motivo obligatorio (contador 500 y motivos rápidos). El mock `GET /api/admin/reviews` ahora respeta `page`/`size`/`sort`/`status`; las acciones agregan `X-User-Roles: admin` solo con `env.useMocks`. Ajuste de prueba: el contador esperado para "Contenido ofensivo" es 18/500 (18 caracteres), no 22/500. Verde: 14/14 en los dos archivos, 158/158 en `mocks features/admin features/review`, `tsc --noEmit` limpio.

L7. 2026-12-03 — T5 docs + verificación final. `docs/microservicios/review-service.md` actualizado: alta `approved` inmediata, `approved → rejected` con motivo obligatorio (máx. 500), `rejected` terminal, transiciones `pending` legacy conservadas, `REVIEW_APPROVED` en creación/legacy y `REVIEW_STATUS_CHANGED` en baja, y la pantalla admin "Reseñas" en el mapa de pantallas. Verificación: `npx vitest run` 234/234 (55 archivos); `npm run lint` exit 0; `npx tsc --noEmit` limpio. `npm run build` compila y pasa TypeScript pero falla en prerender de `/mi-cuenta/actividad` (`Next.js encountered uncached or runtime data during prerendering`, `cookies()` fuera de `<Suspense>` en `getCustomerProfile`). Defecto PREEXISTENTE y ajeno: la ruta y `customer.service.ts` son idénticos al base `6c73119` (sin diff), su último cambio es `6a161dd`, y las rutas hermanas `mi-cuenta/datos|newsletter|pedidos` comparten el mismo patrón sin Suspense en `(account)/layout.tsx`. En el primer intento sin mocks el build ni llegaba allí porque fallaba antes con `ECONNREFUSED` en `/categorias/[slug]`; con `NEXT_PUBLIC_USE_MOCKS=true` ese fetch se resuelve y el prerender avanza hasta el bloqueo preexistente de la cuenta. No se toca por estar fuera de alcance. El backend `mvnw.cmd verify`/`ReviewApiIntegrationTest` sigue bloqueado por Docker/Testcontainers ausente (ambiental).

L8. 2026-12-03 — Evaluación RDD final sobre el rango `6c73119..HEAD` (committed-only, untracked excluded): `risk: medium` (razón `executable_change` en `app/(admin)/admin/resenas/page.tsx`), `review_due: false`, `review_due_reason: under_budget`. Sin review nativa (no es `high_risk` y el usuario no la pidió). Verificación cubierta por la propia suite: 234/234, lint y tsc. El assess final sobre el rango reemplaza los intentos previos `unassessable` (dirty/untracked sin declarar).
