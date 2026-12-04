# Microservicio: `offer-service`


## 1. Responsabilidad

Define y publica las **promociones y beneficios** de la plataforma: descuentos por producto, categoría o pedido con sus vigencias, las reglas de los beneficios mostrados en la UI (tarjetas "Benefits") y la **evaluación de ofertas** que `product-service` y `order-service` consultan para aplicar precios promocionados y totales. Es la única fuente de verdad sobre qué promociones están vigentes y cómo se evalúan; los demás servicios consultan su evaluación pero no duplican las reglas.

**Límites:**

- **No aplica descuentos ni calcula precios**: `product-service` muestra el precio base y `order-service` calcula el total del pedido. Este servicio solo decide *qué* promoción aplica y con qué descuento.
- **No calcula ni cobra envío**: el cálculo de costos de envío (zona, peso, transportista) y su aplicación al pedido pertenecen a `shipment-service`. No hay modalidad de envío gratis: no existen promociones `FREE_SHIPPING` ni umbrales de subtotal para bonificar el envío.
- **Credenciales y usuarios**: Authorizer. **Pedidos**: `order-service`. **Productos y categorías**: `product-service`. **Reseñas**: `review-service`.

---

## 2. Endpoints

Todas las rutas son relativas a la raíz del servicio (ej. `http://offerService:8080`).

> **Contrato implementado.** El servicio persiste promociones, beneficios y usos de cupón en PostgreSQL, evalúa ofertas en memoria a partir del request, publica `PROMOTION_CHANGED` vía outbox y registra el uso de cupones a partir de `ORDER_CREATED`.

La identidad llega propagada por el gateway en los headers `X-User-Id` (claim `sub`), `X-User-Email` y `X-User-Roles`; toda petición incluye además `X-Correlation-Id`.

| Método | Ruta | Descripción | Request | Response | Auth |
|---|---|---|---|---|---|
| `GET` | `/actuator/health` | Estado del servicio y de sus dependencias críticas (`readiness` incluye `db`) | — | `200` `{ status }` | No |
| `GET` | `/api/benefits` | Beneficios activos que alimentan las tarjetas del sitio | — | `200` `List<BenefitDto>` | Sí |
| `GET` | `/api/promotions/active` | Promociones vigentes (precios promocionados y destacados) | — | `200` `List<PromotionDto>` | Sí |
| `POST` | `/api/promotions/evaluate` | Evalúa qué promociones aplican a un carrito o pedido | `EvaluateRequest` | `200` EvaluationDto | Sí |
| `GET` | `/api/coupons/{code}` | Valida un cupón (existencia, vigencia y usos) | — | `200` CouponDto | Sí |
| `GET` | `/api/admin/promotions` | Listado de promociones para el panel admin | — (query params) | `200` `Page<PromotionDto>` | Sí (admin) |
| `POST` | `/api/admin/promotions` | Crea una promoción | `CreatePromotionRequest` | `201` PromotionDto | Sí (admin) |
| `PUT` | `/api/admin/promotions/{id}` | Actualiza una promoción | `UpdatePromotionRequest` | `200` PromotionDto | Sí (admin) |
| `DELETE` | `/api/admin/promotions/{id}` | Desactiva o elimina una promoción | — | `204` | Sí (admin) |

El gateway expone `/api/promotions/**`, `/api/benefits/**`, `/api/coupons/**` y `/api/admin/promotions/**` hacia `lb://offerService`. Las rutas de administración exigen `hasRole("admin")`; el resto exige autenticación.

---

## 3. Errores

Formato de respuesta de error: **ProblemDetail (RFC 7807)**, emitido por `GlobalExceptionHandler` (mismo formato en todos los servicios):

```json
{
  "type": "about:blank",
  "title": "Promotion not found",
  "status": 404,
  "detail": "Promotion with id 42 not found"
}
```

| Código | Error | Cuándo ocurre | Ejemplo de mensaje |
|---|---|---|---|
| `400` | Bad Request | Validación de campos falla | `discountValue must be greater than zero` |
| `401` | Unauthorized | Token ausente o inválido | `Missing Authorization header` |
| `403` | Forbidden | Usuario sin permiso sobre el recurso | `Requires admin role` |
| `404` | Not Found | Recurso inexistente | `Promotion with id 42 not found` |
| `409` | Conflict | Regla de negocio violada (duplicado) | `Promotion code SAVE10 already exists` |
| `422` | Unprocessable | Entidad válida pero no procesable | `Start date must be before end date` |
| `500` | Internal Error | Fallo inesperado | `Unexpected error` |
| `503` | Service Unavailable | Dependencia externa caída | `Product service is not available` |

---

## 4. Modelo de datos (Entidad)

### 4.1 Entidades

#### `<Promotion>` → tabla `promotions`

| Campo | Tipo | PK | Nullable | Unique | Descripción |
|---|---|---|---|---|---|
| `id` | `UUID` | ✅ | ❌ | ✅ | Identificador único |
| `code` | `varchar(50)` | ❌ | ✅ | ✅ | Código del cupón; nulo en promociones automáticas (sin canje) |
| `name` | `varchar(120)` | ❌ | ❌ | ❌ | Nombre visible de la promoción |
| `type` | `varchar(30)` | ❌ | ❌ | ❌ | `PERCENTAGE`, `FIXED_AMOUNT`, `FEATURED` |
| `scope` | `varchar(20)` | ❌ | ❌ | ❌ | `PRODUCT`, `CATEGORY`, `ORDER` |
| `product_id` | `bigint` | ❌ | ✅ | ❌ | Referencia al producto en `product-service` (sin FK cross-service) |
| `category_id` | `bigint` | ❌ | ✅ | ❌ | Referencia a la categoría en `product-service` (sin FK cross-service) |
| `discount_value` | `numeric(12,2)` | ❌ | ✅ | ❌ | Porcentaje o monto fijo según `type` |
| `min_subtotal` | `numeric(12,2)` | ❌ | ✅ | ❌ | Subtotal mínimo para que aplique la promoción |
| `starts_at` | `timestamptz` | ❌ | ❌ | ❌ | Inicio de vigencia |
| `ends_at` | `timestamptz` | ❌ | ✅ | ❌ | Fin de vigencia; nulo = sin fecha de fin |
| `priority` | `int` | ❌ | ❌ | ❌ | Prioridad de aplicación (gana la mayor) |
| `stackable` | `boolean` | ❌ | ❌ | ❌ | Se puede combinar con otras promociones |
| `active` | `boolean` | ❌ | ❌ | ❌ | Promoción habilitada |
| `created_at` | `timestamptz` | ❌ | ❌ | ❌ | Fecha de creación (auditoría) |
| `updated_at` | `timestamptz` | ❌ | ❌ | ❌ | Fecha de modificación (auditoría) |

#### `<Benefit>` → tabla `benefits`

| Campo | Tipo | PK | Nullable | Unique | Descripción |
|---|---|---|---|---|---|
| `id` | `UUID` | ✅ | ❌ | ✅ | Identificador único |
| `code` | `varchar(50)` | ❌ | ❌ | ✅ | Identificador estable (`SECURE_PAYMENTS`, `RETURNS`, `SUPPORT`) |
| `title` | `varchar(120)` | ❌ | ❌ | ❌ | Título de la tarjeta |
| `description` | `varchar(255)` | ❌ | ❌ | ❌ | Texto de la tarjeta |
| `icon` | `varchar(50)` | ❌ | ❌ | ❌ | Icono del design system |
| `sort_order` | `int` | ❌ | ❌ | ❌ | Orden de aparición (1-4) |
| `active` | `boolean` | ❌ | ❌ | ❌ | Tarjeta visible |
| `created_at` | `timestamptz` | ❌ | ❌ | ❌ | Fecha de creación (auditoría) |
| `updated_at` | `timestamptz` | ❌ | ❌ | ❌ | Fecha de modificación (auditoría) |

#### `<CouponUsage>` → tabla `coupon_usages` (opcional, si se habilitan cupones)

| Campo | Tipo | PK | Nullable | Unique | Descripción |
|---|---|---|---|---|---|
| `id` | `UUID` | ✅ | ❌ | ✅ | Identificador único |
| `promotion_id` | `UUID` | ❌ | ❌ | ❌ | FK → `promotions.id` |
| `customer_sub` | `varchar(255)` | ❌ | ❌ | ❌ | Claim `sub` del cliente que canjea (sin FK) |
| `order_id` | `bigint` | ❌ | ❌ | ✅ (con `promotion_id`) | Pedido en `order-service` que consume el cupón |
| `used_at` | `timestamptz` | ❌ | ❌ | ❌ | Fecha de uso (auditoría) |

### 4.2 Relaciones

| Relación | Tipo | Descripción |
|---|---|---|
| `Promotion` 1 → N `CouponUsage` | Uno-a-muchos | Usos de un cupón (reside en `coupon_usages`) |
| `Promotion` N → 1 `Product` / `Category` | Muchos-a-uno | La promoción apunta a un producto o categoría del catálogo (reside en `product-service`; referencia por `product_id`/`category_id`, sin FK) |
| `Order` N → 1 `Promotion` | Muchos-a-uno | El pedido aplica la evaluación devuelta por este servicio (reside en `order-service`, sin FK) |

### 4.3 Reglas de negocio

| Regla | Detalle |
|---|---|
| Vigencia | Aplica si `starts_at <= now` y (`ends_at` nulo o `now < ends_at`); fuera de vigencia no se evalúa |
| Prioridad | Ante varias promociones aplicables al mismo target gana la de mayor `priority`; luego la de inicio más reciente |
| Unicidad | `code` no puede repetirse; cada cupón se usa una sola vez por pedido (`UNIQUE (promotion_id, order_id)`) |
| Descuentos | El descuento nunca deja el subtotal en negativo; las promociones no `stackable` se excluyen entre sí |
| Borrado | Las promociones ya usadas no se borran: se desactivan (`active = false`) para conservar la auditoría |
| Beneficios | Las tarjetas de `benefits` se cargan por seed/migración y se editan solo desde el panel admin |
| Invariantes | `created_at <= updated_at`; `starts_at < ends_at` cuando `ends_at` tiene valor |

### 4.4 DTOs (contratos de API)

Campos derivados de las entidades de §4.1 y de los casos de uso de §7. Sin `FREE_SHIPPING` en ningún DTO.

| DTO | Uso | Campos | Origen / nota |
|---|---|---|---|
| `BenefitDto` | `GET /api/benefits` | `id`, `code`, `title`, `description`, `icon`, `sortOrder` | De `Benefit`; alimenta las tarjetas de Home y pies de página. `code` ∈ `SECURE_PAYMENTS`, `RETURNS`, `SUPPORT` |
| `PromotionDto` | `GET /api/promotions/active`, `GET`/`POST`/`PUT /api/admin/promotions` | `id`, `code`, `name`, `type`, `scope`, `productId`, `categoryId`, `discountValue`, `minSubtotal`, `startsAt`, `endsAt`, `priority`, `stackable`, `active` | De `Promotion`; `type` ∈ `PERCENTAGE`, `FIXED_AMOUNT`, `FEATURED`; `productId`/`categoryId` numéricos |
| `EvaluationDto` | `POST /api/promotions/evaluate` | `promotionId`, `type`, `discountValue`, `appliedAmount` + `eligible[]` con `targetId`, `discountValue` | Computado: resultado de la evaluación que consumen `product-service` y `order-service` (§1) |
| `EvaluateRequest` | `POST /api/promotions/evaluate` | `items[]` con `productId`, `categoryId`, `quantity`, `unitPrice` + `subtotal` | Espejo de lo que `order-service` envía al crear el pedido |
| `CouponDto` | `GET /api/coupons/{code}` | `code`, `promotionId`, `valid`, `discountValue`, `minSubtotal`, `startsAt`, `endsAt`, `usageCount` | Valida existencia, vigencia y usos (§2) |
| `CreatePromotionRequest` / `UpdatePromotionRequest` | `POST`/`PUT /api/admin/promotions` | Campos editables de `Promotion` (sin `id` ni auditoría) | Acorde a las reglas de §4.3 |

---

## 5. Configuración

### 5.1 Variables de entorno

No hay `JWT_SECRET`: el gateway valida el JWT (firma HS256 e issuer de Authorizer) y propaga la identidad en headers; el servicio sólo lee `X-User-Id`, `X-User-Email`, `X-User-Roles` y `X-Correlation-Id`.

| Variable | Descripción | Requerida | Default | Ejemplo |
|---|---|---|---|---|
| `SERVER_PORT` | Puerto HTTP del servicio | ❌ | `8080` | `8080` |
| `SPRING_DATASOURCE_URL` | JDBC URL de PostgreSQL | ✅ | — | `jdbc:postgresql://db:5432/offer` |
| `SPRING_DATASOURCE_USERNAME` | Usuario de la base de datos | ✅ | — | `offer` |
| `SPRING_DATASOURCE_PASSWORD` | Password de la base de datos | ✅ | — | *(secret)* |
| `PRODUCT_SERVICE_BASE_URL` | Base URL de `product-service` (precio y categoría en la evaluación) | ❌ | `http://localhost:8080` | `lb://productService` |
| `KAFKA_BOOTSTRAP_SERVERS` | Brokers Kafka (publica `promotion-events`, consume `order-events`) | ❌ | `localhost:9092` | `kafka:9092` |
| `EUREKA_URL` | URL del registro Eureka | ❌ | `http://localhost:8761/eureka` | `http://eureka:8761/eureka` |
| `EUREKA_ENABLED` | Habilita el registro en Eureka | ❌ | `true` | `true` |
| `LOGGING_LEVEL_ROOT` | Nivel de log (`INFO`, `DEBUG`) | ❌ | `INFO` | `INFO` |

*Registro:* `spring.application.name=offerService` (Eureka).

### 5.2 Perfiles y overrides

El servicio no declara perfiles Spring propios: la variación por entorno se resuelve con variables de entorno y con los valores por defecto de `application.properties`. El seeder valida `seeder.allowed-profiles` (`dev,test,local`) y está deshabilitado por defecto (`SEEDER_ENABLED=false`). No se versionan archivos de perfil ni secretos.

---

## 6. Dependencias

### 6.1 Dependencias internas (otros microservicios)

| Servicio | Para qué | Protocolo | Fallback si cae | Crítica |
|---|---|---|---|---|
| `gateway` | Enruta `/api/promotions/**`, `/api/benefits/**`, `/api/coupons/**` y `/api/admin/promotions/**`, valida el JWT, inyecta `X-User-Id`/`X-User-Email`/`X-User-Roles` y propaga `X-Correlation-Id` | HTTP/REST (upstream; este servicio no lo llama) | El servicio no está expuesto fuera del gateway | ✅ Sí |

No hay llamadas HTTP salientes: la evaluación de ofertas se resuelve con `items[]`, `subtotal` y la vigencia almacenada. Las referencias `product_id`/`category_id` son identificadores del catálogo que envía el consumidor; `PRODUCT_SERVICE_BASE_URL` existe en la configuración pero no se usa actualmente.

### 6.2 Dependencias externas

| Dependencia | Tipo | Para qué | Crítica | Comportamiento si cae |
|---|---|---|---|---|
| PostgreSQL | Base de datos | Persistencia principal | ✅ Sí | `503`, readiness en `DOWN` |
| Authorizer | Terceros (IdP) | Emite el JWT que el gateway valida (firma/issuer) y los roles `admin`/`cliente` | ❌ No | El gateway ya validó el token; el servicio sigue operando para peticiones autenticadas |
| Kafka | Mensajería | Publicación de `promotion-events` (outbox) y consumo de `order-events` | ❌ No | Los eventos quedan en el outbox y el relay los reintenta al volver; la evaluación por API sigue funcionando |
| Eureka | Registro de servicios | Descubrimiento para el gateway (`spring.application.name=offerService`) | ❌ No | `EUREKA_ENABLED=false` para operar sin registro |

### 6.3 Eventos publicados/consumidos

| Evento | Dirección | Trigger | Payload |
|---|---|---|---|
| `PROMOTION_CHANGED` | Publica (topic `promotion-events`, vía outbox) | Alta, modificación o baja de una promoción | `{ promotionId, type, scope, targetId, active, occurredAt }` |
| `ORDER_CREATED` | Consume (topic `order-events`, grupo `offer-service`) | Pedido creado con cupón aplicado → registra el uso en `coupon_usages` | `{ orderId, orderNumber, customerId, total, couponCode, occurredAt }` |

`order-service` incluye `couponCode` en `ORDER_CREATED`. Cuando llega un código válido, el uso se registra de forma idempotente por `(promotion_id, order_id)`; un evento sin `couponCode` o con un código desconocido se ignora con log.

---

## 7. Casos de uso y flujos

| Caso de uso | Flujo | Endpoints / eventos |
|---|---|---|
| Consultar beneficios | Devuelve los beneficios activos ordenados por `sortOrder` | `GET /api/benefits` |
| Consultar promociones vigentes | Lista las promociones activas cuya ventana incluye el instante actual | `GET /api/promotions/active` |
| Evaluar ofertas | Filtra por vigencia, alcance (`PRODUCT`/`CATEGORY`/`ORDER`) y subtotal mínimo; ordena por prioridad y fecha de inicio, resuelve el ganador por target y aplica la regla de apilamiento | `POST /api/promotions/evaluate` |
| Validar un cupón | Verifica existencia, vigencia, estado activo, tipo distinto de `FEATURED` y devuelve el conteo de usos | `GET /api/coupons/{code}` |
| Crear una promoción | Valida código único y ventana temporal; persiste y publica el cambio | `POST /api/admin/promotions` → `PROMOTION_CHANGED` |
| Editar una promoción | Actualiza los campos editables, revalida código y ventana, y publica el cambio | `PUT /api/admin/promotions/{id}` → `PROMOTION_CHANGED` |
| Desactivar una promoción | Marca `active=false` sin borrar el registro y publica el cambio | `DELETE /api/admin/promotions/{id}` → `PROMOTION_CHANGED` |
| Registrar el uso de un cupón | Al recibir un pedido con `couponCode`, registra el uso una sola vez por pedido | Evento `ORDER_CREATED` |

---

## 8. Seguridad

El servicio se ejecuta detrás del API Gateway y no valida JWT por sí mismo. El gateway valida la firma HS256 y el `iss` de Authorizer, aplica las reglas de rol y reenvía la identidad en `X-User-Id`, `X-User-Email`, `X-User-Roles` y `X-Correlation-Id`. La política por ruta está en la columna **Auth** de §2.

Controles aplicados:

- **Autenticación en el borde:** todas las rutas de ofertas, beneficios y cupones exigen un token válido.
- **Autorización administrativa:** `/api/admin/promotions/**` exige el rol `admin`, validado en el gateway.
- **Datos de negocio:** no se persisten credenciales ni datos de pago; los cupones usan el `sub` del cliente como referencia, sin datos personales.
- **Integridad de la evaluación:** la evaluación se resuelve en el servidor con la vigencia y las reglas persistidas; el cliente no puede imponer un descuento.
- **Secretos:** las credenciales de base y de mensajería se inyectan por variables de entorno y no se versionan.

---

## 9. Observabilidad

| Señal | Implementación |
|---|---|
| Health | `GET /actuator/health` con grupos `liveness` y `readiness`; `readiness` incluye `db` |
| Métricas | `GET /actuator/prometheus` y `/actuator/metrics`; tag `service=offerService` |
| Métricas de seeder | `seeder.rows`, `seeder.runs`, `seeder.duration`, `seeder.last.success` |
| Trazas | Exportación OTLP (`OTLP_TRACING_ENDPOINT`); muestreo configurable (`TRACING_SAMPLING_PROBABILITY`, default `0.1`) |
| Logs | Salida estructurada `logstash` a consola; nivel por `LOGGING_LEVEL_ROOT` |
| Correlación | `X-Correlation-Id` aceptado y propagado (`CorrelationIdFilter`) |
| Outbox | `outbox_events` con estado, intentos y último error; relay cada `1 s` (batch 50, máx. 10 intentos) |
| Apagado | `server.shutdown=graceful` con `spring.lifecycle.timeout-per-shutdown-phase=30s` |

---

## 10. Pruebas

| Nivel | Herramienta | Cobertura |
|---|---|---|
| Unitarias | JUnit 5 + Mockito | Reglas de promociones (`PromotionServiceTest`), evaluación (`PromotionEvaluationServiceTest`), cupones (`CouponServiceTest`), consumo de pedidos (`OrderCreatedConsumerTest`), outbox (`OutboxRelayTest`) y generación de datos (`OfferDataGeneratorTest`) |
| Integración | Spring Boot Test + Testcontainers | API completa (`OfferApiIntegrationTest`), seeder (`DatabaseSeederIntegrationTest`, `SeederProfileGuardTest`) |

```powershell
Set-Location services/offer-service
.\mvnw.cmd test
```

Las pruebas de integración requieren Docker (Testcontainers). Si el daemon no está disponible, la verificación se limita a compilación y pruebas unitarias.

---

## 11. Operación local

| Aspecto | Valor |
|---|---|
| Servicio en Compose | `offer-service` |
| Puerto interno | `8080` (no se publica en el host) |
| Base de datos | `offer` (cluster PostgreSQL compartido `latiendita`) |
| Dependencias de runtime | PostgreSQL, Kafka, Eureka |
| Ruta en el gateway | `/api/promotions/**`, `/api/benefits/**`, `/api/coupons/**` y `/api/admin/promotions/**` → `lb://offerService` |

```powershell
docker compose -f runtime/docker/compose.yaml up -d offer-service
docker compose -f runtime/docker/compose.yaml logs -f offer-service
curl http://localhost:8081/api/benefits -H "Authorization: Bearer <token>"
```

Los seeds locales se habilitan con `SEEDER_ENABLED=true` y sólo se ejecutan en los perfiles `dev`, `test` o `local`. Si Kafka no está disponible, los eventos quedan en el outbox y se publican al recuperarse.

---

## 12. Compatibilidad y evolución del contrato

- **Versionado:** las rutas se versionan por prefijo; los cambios incompatibles requieren una ruta nueva.
- **Enums:** `PromotionType` (`PERCENTAGE`, `FIXED_AMOUNT`, `FEATURED`) y `PromotionScope` (`PRODUCT`, `CATEGORY`, `ORDER`) pueden crecer; los consumidores deben ignorar valores desconocidos.
- **Cambios aditivos:** agregar campos opcionales a request o response no rompe consumidores; los clientes ignoran campos desconocidos.
- **Eventos:** los payloads de `promotion-events` y `order-events` evolucionan de forma aditiva; los consumidores descartan mensajes malformados.
- **Errores:** `ProblemDetail` y los códigos documentados son parte del contrato.
- **Persistencia:** el esquema se mantiene con `ddl-auto=update`; todo cambio de columna debe ser retrocompatible.
- **Deprecación:** un campo o endpoint obsoleto se mantiene al menos un ciclo de release y se anuncia en esta sección antes de retirarse.

---

## 13. Referencias

- [`services/offer-service/src/main/resources/application.properties`](../../services/offer-service/src/main/resources/application.properties): configuración del servicio.
- [`services/offer-service/src/main/java/com/latiendita/offerService/promotion/PromotionEvaluationService.java`](../../services/offer-service/src/main/java/com/latiendita/offerService/promotion/PromotionEvaluationService.java): reglas de evaluación.
- [`services/gateway/src/main/resources/application.properties`](../../services/gateway/src/main/resources/application.properties): rutas del gateway.
- [`services/gateway/src/main/java/com/latiendita/gateway/security/SecurityConfig.java`](../../services/gateway/src/main/java/com/latiendita/gateway/security/SecurityConfig.java): política de autorización del borde.
- [`runtime/docker/compose.yaml`](../../runtime/docker/compose.yaml): definición del runtime local.
- [`docs/microservicios/`](.): documentación del resto de los servicios.
