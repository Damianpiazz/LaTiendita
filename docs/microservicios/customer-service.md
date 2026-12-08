# Microservicio: `customer-service`


## 1. Responsabilidad

Gestiona el **perfil del cliente** de la plataforma: alta del registro de cliente a partir de la identidad emitida por Authorizer, datos de contacto, preferencias de newsletter con consentimiento, la **wishlist (favoritos)** del cliente y la vista de consulta del panel de **Admin Clientes**. Es la única fuente de verdad sobre los datos de negocio del cliente (identidad, contacto, estado, actividad y wishlist); otros servicios la consultan, pero nunca almacenan copias de esta información.

**Lo que NO le pertenece** (para evitar solapamientos):

- **Credenciales, contraseñas y recuperación de acceso**: las resuelve **Authorizer** (servicio externo de autenticación, validado por el gateway con JWT HS256/issuer). Este servicio nunca recibe, almacena ni valida contraseñas ni hashes: su clave de identidad es el claim `sub` de Authorizer, propagado en el header `X-User-Id`.
- **Pedidos**: `order-service`.
- **Reseñas**: `review-service`.
- **Direcciones de entrega**: `shipment-service` (`delivery_addresses` es la única fuente de verdad; este servicio no almacena ni expone direcciones).
- **Catálogo y stock**: `product-service`. Este servicio sólo guarda el `productId` y consulta el catálogo para mostrar nombre, precio, imagen y disponibilidad.

---

## 2. Endpoints

Todas las rutas son relativas a la raíz del servicio (ej. `http://customerService:8080`).

> **Estado:** el servicio ya está integrado al gateway. `GET /api/customers` conserva su contrato histórico y se agregó el prefijo `/api/customers/admin/**` para Admin Clientes. Los agregados de pedidos son calculados por `order-service`; este servicio sólo compone los DTOs de respuesta.

La identidad llega propagada por el gateway en los headers `X-User-Id` (claim `sub`), `X-User-Email` y `X-User-Roles`; toda petición incluye además `X-Correlation-Id`.

| Método | Ruta | Descripción | Request | Response | Auth |
|---|---|---|---|---|---|
| `GET` | `/actuator/health` | Estado del servicio y de sus dependencias críticas | — | `200` `{ status }` | No |
| `POST` | `/api/customers` | Alta idempotente del perfil en el primer login (clave = `X-User-Id`); crea el registro si no existe | `CreateCustomerRequest` | `201`/`200` CustomerDto | Sí (cliente) |
| `GET` | `/api/customers/me` | Obtiene el perfil del cliente autenticado | — | `200` CustomerDto | Sí (cliente) |
| `PATCH` | `/api/customers/me` | Actualiza datos de contacto (nombre, apellido, teléfono) | `UpdateCustomerRequest` | `200` CustomerDto | Sí (cliente) |
| `GET` | `/api/customers` | Listado histórico de clientes (paginado; filtros por nombre, email y estado); contrato sin cambios | — (query params) | `200` `Page<CustomerSummaryDto>` | Sí (admin) |
| `GET` | `/api/customers/admin` | Listado de Admin Clientes con `name`, `email`, `phone`, `status`, `segment`, `sort`, `page` y `size` | — (query params) | `200` `Page<AdminCustomerResponse>` | Sí (admin) |
| `GET` | `/api/customers/admin/summary` | KPIs del panel con los mismos filtros que el listado (incluye `phone`) | — (query params) | `200` `AdminCustomerSummaryResponse` | Sí (admin) |
| `GET` | `/api/customers/admin/export.csv` | Exportación CSV con el mismo filtrado y orden (incluye `phone`) | — (query params) | `200` `text/csv` | Sí (admin) |
| `GET` | `/api/customers/{id}` | Detalle de un cliente para Admin Clientes (datos, estado y actividad) | — | `200` CustomerDto | Sí (admin) |
| `PUT` | `/api/customers/me/newsletter` | Suscribe o da de baja de la newsletter, registrando el consentimiento | `NewsletterRequest` | `200` NewsletterDto | Sí (cliente) |
| `GET` | `/api/customers/me/wishlist` | Lista los productos guardados por el cliente autenticado, ordenados por `created_at DESC, product_id DESC` (sin paginación, tope 200) | — | `200` `WishlistResponse` | Sí (cliente) |
| `POST` | `/api/customers/me/wishlist` | Guarda un producto de forma idempotente; responde `201` si lo crea y `200` si ya existía | `WishlistItemRequest` `{ productId }` | `201`/`200` `WishlistItemDto` | Sí (cliente) |
| `DELETE` | `/api/customers/me/wishlist/{productId}` | Quita un producto de la wishlist; idempotente y acotado a `X-User-Id` | — | `204` | Sí (cliente) |

*Nota de integración:* el gateway enruta `/api/customers/**` a `customerService` y exige `hasRole("admin")` para `/api/customers` y `/api/customers/admin/**`. Las reglas `authenticated()` de `/api/customers/me`, `/api/customers/me/newsletter` y `/api/customers/me/wishlist/**` se evalúan **antes** de las reglas admin, por lo que `/me/wishlist` nunca cae en `/api/customers/*`. Las llamadas internas a `/api/orders/admin/**` reenvían únicamente los headers de identidad inyectados por el gateway (`X-User-Id`, `X-User-Email`, `X-User-Roles`), nunca datos del body ni otros headers.

### 2.2 Reglas de Wishlist

- **Identidad:** `customer_sub` se toma exclusivamente de `X-User-Id`; el `productId` del body nunca identifica al usuario.
- **Unicidad:** `UNIQUE (customer_sub, product_id)`; un mismo `productId` puede estar en la wishlist de varios clientes.
- **Idempotencia:** `POST` devuelve la fila existente con `200` si ya estaba guardada; `DELETE` responde `204` aunque la fila no existiera.
- **Disponibilidad:** se resuelve consultando `GET /api/products/{productId}` en `product-service`:
  - `quantity > 0` (y `published` distinto de `false` si viniera) ⇒ `AVAILABLE`.
  - resuelto sin stock ⇒ `OUT_OF_STOCK`.
  - 404 o `product-service` caído ⇒ `UNKNOWN`.
- **UI:** `OUT_OF_STOCK` y `UNKNOWN` no permiten agregar al carrito; la fila sigue visible y removible. `Sin stock` nunca se agrega automáticamente desde la wishlist.
- **Degradación:** si `product-service` está caído, `GET` devuelve los ítems con `availability = UNKNOWN` y nombre de reemplazo `Producto #<id>`; `POST` igual guarda la fila (degradado) y responde `201`. Si `product-service` responde `404`, el `POST` devuelve `404 Product not found` y no guarda. `DELETE` no depende de `product-service`.

### 2.1 Reglas de Admin Clientes

- `segment`: `sin-compras` si `orderCount == 0`; si no, `recurrente` si `orderCount >= 2`; si no, `nueva` si `createdAt` está en los últimos 30 días; si no, `activa` para `ACTIVE` o `inactiva` para `SUSPENDED`. `sin-compras` se evalúa primero y se mantiene distinto de `SUSPENDED`: el panel muestra `Inactiva` para suspendidos, pero el filtro `Sin compras` usa su propio segmento. En JSON se serializa en minúsculas.
- `phone`: filtro dedicado sobre `CustomerEntity.phone` con el mismo patrón `LIKE` recortado y en minúsculas que `email`; `/summary` y `/export.csv` aceptan el mismo `phone`. El parámetro `name` es de búsqueda libre y coincide con `firstName`, `lastName`, `email` o `phone`. Cuando `name`, `email` y `phone` reciben el mismo término —como hace el único cuadro de búsqueda del panel— se trata como una sola búsqueda libre (OR) y no como tres filtros AND; valores distintos en `email` o `phone` conservan su significado estrecho.
- `orderCount`, `totalSpent` y `lastPurchaseAt` llegan de `GET /api/orders/admin/customers/stats`; los pedidos `CANCELLED` quedan excluidos. Un cliente sin pedidos no cancelados recibe ceros y `lastPurchaseAt = null`.
- `summary` sin filtros toma `recurring` y `averageTicket` de `GET /api/orders/admin/customers/summary`. Con cualquier filtro, ambos se recalculan a partir de las estadísticas de los clientes filtrados. `averageTicket` = total gastado / cantidad de clientes con al menos un pedido.
- Si `order-service` no responde, el cliente HTTP registra `warn` y degrada a listas vacías o ceros; nunca inventa pedidos ni modifica los datos del cliente.

---

## 3. Errores

Formato de respuesta de error: **ProblemDetail (RFC 7807)**, emitido por `GlobalExceptionHandler` (mismo formato en todos los servicios):

```json
{
  "type": "about:blank",
  "title": "Customer not found",
  "status": 404,
  "detail": "Customer with id 42 not found"
}
```

| Código | Error | Cuándo ocurre | Ejemplo de mensaje |
|---|---|---|---|
| `400` | Bad Request | Validación de campos falla | `Email must be valid` |
| `401` | Unauthorized | Token ausente o inválido | `Missing Authorization header` |
| `403` | Forbidden | Usuario sin permiso sobre el recurso | `Cannot access addresses of another customer` |
| `404` | Not Found | Recurso inexistente | `Customer with id 42 not found` |
| `409` | Conflict | Regla de negocio violada (duplicado) | `Email already registered` |
| `422` | Unprocessable | Entidad válida pero no procesable | `Newsletter requires a consent timestamp` |
| `500` | Internal Error | Fallo inesperado | `Unexpected error` |
| `503` | Service Unavailable | Dependencia externa caída (PostgreSQL) | `Database is not available` |

---

## 4. Modelo de datos (Entidad)

### 4.1 Entidades

#### `<Customer>` → tabla `customers`

| Campo | Tipo | PK | Nullable | Unique | Descripción |
|---|---|---|---|---|---|
| `id` | `UUID` | ✅ | ❌ | ✅ | Identificador único |
| `authorizer_sub` | `varchar(255)` | ❌ | ❌ | ✅ | Claim `sub` de Authorizer (llega en `X-User-Id`); clave de identidad, nunca una password |
| `email` | `varchar(255)` | ❌ | ❌ | ✅ | Correo del cliente (llega en `X-User-Email`) |
| `first_name` | `varchar(80)` | ❌ | ❌ | ❌ | Nombre |
| `last_name` | `varchar(80)` | ❌ | ❌ | ❌ | Apellido |
| `phone` | `varchar(30)` | ❌ | ✅ | ❌ | Teléfono de contacto |
| `status` | `varchar(20)` | ❌ | ❌ | ❌ | Estado (`ACTIVE`, `SUSPENDED`) |
| `newsletter_opt_in` | `boolean` | ❌ | ❌ | ❌ | Suscripción a la newsletter (consentimiento explícito) |
| `newsletter_consent_at` | `timestamptz` | ❌ | ✅ | ❌ | Fecha del consentimiento (requerido si `newsletter_opt_in = true`) |
| `last_login_at` | `timestamptz` | ❌ | ✅ | ❌ | Última actividad conocida (primer login / actualización de perfil) |
| `created_at` | `timestamptz` | ❌ | ❌ | ❌ | Fecha de creación (auditoría) |
| `updated_at` | `timestamptz` | ❌ | ❌ | ❌ | Fecha de modificación (auditoría) |
| `deleted_at` | `timestamptz` | ❌ | ✅ | ❌ | Borrado lógico (marca de baja) |

#### `<WishlistItem>` → tabla `wishlist_items`

| Campo | Tipo | PK | Nullable | Unique | Descripción |
|---|---|---|---|---|---|
| `id` | `UUID` | ✅ | ❌ | ✅ | Identificador único |
| `customer_sub` | `varchar(255)` | ❌ | ❌ | ✅ (con `product_id`) | Claim `sub` de Authorizer (`X-User-Id`) |
| `product_id` | `bigint` | ❌ | ❌ | ✅ (con `customer_sub`) | Producto guardado; referencia lógica a `product-service` sin FK |
| `created_at` | `timestamptz` | ❌ | ❌ | ❌ | Fecha en que se guardó (define el orden de la lista) |

Sin FK a `customers`: la identidad pertenece a Authorizer y el perfil puede recrearse sin perder la wishlist.

### 4.2 Relaciones

| Relación | Tipo | Descripción |
|---|---|---|
| `Customer` 1 → N `Order` | Uno-a-muchos | Un cliente puede tener muchos pedidos (reside en `order-service`; referencia cruzada por `id`/`authorizer_sub`, sin FK) |
| `Customer` 1 → N `Review` | Uno-a-muchos | Un cliente puede publicar muchas reseñas (reside en `review-service`, sin FK) |
| `Customer` 1 → N `WishlistItem` | Uno-a-muchos | Un cliente puede guardar muchos productos (misma base de `customer-service`, referencia lógica por `authorizer_sub`) |

### 4.3 Reglas de negocio

| Regla | Detalle |
|---|---|
| Identidad | La clave del perfil es el `sub` de Authorizer (`authorizer_sub`); este servicio nunca recibe ni almacena contraseñas ni hashes |
| Unicidad | `authorizer_sub` y `email` no pueden repetirse |
| Borrado | Borrado lógico (`deleted_at`); se conserva el historial referenciado por pedidos y reseñas |
| Newsletter | La suscripción exige consentimiento explícito con `newsletter_consent_at`; la baja es inmediata y no requiere consentimiento |
| Invariantes | `created_at <= updated_at`; si `newsletter_opt_in = true` entonces `newsletter_consent_at` no puede ser nulo |

### 4.4 DTOs (contratos de API)

> Los campos se derivan de la entidad de §4.1 y del contrato de Admin Clientes (§2.1). Sin direcciones: viven en `shipment-service` (`delivery_addresses`).

| DTO | Uso | Campos | Origen / nota |
|---|---|---|---|
| `CustomerDto` | `POST /api/customers`, `GET /api/customers/me`, `GET /api/customers/{id}` | `id`, `authorizerSub`, `email`, `firstName`, `lastName`, `phone`, `status`, `newsletterOptIn`, `newsletterConsentAt`, `lastLoginAt`, `createdAt`, `updatedAt` | De `Customer`; se omite `deletedAt` (borrado lógico interno) |
| `CustomerSummaryDto` | `GET /api/customers` (listado histórico) | `id`, `firstName`, `lastName`, `email`, `status`, `lastLoginAt` | Proyección reducida; contrato intacto, filtros por nombre, email y estado (§2) |
| `AdminCustomerResponse` | `GET /api/customers/admin` | `customerId`, `firstName`, `lastName`, `email`, `phone`, `status`, `createdAt`, `lastLoginAt`, `orderCount`, `totalSpent`, `lastPurchaseAt`, `segment` | Fusión del cliente con los agregados de `order-service`; `segment` en minúsculas (§2.1) |
| `AdminCustomerSummaryResponse` | `GET /api/customers/admin/summary` | `totalCustomers`, `newThisMonth`, `recurring`, `averageTicket` | KPIs con los mismos filtros que el listado (§2.1) |
| `CustomerOrderStats` / `CustomerOrderSummary` | DTO internos del `OrderClient` | `customerId`, `orderCount`, `totalSpent`, `lastPurchaseAt` / `recurringCustomers`, `averageTicket` | Espejo de los agregados de `order-service`; nunca se construyen con datos mock |
| `CreateCustomerRequest` | `POST /api/customers` | `authorizerSub`, `email`, `firstName`, `lastName`, `phone` | `authorizerSub` se toma del header `X-User-Id`; alta idempotente en el primer login |
| `UpdateCustomerRequest` | `PATCH /api/customers/me` | `firstName`, `lastName`, `phone` | Datos de contacto (§2) |
| `NewsletterRequest` | `PUT /api/customers/me/newsletter` | `newsletterOptIn` | El alta exige consentimiento explícito; la baja es inmediata (§4.3) |
| `NewsletterDto` | `PUT /api/customers/me/newsletter` | `newsletterOptIn`, `newsletterConsentAt` | De `Customer` |
| `WishlistItemRequest` | `POST /api/customers/me/wishlist` | `productId` | `@NotNull @Positive`; la identidad no viaja en el body |
| `WishlistItemDto` | `GET/POST /api/customers/me/wishlist` | `productId`, `name`, `slug`, `sku`, `price`, `imageUrl`, `availability`, `addedAt` | `name` cae en `Producto #<id>` si `product-service` no resuelve; `slug`/`sku`/`price`/`imageUrl` son nullable; `availability ∈ {AVAILABLE, OUT_OF_STOCK, UNKNOWN}` (§2.2) |
| `WishlistResponse` | `GET /api/customers/me/wishlist` | `items` | Sin `total` ni paginación; orden fijo por `created_at DESC, product_id DESC` |

---

## 5. Configuración

### 5.1 Variables de entorno

No hay `JWT_SECRET`: el gateway valida el JWT (firma HS256 e issuer de Authorizer) y propaga la identidad en headers; el servicio sólo lee `X-User-Id`, `X-User-Email`, `X-User-Roles` y `X-Correlation-Id`.

| Variable | Descripción | Requerida | Default | Ejemplo |
|---|---|---|---|---|
| `SERVER_PORT` | Puerto HTTP del servicio | ❌ | `8080` | `8080` |
| `SPRING_DATASOURCE_URL` | JDBC URL de PostgreSQL | ✅ | — | `jdbc:postgresql://db:5432/customer` |
| `SPRING_DATASOURCE_USERNAME` | Usuario de la base de datos | ✅ | — | `customer` |
| `SPRING_DATASOURCE_PASSWORD` | Password de la base de datos | ✅ | — | *(secret)* |
| `ORDER_SERVICE_BASE_URL` | Base URL de `order-service` (actividad en Admin Clientes) | ❌ | `http://localhost:8080` | `lb://orderService` |
| `PRODUCT_SERVICE_BASE_URL` | Base URL de `product-service` (nombre, precio, imagen y disponibilidad de la wishlist) | ❌ | `http://localhost:8080` | `lb://productService` |
| `KAFKA_BOOTSTRAP_SERVERS` | Brokers Kafka (consumo de `user-events`) | ❌ | `localhost:9092` | `kafka:9092` |
| `EUREKA_URL` | URL del registro Eureka | ❌ | `http://localhost:8761/eureka` | `http://eureka:8761/eureka` |
| `EUREKA_ENABLED` | Habilita el registro en Eureka | ❌ | `true` | `true` |
| `LOGGING_LEVEL_ROOT` | Nivel de log (`INFO`, `DEBUG`) | ❌ | `INFO` | `INFO` |

*Registro:* `spring.application.name=customerService` (Eureka).

### 5.2 Perfiles y overrides

El servicio no declara perfiles Spring propios: la variación por entorno se resuelve con variables de entorno y con los valores por defecto de `application.properties`. El seeder valida `seeder.allowed-profiles` (`dev,test,local`) y está deshabilitado por defecto (`SEEDER_ENABLED=false`). No se versionan archivos de perfil ni secretos.

---

## 6. Dependencias

### 6.1 Dependencias internas (otros microservicios)

| Servicio | Para qué | Protocolo | Fallback si cae | Crítica |
|---|---|---|---|---|
| `gateway` | Enruta `/api/customers/**`, valida el JWT, inyecta `X-User-Id`/`X-User-Email`/`X-User-Roles` y propaga `X-Correlation-Id` | HTTP/REST (upstream; este servicio no lo llama) | El servicio no está expuesto fuera del gateway | ✅ Sí |
| `order-service` | Agregados reales para Admin Clientes: `/api/orders/admin/customers/stats` y `/api/orders/admin/customers/summary` | HTTP/REST (`ORDER_SERVICE_BASE_URL`, por defecto `http://localhost:8080`) | Ceros y listas vacías con log `warn`; nunca se inventan pedidos | ❌ No |
| `product-service` | Datos de catálogo de la wishlist: `GET /api/products/{productId}` | HTTP/REST (`PRODUCT_SERVICE_BASE_URL`, por defecto `http://localhost:8080`) | `GET` degrada a `UNKNOWN`; `POST` guarda degradado; `DELETE` no depende de él | ❌ No |

### 6.2 Dependencias externas

| Dependencia | Tipo | Para qué | Crítica | Comportamiento si cae |
|---|---|---|---|---|
| PostgreSQL | Base de datos | Persistencia principal | ✅ Sí | `503`, readiness en `DOWN` |
| Authorizer | Terceros (IdP) | Emite el JWT que el gateway valida (firma/issuer) y publica `user-events` con el registro de usuarios | ✅ Sí (altas) | Siguen atendiendo las peticiones con JWT vigentes; no se crean perfiles nuevos hasta que vuelva |
| Kafka | Mensajería | Consumo de `user-events` (alta de perfil) | ❌ No | El alta se resuelve con `POST /api/customers` en el primer login |
| Eureka | Registro de servicios | Descubrimiento para el gateway (`spring.application.name=customerService`) | ❌ No | `EUREKA_ENABLED=false` para operar sin registro |

### 6.3 Eventos publicados/consumidos

| Evento | Dirección | Trigger | Payload |
|---|---|---|---|
| `USER_REGISTERED` | Consume (topic `user-events`, grupo `customer-service`) | Registro de usuario en Authorizer → crea el perfil de cliente | `{ sub, email, firstName, lastName, occurredAt }` |
| `CUSTOMER_CREATED` | Publica (topic `customer-events`, vía outbox) | Alta del perfil de cliente (primer login) | `{ id, sub, email, occurredAt }` |

> Si Authorizer no publica `user-events`, el alta se resuelve con el endpoint idempotente `POST /api/customers` (§2); ambos caminos son idempotentes.

---

## 7. Casos de uso y flujos

| Caso de uso | Flujo | Endpoints / eventos |
|---|---|---|
| Alta del perfil | En el primer login se crea el perfil de forma idempotente con clave `X-User-Id`; si ya existe, devuelve el existente | `POST /api/customers` → `CUSTOMER_CREATED` |
| Alta desde Authorizer | `USER_REGISTERED` crea el perfil cuando Authorizer publica el evento; el camino es idempotente respecto de la API | Evento `USER_REGISTERED` |
| Consultar el perfil | Devuelve los datos del cliente autenticado | `GET /api/customers/me` |
| Actualizar datos de contacto | Actualiza nombre, apellido y teléfono | `PATCH /api/customers/me` |
| Gestionar la newsletter | Suscribe con consentimiento explícito o da de baja de inmediato | `PUT /api/customers/me/newsletter` |
| Panel de clientes | Listado con filtros por nombre, email, teléfono, estado y segmento, con KPIs y exportación CSV | `GET /api/customers/admin`, `/admin/summary`, `/admin/export.csv` |
| Detalle de cliente | Devuelve datos, estado y actividad del cliente para el panel | `GET /api/customers/{id}` |
| Gestionar la wishlist | Listar productos guardados, guardar uno (idempotente) y quitarlo; la disponibilidad se resuelve contra `product-service` | `GET/POST/DELETE /api/customers/me/wishlist` |
| Clientes sin pedidos o con `order-service` caído | Los agregados de pedidos degradan a ceros y listas vacías con log `warn`; nunca se inventan pedidos | Integración con `order-service` |

---

## 8. Seguridad

El servicio se ejecuta detrás del API Gateway y no valida JWT por sí mismo. El gateway valida la firma HS256 y el `iss` de Authorizer, aplica las reglas de rol y reenvía la identidad en `X-User-Id`, `X-User-Email`, `X-User-Roles` y `X-Correlation-Id`.

Controles aplicados:

- **Identidad obligatoria:** el perfil se resuelve por el `sub` de Authorizer (`X-User-Id`); no se acepta un identificador de usuario del body.
- **Propiedad del perfil:** `GET`/`PATCH /api/customers/me` y la newsletter operan únicamente sobre el cliente autenticado.
- **Propiedad de la wishlist:** `GET/POST/DELETE /api/customers/me/wishlist` operan únicamente sobre `X-User-Id`; el gateway exige `authenticated()` y las reglas van antes que las admin.
- **Autorización administrativa:** `GET /api/customers`, `/api/customers/admin/**` y `GET /api/customers/{id}` exigen el rol `admin`, validado en el gateway.
- **Sin credenciales:** el servicio nunca recibe, almacena ni valida contraseñas ni hashes; esa responsabilidad pertenece a Authorizer.
- **Datos sensibles:** no se exponen direcciones (viven en `shipment-service`) ni campos internos como `deletedAt`.
- **Secretos:** las credenciales de base y de mensajería se inyectan por variables de entorno y no se versionan.

---

## 9. Observabilidad

| Señal | Implementación |
|---|---|
| Health | `GET /actuator/health` con grupos `liveness` y `readiness`; `readiness` incluye `db` |
| Métricas | `GET /actuator/prometheus` y `/actuator/metrics`; tag `service=customerService` |
| Trazas | Exportación OTLP (`OTLP_TRACING_ENDPOINT`); muestreo configurable (`TRACING_SAMPLING_PROBABILITY`, default `0.1`) |
| Logs | Salida estructurada `logstash` a consola; nivel por `LOGGING_LEVEL_ROOT` |
| Correlación | `X-Correlation-Id` aceptado y propagado en llamadas salientes a `order-service` |
| Degradación | Si `order-service` no responde, se registra `warn` y los agregados se resuelven con ceros o listas vacías |
| Degradación wishlist | Si `product-service` no responde, se registra `warn` y la wishlist se sirve con `availability = UNKNOWN` |
| Outbox | `customer-events` se publica vía outbox con relay y reintentos |
| Apagado | `server.shutdown=graceful` con `spring.lifecycle.timeout-per-shutdown-phase=30s` |

---

## 10. Pruebas

| Nivel | Herramienta | Cobertura |
|---|---|---|
| Unitarias | JUnit 5 + Mockito | Reglas del perfil (`CustomerServiceTest`), newsletter (`NewsletterSubscriptionServiceTest`), panel y CSV (`AdminCustomerServiceTest`, `AdminCustomerControllerTest`), consumo de `USER_REGISTERED` (`UserRegisteredConsumerTest`), cliente de pedidos (`RestOrderClientTest`), wishlist (`WishlistServiceTest`, `WishlistControllerTest`, `RestWishlistProductClientTest`), outbox (`OutboxRelayTest`) y generación de datos (`CustomerDataGeneratorTest`) |
| Integración | Spring Boot Test + Testcontainers | API completa (`CustomerApiIntegrationTest`), wishlist y degradación (`WishlistApiIntegrationTest`), seeder (`DatabaseSeederIntegrationTest`, `SeederProfileGuardTest`) |

```powershell
Set-Location services/customer-service
.\mvnw.cmd test
```

Las pruebas de integración requieren Docker (Testcontainers). Si el daemon no está disponible, la verificación se limita a compilación y pruebas unitarias.

---

## 11. Operación local

| Aspecto | Valor |
|---|---|
| Servicio en Compose | `customer-service` |
| Puerto interno | `8080` (no se publica en el host) |
| Base de datos | `customer` (cluster PostgreSQL compartido `latiendita`) |
| Dependencias de runtime | PostgreSQL, Kafka, Eureka, `order-service` |
| Ruta en el gateway | `/api/customers/**` → `lb://customerService` |

```powershell
docker compose -f runtime/docker/compose.yaml up -d customer-service
docker compose -f runtime/docker/compose.yaml logs -f customer-service
curl http://localhost:8081/api/customers/me -H "Authorization: Bearer <token>"
```

El alta del perfil puede ocurrir por `POST /api/customers` o por el evento `USER_REGISTERED` de Authorizer; ambos caminos son idempotentes. Los seeds locales se habilitan con `SEEDER_ENABLED=true` y sólo se ejecutan en los perfiles `dev`, `test` o `local`.

---

## 12. Compatibilidad y evolución del contrato

- **Versionado:** las rutas se versionan por prefijo; los cambios incompatibles requieren una ruta nueva.
- **Contrato histórico:** `GET /api/customers` y `CustomerSummaryDto` se conservan sin cambios; `/api/customers/admin/**` es aditivo.
- **Segmentos:** `segment` es derivado y puede evolucionar; los clientes deben tolerar valores nuevos.
- **Agregados de pedidos:** `orderCount`, `totalSpent` y `lastPurchaseAt` provienen de `order-service`; si cambia su contrato, se adapta este servicio sin alterar el DTO expuesto.
- **Eventos:** los payloads de `customer-events` y `user-events` evolucionan de forma aditiva.
- **Errores:** `ProblemDetail` y los códigos documentados son parte del contrato.
- **Persistencia:** el esquema se mantiene con `ddl-auto=update`; todo cambio de columna debe ser retrocompatible.
- **Deprecación:** un campo o endpoint obsoleto se mantiene al menos un ciclo de release y se anuncia en esta sección antes de retirarse.

---

## 13. Referencias

- [`services/customer-service/src/main/resources/application.properties`](../../services/customer-service/src/main/resources/application.properties): configuración del servicio.
- [`services/gateway/src/main/java/com/latiendita/gateway/security/SecurityConfig.java`](../../services/gateway/src/main/java/com/latiendita/gateway/security/SecurityConfig.java): política de autorización del borde.
- [`runtime/docker/compose.yaml`](../../runtime/docker/compose.yaml): definición del runtime local.
- [`runtime/docker/.env.example`](../../runtime/docker/.env.example): variables de entorno de referencia.
- [`docs/microservicios/`](.): documentación del resto de los servicios.
