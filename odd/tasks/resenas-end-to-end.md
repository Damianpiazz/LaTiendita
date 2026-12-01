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
T2. S1,S4,S8 — Frontend real: alta y visibilidad inmediata con tests — route: inline — status: green — commit: pending.
T3. S5,S8 — Mock parity de reseñas con tests — route: inline — status: pending — commit: none.
T4. S6,S8 — Moderación administrativa en frontend con tests — route: inline — status: pending — commit: none.
T5. S2,S7,S8 — Contratos, docs y verificación final — route: inline — status: pending — commit: none.

## Log

L1. "Bueno ahora quiero que me implementes todas las funcionalidades relacionadas con las reseñas. tanto que la persona pueda escribir una reseña a un producto que haya comprado. y e visualice en las reseñaqs de ese producto."

L2. 2026-12-01 — Decisión del usuario ante la pregunta "¿Cómo querés que se vea la reseña recién escrita en el producto?": "Publicación inmediata". El backend original creaba `pending` y solo publicaba tras aprobación admin; se cambia a `approved` y se mantiene la baja administrativa como control correctivo.

L3. 2026-12-01 — T1 RED→GREEN: `ReviewServiceTest` falló con `expected: "approved" but was: "pending"` y pasó tras guardar `approved`, recalcular `product_ratings` y publicar `REVIEW_APPROVED` en `create`. `ReviewApiIntegrationTest` quedó actualizado para visibilidad inmediata y baja admin, pero no pudo ejecutarse: Testcontainers informó `Could not find a valid Docker environment`; es un bloqueo ambiental conocido, no un fallo de aserción.

L4. 2026-12-01 — T2 RED→GREEN: el nuevo `review.actions.test.ts` falló esperando `"Reseña publicada."` y recibiendo `"Reseña enviada. Se publicará después de la moderación."`. Tras el cambio pasaron 2/2 pruebas de la acción y 10/10 del módulo `features/review`; se conservaron el payload, el bearer, las revalidaciones y el error 409.
