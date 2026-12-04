# Microservicio: `review-service`

## 1. Responsabilidad

Gestiona las reseñas de productos: permite que los clientes que compraron un producto lo evalúen, publica la reseña de inmediato, expone las reseñas aprobadas con promedio y distribución por estrellas, administra la baja correctiva (`approved → rejected` con motivo) y los votos de "reseña útil". Publica el promedio actualizado para que `product-service` lo refleje en el catálogo.

No gestiona el catálogo (pertenece a `product-service`), los pedidos (`order-service`) ni el carrito (`cart-service`). La verificación de compra se delega consultando a `order-service`; nunca almacena copias de pedidos.

---

## 2. Endpoints

> **Contrato implementado.** El servicio expone todos los endpoints detallados abajo, con persistencia PostgreSQL, moderación, votos, promedio materializado, publicación de eventos vía outbox y consumo de `PRODUCT_DELETED`.

Todas las rutas son relativas a la raíz del servicio (ej. `http://reviewService:8080`). La identidad se resuelve con el header `X-User-Id` (inyectado por el gateway desde el JWT de Authorizer); la moderación exige el rol `admin` (header `X-User-Roles`).

| Método | Ruta | Descripción | Request | Response | Auth |
|---|---|---|---|---|---|
| `GET` | `/actuator/health` | Estado del servicio y de sus dependencias críticas | — | `200` `{ status }` | No |
| `GET` | `/api/reviews?productId=&page=&size=` | Lista paginada de reseñas **aprobadas** de un producto (orden: más recientes) | — | `200` Page\<ReviewDto\> | No |
| `GET` | `/api/reviews/summary?productId=` | Resumen del producto: promedio, cantidad y distribución por estrellas | — | `200` ReviewSummaryDto | No |
| `POST` | `/api/reviews` | Crea una reseña y la publica de inmediato (estado inicial `approved`) | `CreateReviewRequest` | `201` ReviewDto | Sí |
| `POST` | `/api/reviews/{reviewId}/helpful` | Vota "reseña útil" | — | `200` ReviewDto | Sí |
| `GET` | `/api/admin/reviews?status=&productId=&page=&size=&sort=` | Listado para moderación (publicadas, dadas de baja y `pending` legacy) | — | `200` Page\<ReviewDto\> | Sí (rol `admin`) |
| `PATCH` | `/api/admin/reviews/{reviewId}/status` | Publica (solo desde `pending` legacy) o da de baja con motivo (`approved → rejected`) | `ModerateReviewRequest` | `200` ReviewDto | Sí (rol `admin`) |

*Notas de integración:*
- `GET /api/reviews` y `GET /api/reviews/summary` son de lectura pública (como `GET /api/products` en el gateway), para mostrar la sección "Reviews" del detalle de producto sin sesión.
- El gateway expone `/api/reviews/**` y `/api/admin/reviews/**` → `${REVIEW_SERVICE_BASE_URL:lb://reviewService}`. `GET /api/reviews/**` es pública; `/api/admin/reviews/**` exige `hasRole("admin")`; el resto de `/api/reviews/**` (crear reseña y votar útil) exige token válido.

---

## 3. Errores

Formato de respuesta de error: **ProblemDetail (RFC 7807)**, emitido por `GlobalExceptionHandler` (mismo formato en todos los servicios):

```json
{
  "type": "about:blank",
  "title": "Review not found",
  "status": 404,
  "detail": "Review with id 7 not found"
}
```

| Código | Error | Cuándo ocurre | Ejemplo de mensaje |
|---|---|---|---|
| `400` | Bad Request | Validación de campos falla | `Rating must be between 1 and 5` |
| `401` | Unauthorized | Token ausente o inválido | `Missing Authorization header` |
| `403` | Forbidden | Cliente sin compra del producto, o rol `admin` ausente en moderación | `Only customers who purchased this product can review it` |
| `404` | Not Found | Recurso inexistente (reseña o producto) | `Review with id 7 not found` |
| `409` | Conflict | Regla de negocio violada (reseña duplicada, voto duplicado) | `Customer already reviewed product 42` |
| `422` | Unprocessable | Entidad válida pero no procesable (pedido cancelado, estado inválido) | `Order 9 is not eligible for review: status CANCELLED` |
| `500` | Internal Error | Fallo inesperado | `Unexpected error` |
| `503` | Service Unavailable | `order-service` o `product-service` caídos | `Order service is not available` |

---

## 4. Modelo de datos (Entidad)

### 4.1 Entidades

#### `Review` → tabla `reviews`

| Campo | Tipo | PK | Nullable | Unique | Descripción |
|---|---|---|---|---|---|
| `id` | `UUID` | ✅ | ❌ | ✅ | Identificador único |
| `product_id` | `bigint` | ❌ | ❌ | ❌ | Producto reseñado (ref. a `product-service`) |
| `customer_id` | `varchar(36)` | ❌ | ❌ | ❌ | `X-User-Id` del autor |
| `order_id` | `bigint` | ❌ | ❌ | ❌ | Pedido que respalda la compra (ref. a `order-service`) |
| `rating` | `smallint` | ❌ | ❌ | ❌ | Estrellas (1..5) |
| `title` | `varchar(120)` | ❌ | ❌ | ❌ | Título de la reseña |
| `body` | `text` | ❌ | ❌ | ❌ | Texto de la reseña |
| `status` | `varchar(20)` | ❌ | ❌ | ❌ | Moderación: `pending` / `approved` / `rejected` |
| `helpful_votes` | `int` | ❌ | ❌ | ❌ | Contador de votos "útil" (denormalizado) |
| `moderation_reason` | `varchar(500)` | ❌ | ✅ | ❌ | Motivo al rechazar (auditoría de moderación) |
| `created_at` | `timestamptz` | ❌ | ❌ | ❌ | Fecha de creación (auditoría) |
| `updated_at` | `timestamptz` | ❌ | ❌ | ❌ | Fecha de modificación (auditoría) |

#### `ReviewVote` → tabla `review_votes`

| Campo | Tipo | PK | Nullable | Unique | Descripción |
|---|---|---|---|---|---|
| `id` | `UUID` | ✅ | ❌ | ✅ | Identificador único |
| `review_id` | `UUID` | ❌ | ❌ | ❌ | FK hacia `reviews` |
| `customer_id` | `varchar(36)` | ❌ | ❌ | ❌ | Votante (`X-User-Id`); único por reseña (constraint `(review_id, customer_id)`) |
| `created_at` | `timestamptz` | ❌ | ❌ | ❌ | Fecha del voto (auditoría) |

#### `ProductRating` → tabla `product_ratings` (promedio materializado)

| Campo | Tipo | PK | Nullable | Unique | Descripción |
|---|---|---|---|---|---|
| `product_id` | `bigint` | ✅ | ❌ | ✅ | Producto (ref. a `product-service`) |
| `average` | `numeric(3,2)` | ❌ | ❌ | ❌ | Promedio de estrellas de las reseñas aprobadas |
| `review_count` | `int` | ❌ | ❌ | ❌ | Cantidad de reseñas aprobadas |
| `distribution` | `jsonb` | ❌ | ❌ | ❌ | Conteo por estrella: `{ "1": n, ..., "5": n }` |
| `updated_at` | `timestamptz` | ❌ | ❌ | ❌ | Última recalculación |

### 4.2 Relaciones

| Relación | Tipo | Descripción |
|---|---|---|
| `Review` N → 1 `Product` | Muchos-a-uno (referencia) | `product_id` resuelve en `product-service` (sin FK: es otro servicio) |
| `Review` N → 1 `Order` | Muchos-a-uno (referencia) | `order_id` respalda la compra; se consulta en `order-service` al crear |
| `Review` 1 → N `ReviewVote` | Uno-a-muchos | Votos "útil" sobre la reseña |
| `ProductRating` 1 → 1 `Product` | Uno-a-uno (referencia) | Fila materializada del promedio, se recalcula al moderar |

### 4.3 Reglas de negocio

| Regla | Detalle |
|---|---|
| Elegibilidad | Solo clientes con un pedido que contenga el producto y en estado `PAID`, `SHIPPED` o `DELIVERED`. Se valida consultando a `order-service` (`GET /api/orders` del usuario, reenviando `X-User-Id`) y verificando que algún pedido incluya el `productId` |
| Unicidad | Una sola reseña por `(customer_id, product_id)` → `409` si repite |
| Moderación | Toda reseña nueva nace `approved` y es pública de inmediato (no requiere aprobación previa). El administrador conserva la baja correctiva: `approved → rejected` con motivo obligatorio (máx. 500). `rejected` es terminal. Se conservan las transiciones legacy `pending → approved` y `pending → rejected` para datos previos a la publicación inmediata |
| Promedio materializado | Se recalcula al cambiar el conjunto de aprobadas (aprobar, rechazar, bajar). `product_ratings` mantiene `average`, `review_count` y `distribution`; es la fuente de `GET /api/reviews/summary` |
| Eventos de estado | Al crear una reseña `approved` se publica `REVIEW_APPROVED` en la misma transacción (outbox); al aprobar una `pending` legacy se publica el mismo evento. Al dar de baja una `approved` se publica `REVIEW_STATUS_CHANGED`. `product-service` consume ambos para actualizar el promedio del producto |
| Votos | Un voto por `(review_id, customer_id)` → `409` si repite; solo sobre reseñas `approved`; el autor no puede votar su propia reseña → `409`. `helpful_votes` se incrementa en la misma transacción |

---

## 5. Configuración

### 5.1 Variables de entorno

No hay `JWT_SECRET`: el gateway valida el JWT (issuer/firma de Authorizer) y propaga la identidad en headers; el servicio solo lee `X-User-Id`, `X-User-Roles` y `X-Correlation-Id`.

| Variable | Descripción | Requerida | Default | Ejemplo |
|---|---|---|---|---|
| `SERVER_PORT` | Puerto HTTP del servicio | ❌ | `8080` | `8080` |
| `SPRING_DATASOURCE_URL` | JDBC URL de PostgreSQL | ✅ | — | `jdbc:postgresql://db:5432/review` |
| `SPRING_DATASOURCE_USERNAME` | Usuario de la base de datos | ✅ | — | `review` |
| `SPRING_DATASOURCE_PASSWORD` | Password de la base de datos | ✅ | — | *(secret)* |
| `ORDER_SERVICE_BASE_URL` | Base URL de `order-service` (verificación de compra) | ❌ | `http://localhost:8080` | `lb://orderService` |
| `PRODUCT_SERVICE_BASE_URL` | Base URL de `product-service` (validación de producto) | ❌ | `http://localhost:8080` | `lb://productService` |
| `KAFKA_BOOTSTRAP_SERVERS` | Brokers Kafka (publica `review-events`, consume `product-events`) | ❌ | `localhost:9092` | `kafka:9092` |
| `EUREKA_URL` | URL del registro Eureka | ❌ | `http://localhost:8761/eureka` | `http://eureka:8761/eureka` |
| `OUTBOX_RELAY_POLL_INTERVAL_MS` | Intervalo del relay de outbox | ❌ | `1000` | `1000` |
| `LOGGING_LEVEL_ROOT` | Nivel de log (`INFO`, `DEBUG`) | ❌ | `INFO` | `INFO` |

*Registro:* `spring.application.name=reviewService` (Eureka).

### 5.2 Perfiles y overrides

El servicio no declara perfiles Spring propios: la variación por entorno se resuelve con variables de entorno y con los valores por defecto de `application.properties`. El seeder valida `seeder.allowed-profiles` (`dev,test,local`) y está deshabilitado por defecto (`SEEDER_ENABLED=false`). No se versionan archivos de perfil ni secretos.

---

## 6. Dependencias

### 6.1 Dependencias internas (otros microservicios)

| Servicio | Para qué | Protocolo | Fallback si cae | Crítica |
|---|---|---|---|---|
| `order-service` | Verificar que el cliente compró el producto (estado `PAID`/`SHIPPED`/`DELIVERED`) | HTTP/REST (`lb://orderService`) | Devolver `503` al crear reseña | ✅ Sí (solo `POST /api/reviews`) |
| `product-service` | Validar que el producto existe; recibir el evento de promedio actualizado | HTTP/REST + Kafka | `503` al crear si no responde; el evento se reintentara por outbox | ❌ No (lecturas de reseña siguen funcionando) |

### 6.2 Dependencias externas

| Dependencia | Tipo | Para qué | Crítica | Comportamiento si cae |
|---|---|---|---|---|
| PostgreSQL | Base de datos | Persistencia de reseñas, votos y promedios | ✅ Sí | `503`, readiness en `DOWN` |
| Kafka | Mensajería | Publicación de `review-events` (vía outbox transaccional) y consumo de `product-events` | ❌ No | El outbox retiene eventos y el relay los reintenta al volver |

### 6.3 Eventos publicados/consumidos

| Evento | Dirección | Trigger | Payload |
|---|---|---|---|
| `review-events` (`REVIEW_APPROVED`) | Publica | Creación de una reseña (publicación inmediata) o aprobación de una `pending` legacy | `{ reviewId, productId, rating, average, reviewCount }` |
| `review-events` (`REVIEW_STATUS_CHANGED`) | Publica | Baja de una reseña aprobada (`approved → rejected`) | `{ reviewId, productId, status, average, reviewCount }` |
| `product-events` (`PRODUCT_DELETED`) | Consume | Baja de producto en `product-service` | `{ productId }` → se descartan (o marcan) sus reseñas para no promediar productos inexistentes |

---

## 7. Casos de uso y flujos

| Caso de uso | Flujo | Endpoints / eventos |
|---|---|---|
| Consultar reseñas de un producto | Devuelve la página de reseñas `approved`, ordenadas por fecha descendente | `GET /api/reviews?productId=&page=&size=` |
| Consultar el resumen de calificaciones | Devuelve promedio, cantidad y distribución por estrella desde `product_ratings` | `GET /api/reviews/summary?productId=` |
| Crear una reseña | Valida producto, compra y unicidad; persiste la reseña en `approved`, recalcula el promedio y publica el evento | `POST /api/reviews` → `REVIEW_APPROVED` |
| Votar "reseña útil" | Registra un voto único por cliente y reseña; incrementa el contador del autor | `POST /api/reviews/{reviewId}/helpful` |
| Moderar reseñas | El administrador lista por estado, publica una `pending` legacy o da de baja una `approved` con motivo obligatorio | `GET /api/admin/reviews`, `PATCH /api/admin/reviews/{reviewId}/status` |
| Baja correctiva | `approved → rejected` con motivo; recalcula el promedio y notifica el cambio | `REVIEW_STATUS_CHANGED` |
| Producto eliminado | Descarta o marca las reseñas del producto para no promediar productos inexistentes | Evento `PRODUCT_DELETED` |

---

## 8. Seguridad

El servicio se ejecuta detrás del API Gateway y no valida JWT por sí mismo. El gateway valida la firma HS256 y el `iss` de Authorizer, aplica las reglas de rol y reenvía la identidad en `X-User-Id`, `X-User-Email`, `X-User-Roles` y `X-Correlation-Id`. La política por ruta está en la columna **Auth** de §2.

Controles aplicados:

- **Lectura pública acotada:** `GET /api/reviews` y `GET /api/reviews/summary` no requieren token y sólo exponen reseñas `approved`.
- **Escritura autenticada:** crear una reseña y votar exigen `X-User-Id`; el cliente sólo puede operar en su propio nombre.
- **Autorización administrativa:** `/api/admin/reviews/**` exige el rol `admin`, validado en el gateway.
- **Elegibilidad verificada en servidor:** la compra se valida contra `order-service`; no se confía en el `orderId` ni en el estado enviados por el cliente.
- **Datos sensibles:** no se exponen campos internos de moderación en las reseñas públicas; los logs no incluyen credenciales.
- **Secretos:** se inyectan por variables de entorno y no se versionan. Cada servicio usa credenciales dedicadas para su base.

---

## 9. Observabilidad

| Señal | Implementación |
|---|---|
| Health | `GET /actuator/health` con grupos `liveness` y `readiness`; `readiness` incluye `db` |
| Métricas | `GET /actuator/prometheus` y `/actuator/metrics`; tag `service=reviewService` |
| Métricas de seeder | `seeder.rows`, `seeder.runs`, `seeder.duration`, `seeder.last.success` |
| Trazas | Exportación OTLP (`OTLP_TRACING_ENDPOINT`); muestreo configurable (`TRACING_SAMPLING_PROBABILITY`, default `0.1`) |
| Logs | Salida estructurada `logstash` a consola; nivel por `LOGGING_LEVEL_ROOT` |
| Correlación | `X-Correlation-Id` aceptado y propagado en llamadas salientes a `order-service` y `product-service` |
| Outbox | Relay periódico (`outbox.relay.poll-interval-ms`) con reintentos de publicación |
| Apagado | `server.shutdown=graceful` con `spring.lifecycle.timeout-per-shutdown-phase=30s` |

---

## 10. Pruebas

| Nivel | Herramienta | Cobertura |
|---|---|---|
| Unitarias | JUnit 5 + Mockito | Reglas de reseña y moderación (`ReviewServiceTest`), clientes REST (`RestOrderClientTest`, `RestProductClientTest`), consumo de eventos (`ProductEventsConsumerTest`), outbox (`OutboxRelayTest`) y generación de datos (`ReviewDataGeneratorTest`) |
| Integración | Spring Boot Test + Testcontainers | API completa y persistencia (`ReviewApiIntegrationTest`), seeder (`DatabaseSeederIntegrationTest`, `SeederProfileGuardTest`) |

```powershell
Set-Location services/review-service
.\mvnw.cmd test
```

Las pruebas de integración requieren Docker (Testcontainers). Si el daemon no está disponible, la verificación se limita a compilación y pruebas unitarias.

---

## 11. Operación local

| Aspecto | Valor |
|---|---|
| Servicio en Compose | `review-service` |
| Puerto interno | `8080` (no se publica en el host) |
| Base de datos | `review` (cluster PostgreSQL compartido `latiendita`) |
| Dependencias de runtime | PostgreSQL, Kafka, Eureka, `order-service`, `product-service` |
| Ruta en el gateway | `/api/reviews/**` y `/api/admin/reviews/**` → `lb://reviewService` |

```powershell
docker compose -f runtime/docker/compose.yaml up -d review-service
docker compose -f runtime/docker/compose.yaml logs -f review-service
curl "http://localhost:8081/api/reviews/summary?productId=1"
```

Los seeds locales se habilitan con `SEEDER_ENABLED=true` y sólo se ejecutan en los perfiles `dev`, `test` o `local`.

---

## 12. Compatibilidad y evolución del contrato

- **Versionado:** las rutas se versionan por prefijo; los cambios incompatibles requieren una ruta nueva.
- **Cambios aditivos:** agregar campos opcionales a request o response no rompe consumidores; los clientes ignoran campos desconocidos.
- **Estados de moderación:** `approved` es el estado de publicación vigente; `pending` se mantiene por compatibilidad con datos previos y `rejected` es terminal.
- **Eventos:** los payloads de `review-events` evolucionan de forma aditiva; los consumidores toleran campos nuevos y descartan mensajes malformados.
- **Errores:** `ProblemDetail` y los códigos documentados son parte del contrato.
- **Persistencia:** el esquema se mantiene con `ddl-auto=update`; todo cambio de columna debe ser retrocompatible.
- **Deprecación:** un campo o endpoint obsoleto se mantiene al menos un ciclo de release y se anuncia en esta sección antes de retirarse.

---

## 13. Referencias

- [`services/review-service/src/main/resources/application.properties`](../../services/review-service/src/main/resources/application.properties): configuración del servicio.
- [`services/gateway/src/main/java/com/latiendita/gateway/security/SecurityConfig.java`](../../services/gateway/src/main/java/com/latiendita/gateway/security/SecurityConfig.java): política de autorización del borde.
- [`services/gateway/src/main/resources/application.properties`](../../services/gateway/src/main/resources/application.properties): rutas del gateway.
- [`runtime/docker/compose.yaml`](../../runtime/docker/compose.yaml): definición del runtime local.
- [`docs/microservicios/`](.): documentación del resto de los servicios.
