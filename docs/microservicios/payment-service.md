# Microservicio: `payment-service`

## 1. Responsabilidad

Gestiona el ciclo de vida de los pagos de los pedidos: crea la intención de pago contra el proveedor (Mercado Pago), aplica las confirmaciones recibidas por webhook firmado y publica los eventos de estado que permiten a `order-service` avanzar el pedido de `Pendiente` a `Pagado`. Es la única fuente de verdad sobre el estado del pago; nunca modifica el pedido directamente, solo lo notifica.

No le pertenece: calcular el total del pedido (carrito e ítems), cambiar el estado del pedido (`order-service`) ni persistir datos del cliente (`customer-service`).

---

## 2. Endpoints

Todas las rutas son relativas a la raíz del servicio (ej. `http://paymentService:8080`) y se publican a través del gateway bajo `/api/payments/**` y `/api/webhooks/**`.

| Método | Ruta | Descripción | Request | Response | Auth |
|---|---|---|---|---|---|
| `GET` | `/actuator/health` | Estado del servicio y de sus dependencias críticas | — | `200` `{ status }` | No |
| `POST` | `/api/payments` | Crea el pago de un pedido: genera la preferencia en el proveedor y devuelve la `checkoutUrl` | `CreatePaymentRequest` | `201` PaymentResponse (+ header `Location`) | Sí |
| `GET` | `/api/payments/{paymentId}` | Obtiene un pago por su ID | — | `200` PaymentResponse | Sí |
| `GET` | `/api/payments` | Pagos del cliente autenticado (paginado: `page`, `size`, `sort`) | — | `200` Page&lt;PaymentResponse&gt; | Sí |
| `GET` | `/api/payments/admin` | Listado admin de todos los pagos: `q` (orderNumber o customerId, case-insensitive), `status`, `days` (default `30`) y `page`/`size`/`sort` | — | `200` Page&lt;AdminPaymentResponse&gt; | Sí (rol `admin`) |
| `GET` | `/api/payments/admin/summary` | KPIs admin del rango solicitado (`days`, default `30`) | — | `200` AdminPaymentSummaryResponse | Sí (rol `admin`) |
| `GET` | `/api/payments/order/{orderId}` | Pago asociado a un pedido | — | `200` PaymentResponse | Sí |
| `GET` | `/api/payments/reference/{externalReference}` | Resuelve el pago por `orderNumber`; lo usan las *back_urls* de Mercado Pago (`?external_reference=<orderNumber>`) | — | `200` PaymentResponse | Sí |
| `POST` | `/api/webhooks/mercado-pago` | Notificación de Mercado Pago (webhook/IPN) | `WebhookNotification` (body) + headers `x-signature`, `x-request-id` + query `data.id`, `type` | `200` (vacío) | No (firma HMAC-SHA256) |

Notas de identidad y trazabilidad:

- El gateway valida el JWT (Authorizer) y propaga `X-User-Id`, `X-User-Email` y `X-User-Roles`; este servicio lee la identidad con el patrón `CurrentUser` (sin `X-User-Id` → `401`). Los headers de identidad se pisan siempre con los claims del token.
- Los dos endpoints `/api/payments/admin/**` aplican `CurrentUser.requireAdmin()` en la capa de servicio: sin `X-User-Roles: admin` responden `403` con `ProblemDetail`. El gateway no cambió; el control de acceso de pagos sigue viviendo dentro del servicio.
- `X-Correlation-Id` se propaga de punta a punta (`CorrelationIdFilter` + `CorrelationIdInterceptor`).
- `/api/webhooks/**` está excluido del *rate limiting* del gateway (Mercado Pago no lleva JWT).

Flujo del checkout (paso "Pago"):

1. `POST /api/payments` valida contra `order-service` que el pedido exista, pertenezca al cliente y esté `PENDING`, crea el registro en `PENDING` con `idempotencyKey = orderNumber` y llama al proveedor para crear la preferencia (`checkoutUrl`).
2. El cliente paga fuera de casa y Mercado Pago notifica a `POST /api/webhooks/mercado-pago`.
3. El webhook valida la firma (`WebhookSignatureValidator`, HMAC-SHA256 sobre `id:[data.id];request-id:[x-request-id];ts:[ts];`), registra la notificación en el inbox idempotente (`PaymentEventEntity`) y, si corresponde, consulta el pago al proveedor (`MercadoPagoAdapter.getPayment`).
4. `MercadoPagoStatusMapper` traduce el estado del proveedor a `PaymentStatus`, se valida la transición y el monto, y se publica el evento correspondiente en `payment-events` (outbox transaccional).

---

## 3. Errores

Formato de respuesta de error: **ProblemDetail (RFC 7807)**, emitido por `GlobalExceptionHandler` (mismo formato en todos los servicios):

```json
{
  "type": "about:blank",
  "title": "Pago no encontrado",
  "status": 404,
  "detail": "Pago no encontrado con id 42"
}
```

| Código | Error | Cuándo ocurre | Ejemplo de mensaje |
|---|---|---|---|
| `400` | Bad Request | Validación de campos falla (o monto del proveedor inconsistente) | `El monto informado por el proveedor (100.00) no coincide con el monto registrado (150.00)` |
| `401` | Unauthorized | Falta `X-User-Id` (la petición no pasó por el gateway) | `Falta o es inválido el header 'X-User-Id'; la petición debe pasar por el Gateway` |
| `403` | Forbidden | El pago pertenece a otro cliente, o la petición admin no tiene rol `admin` | `No tiene permiso sobre el pago 7` / `Se requiere el rol 'admin' para esta operación` |
| `404` | Not Found | Pago o pedido inexistente | `Pago no encontrado con id 42` / `Pedido no encontrado con id 42` |
| `409` | Conflict | Pedido ya pagado, transición inválida o carrera de concurrencia | `El pedido 42 ya tiene un pago aprobado` / `No se puede pasar de APPROVED a REJECTED` |
| `422` | Unprocessable | Entidad válida pero no procesable | *(sin uso actual)* |
| `500` | Internal Error | Fallo inesperado | `Unexpected error` |
| `503` | Service Unavailable | Proveedor de pagos u `order-service` caído (circuito abierto) | `El servicio de pedidos no está disponible` |

Detalle de los `409`: `DuplicatePaymentException` (pedido ya `PAID`), `InvalidStateTransitionException` (violación de `PaymentStatus.canTransitionTo`), `OptimisticLockingFailureException` (campo `version`) y `DataIntegrityViolationException` (únicas de `payments`).

---

## 4. Modelo de datos (Entidad)

### 4.1 Entidades

#### `Payment` → tabla `payments`

| Campo | Tipo | PK | Nullable | Unique | Descripción |
|---|---|---|---|---|---|
| `id` | `bigserial` | ✅ | ❌ | ✅ | Identificador único |
| `order_id` | `bigint` | ❌ | ❌ | ❌ | Pedido asociado (referencia lógica a `order-service`) |
| `customer_id` | `varchar(36)` | ❌ | ❌ | ❌ | Cliente dueño (`sub` del JWT) |
| `provider` | `varchar(20)` | ❌ | ❌ | ❌ | Proveedor (`MERCADO_PAGO`); único junto a `provider_payment_id` |
| `status` | `varchar(20)` | ❌ | ❌ | ❌ | `PENDING`, `APPROVED`, `REJECTED`, `CANCELLED`, `EXPIRED` |
| `amount` | `numeric(12,2)` | ❌ | ❌ | ❌ | Monto cobrado (=`order.total`) |
| `currency` | `char(3)` | ❌ | ❌ | ❌ | Moneda (`ARS`) |
| `preference_id` | `varchar(64)` | ❌ | ✅ | ❌ | ID de la preferencia en el proveedor |
| `checkout_url` | `varchar(500)` | ❌ | ✅ | ❌ | URL de pago devuelta por el proveedor |
| `external_reference` | `varchar(36)` | ❌ | ✅ | ❌ | `orderNumber`; identificador propio en las *back_urls* |
| `idempotency_key` | `varchar(64)` | ❌ | ❌ | ✅ | = `orderNumber`; garantiza un solo pago por pedido |
| `provider_payment_id` | `varchar(64)` | ❌ | ✅ | ❌ | ID del pago en el proveedor; único con `provider` |
| `payment_method_id` | `varchar(40)` | ❌ | ✅ | ❌ | Medio de pago (ej. `visa`) |
| `payment_type` | `varchar(30)` | ❌ | ✅ | ❌ | Tipo (ej. `credit_card`) |
| `status_detail` | `varchar(100)` | ❌ | ✅ | ❌ | Detalle crudo del proveedor (`accredited`, `cc_rejected`, …) |
| `paid_at` | `timestamptz` | ❌ | ✅ | ❌ | Se setea solo al pasar a `APPROVED` |
| `expires_at` | `timestamptz` | ❌ | ✅ | ❌ | Vencimiento de la preferencia |
| `created_at` | `timestamptz` | ❌ | ❌ | ❌ | Fecha de creación (auditoría) |
| `updated_at` | `timestamptz` | ❌ | ❌ | ❌ | Fecha de modificación (auditoría) |
| `version` | `bigint` | ❌ | ❌ | ❌ | Optimistic locking |

#### `PaymentEvent` → tabla `payment_events` (inbox idempotente de webhooks)

| Campo | Tipo | PK | Nullable | Unique | Descripción |
|---|---|---|---|---|---|
| `id` | `bigserial` | ✅ | ❌ | ✅ | Identificador único |
| `provider` | `varchar(20)` | ❌ | ❌ | ❌ | Proveedor; único junto a `notification_id` |
| `notification_id` | `varchar(128)` | ❌ | ❌ | ❌ | ID de la notificación (o `type:resourceId` si no viene) |
| `resource_type` | `varchar(20)` | ❌ | ❌ | ❌ | Tipo de recurso notificado (`payment`) |
| `resource_id` | `varchar(64)` | ❌ | ❌ | ❌ | ID del pago en el proveedor (`data.id`) |
| `action` | `varchar(50)` | ❌ | ✅ | ❌ | Acción reportada por el proveedor |
| `signature_valid` | `boolean` | ❌ | ❌ | ❌ | Resultado de validar `x-signature` |
| `status` | `varchar(20)` | ❌ | ❌ | ❌ | `RECEIVED`, `PROCESSED`, `IGNORED`, `FAILED` |
| `attempts` | `int` | ❌ | ❌ | ❌ | Reintentos de procesamiento |
| `last_error` | `varchar(500)` | ❌ | ✅ | ❌ | Último error registrado |
| `created_at` | `timestamptz` | ❌ | ❌ | ❌ | Fecha de recepción |
| `processed_at` | `timestamptz` | ❌ | ✅ | ❌ | Fecha de resolución |

### 4.2 Relaciones

| Relación | Tipo | Descripción |
|---|---|---|
| `Payment` N → 1 `Order` | Muchos-a-uno | `order_id`; el pedido reside en `order-service` (sin FK, integridad vía `OrderClient`) |
| `PaymentEvent` N → 1 `Payment` | Muchos-a-uno | Referencia lógica por `(provider, resource_id)`; sin FK (el evento llega antes de resolver el pago) |

### 4.3 Reglas de negocio

| Regla | Detalle |
|---|---|
| Unicidad por pedido | `idempotency_key` = `orderNumber` (unique): un solo pago activo por pedido |
| Unicidad por proveedor | `(provider, provider_payment_id)` unique: evita aplicar dos veces la misma confirmación |
| Transiciones de estado | `PENDING` → cualquier estado; `REJECTED`/`CANCELLED`/`EXPIRED` → solo `APPROVED`; `APPROVED` es final (`PaymentStatus.canTransitionTo`, con `rank` para ordenar) |
| Idempotencia de webhooks | Notificaciones repetidas se descartan por el inbox `payment_events` (`PROCESSED`/`IGNORED`); los `FAILED` se reintentan |
| Monto | El `transaction_amount` del proveedor debe coincidir con `amount`; si difiere → `400` y no se aplica |
| Firma | Sin `MERCADO_PAGO_WEBHOOK_SECRET` o con firma inválida, la notificación se registra como `IGNORED` y se descarta |
| Borrado | Físico (no hay borrado lógico); los pagos se conservan por auditoría |
| Concurrencia | `version` (optimistic locking) → `409` ante escrituras simultáneas |
| Invariantes | `created_at <= updated_at`; `paid_at` solo cuando `status = APPROVED` |

### 4.4 DTOs (contratos de API)

Campos derivados de la entidad de §4.1 y de los casos de uso de §7. Se omiten `idempotencyKey` y `version` (detalles internos).

| DTO | Uso | Campos | Origen / nota |
|---|---|---|---|
| `CreatePaymentRequest` | `POST /api/payments` | `orderId` | El monto no se acepta del cliente: se toma de `order.total` |
| `PaymentResponse` | `POST /api/payments`, `GET /api/payments[/{id}\|/order/{orderId}\|/reference/{externalReference}]` | `id`, `orderId`, `customerId`, `provider`, `status`, `amount`, `currency`, `preferenceId`, `checkoutUrl`, `externalReference`, `providerPaymentId`, `paymentMethodId`, `paymentType`, `statusDetail`, `paidAt`, `expiresAt`, `createdAt`, `updatedAt` | `checkoutUrl` alimenta el paso de pago; `status`, `amount` y `paidAt` alimentan el panel de pagos |
| `AdminPaymentResponse` | `GET /api/payments/admin` | `id`, `orderNumber`, `customerId`, `provider`, `paymentMethodId`, `paymentType`, `paidAt`, `amount`, `status` | `orderNumber` es `externalReference`; `status` se expone como enum (`APPROVED`/`PENDING`/`REJECTED`/…). La entidad no guarda nombre ni email del cliente: no se inventan (S4) |
| `AdminPaymentSummaryResponse` | `GET /api/payments/admin/summary` | `paymentsToClear`, `paymentsInReview`, `totalPayments`, `approvedCount`, `pendingCount`, `rejectedCount`, `approvedVolume`, `pendingVolume`, `rejectedVolume`, `approvalRate`, `approvalAttempts`, `rangeDays` | Todos los KPIs se calculan en la ventana `days`; `paymentsToClear`/`paymentsInReview` quedan acoplados al mismo rango que muestra la tabla `/admin/pagos` |

---

## 5. Configuración

### 5.1 Variables de entorno

| Variable | Descripción | Requerida | Default | Ejemplo |
|---|---|---|---|---|
| `SERVER_PORT` | Puerto HTTP del servicio | ❌ | `8080` | `8080` |
| `SPRING_DATASOURCE_URL` | JDBC URL de la base de datos | ✅ | — | `jdbc:postgresql://db:5432/payment` |
| `SPRING_DATASOURCE_USERNAME` | Usuario de la base de datos | ✅ | — | `payment` |
| `SPRING_DATASOURCE_PASSWORD` | Password de la base de datos | ✅ | — | *(secret)* |
| `KAFKA_BOOTSTRAP_SERVERS` | Brokers de Kafka para el outbox | ❌ | `localhost:9092` | `kafka:9092` |
| `ORDER_SERVICE_BASE_URL` | URL base de `order-service` | ❌ | `http://localhost:8080` | `http://orderService:8080` |
| `PAYMENT_PROVIDER` | Proveedor activo | ❌ | `MERCADO_PAGO` | `MERCADO_PAGO` |
| `PAYMENT_DEFAULT_CURRENCY` | Moneda de los pagos | ❌ | `ARS` | `ARS` |
| `MERCADO_PAGO_ACCESS_TOKEN` | Token de API del proveedor | ✅ | *(vacío → `503` al crear preferencia)* | *(secret)* |
| `MERCADO_PAGO_WEBHOOK_SECRET` | Secreto para validar `x-signature` | ✅ | *(vacío → webhooks descartados)* | *(secret)* |
| `MERCADO_PAGO_NOTIFICATION_URL` | URL pública de notificación | ✅ | — | `https://api.tienda.com/api/webhooks/mercado-pago` |
| `MERCADO_PAGO_BACK_URL_SUCCESS` | URL de retorno (aprobado) | ❌ | `https://tienda.com/checkout/success` | *(front)* |
| `MERCADO_PAGO_BACK_URL_FAILURE` | URL de retorno (rechazado) | ❌ | `https://tienda.com/checkout/failure` | *(front)* |
| `MERCADO_PAGO_BACK_URL_PENDING` | URL de retorno (pendiente) | ❌ | `https://tienda.com/checkout/pending` | *(front)* |
| `MERCADO_PAGO_STATEMENT_DESCRIPTOR` | Descriptor en el resumen de tarjeta | ❌ | *(vacío)* | `LATIENDITA` |
| `OUTBOX_RELAY_POLL_INTERVAL_MS` / `OUTBOX_RELAY_BATCH_SIZE` / `OUTBOX_RELAY_MAX_ATTEMPTS` | Relay del outbox → Kafka | ❌ | `1000` / `50` / `10` | `1000` |
| `RESILIENCE_MAX_ATTEMPTS`, `RESILIENCE_FAILURE_RATE_THRESHOLD`, … | Circuit breaker y retry hacia `order-service` | ❌ | `3`, `50`, … | *(ver `ResilienceProperties`)* |
| `EUREKA_URL` / `EUREKA_ENABLED` | Registro en Eureka | ❌ | `http://localhost:8761/eureka` / `true` | — |
| `LOGGING_LEVEL_ROOT` | Nivel de log | ❌ | `INFO` | `INFO` |

Nota: este servicio **no** recibe `JWT_SECRET`; la validación del token la hace el gateway (patrón del repo). Los datos de trazabilidad (`TRACING_SAMPLING_PROBABILITY`, `OTLP_TRACING_ENDPOINT`) y el shutdown gracioso (`server.shutdown=graceful`) están en `application.properties`.

### 5.2 Perfiles y overrides

El servicio no declara perfiles Spring propios: la variación por entorno se resuelve con variables de entorno y con los valores por defecto de `application.properties`. El seeder valida `seeder.allowed-profiles` (`dev,test,local`) y está deshabilitado por defecto (`SEEDER_ENABLED=false`). El proveedor de pagos se selecciona con `PAYMENT_PROVIDER` y las credenciales de Mercado Pago se inyectan por variables de entorno. No se versionan archivos de perfil ni secretos.

---

## 6. Dependencias

### 6.1 Dependencias internas (otros microservicios)

| Servicio | Para qué | Protocolo | Fallback si cae | Crítica |
|---|---|---|---|---|
| `order-service` | Validar que el pedido existe, pertenece al cliente y está `PENDING` antes de cobrar (`OrderClient.findById`) | HTTP/REST (`ORDER_SERVICE_BASE_URL`) | Retry + circuit breaker Resilience4j (`orderService`) → `503` | ✅ Sí (en la creación del pago) |

### 6.2 Dependencias externas

| Dependencia | Tipo | Para qué | Crítica | Comportamiento si cae |
|---|---|---|---|---|
| PostgreSQL | Base de datos | Persistencia de `payments` y `payment_events` | ✅ Sí | `503`, readiness en `DOWN` |
| Kafka | Mensajería | Eventos de dominio (vía outbox transaccional) | ❌ No | El outbox retiene eventos y el relay los reintenta al volver |
| API de Mercado Pago (SDK) | Terceros | Crear preferencias y consultar pagos | ✅ Sí (creación) | `503` con retry; los webhooks entrantes siguen registrándose en el inbox |

### 6.3 Eventos publicados/consumidos

Todos se publican en el topic `payment-events` con key `orderId`, mediante outbox transaccional (`OutboxWriter` + `OutboxRelay`).

| Evento | Dirección | Trigger | Payload |
|---|---|---|---|
| `PAYMENT_CREATED` | Publica | Alta de un pago (`POST /api/payments`) | `{ type, paymentId, orderId, orderNumber, customerId, amount, currency, occurredAt }` |
| `PAYMENT_APPROVED` | Publica | Webhook confirma el pago (transición a `APPROVED`) | `{ type, paymentId, orderId, orderNumber, customerId, amount, currency, provider, providerPaymentId, occurredAt }` |
| `PAYMENT_REJECTED` | Publica | Proveedor rechaza el pago | `{ type, paymentId, orderId, customerId, statusDetail, occurredAt }` |
| `PAYMENT_CANCELLED` | Publica | Proveedor cancela el pago | `{ type, paymentId, orderId, customerId, occurredAt }` |
| — | Consume | — | Este servicio no consume eventos hoy |

Consumidor existente: `order-service` (`PaymentApprovedConsumer`) reacciona a `PAYMENT_APPROVED` y pasa el pedido de `PENDING` a `PAID` (idempotente). `PAYMENT_REJECTED` y `PAYMENT_CANCELLED` aún no tienen consumidor.

---

## 7. Casos de uso y flujos

| Caso de uso | Flujo | Endpoints / eventos |
|---|---|---|
| Crear un pago | Valida pedido, pertenencia y estado en `order-service`; crea el pago en `PENDING` con `idempotencyKey = orderNumber` y devuelve la `checkoutUrl` del proveedor | `POST /api/payments` → `PAYMENT_CREATED` |
| Consultar pagos propios | Lista paginada de pagos del cliente autenticado | `GET /api/payments` |
| Consultar un pago | Devuelve un pago por ID, por pedido o por `externalReference` (usado en las páginas de retorno) | `GET /api/payments/{paymentId}`, `/order/{orderId}`, `/reference/{externalReference}` |
| Confirmar el pago | El webhook valida la firma HMAC, registra la notificación en el inbox y consulta el pago al proveedor; traduce el estado y publica el evento | `POST /api/webhooks/mercado-pago` → `PAYMENT_APPROVED` / `PAYMENT_REJECTED` / `PAYMENT_CANCELLED` |
| Reintentar un webhook fallido | Las notificaciones `FAILED` se reintentan; las `PROCESSED` o `IGNORED` no se vuelven a aplicar | Inbox `payment_events` |
| Panel de pagos | Listado global con filtros por texto, estado y rango de días | `GET /api/payments/admin?q=&status=&days=` |
| KPIs de pagos | Conteos y volúmenes por estado en la ventana solicitada, más tasa de aprobación | `GET /api/payments/admin/summary?days=` |
| Confirmar el pedido | `order-service` consume `PAYMENT_APPROVED` y pasa el pedido de `PENDING` a `PAID` | Evento `PAYMENT_APPROVED` |

Notas de integración del panel de pagos:

- La paginación es 0-based en Spring; la UI convierte su página 1-based con `Math.max(0, uiPage - 1)`.
- El rango de días filtra por `createdAt` (campo siempre presente); `rangeDays` devuelve el valor efectivo aplicado. Un `days` ausente, `0` o negativo usa el default `30` (`PaymentService.DEFAULT_ADMIN_RANGE_DAYS`).
- En el listado no se expone nombre ni email del cliente: `PaymentEntity` no los persiste y no se agregó una llamada a `customer-service`.

---

## 8. Seguridad

El servicio se ejecuta detrás del API Gateway y no valida JWT por sí mismo. El gateway valida la firma HS256 y el `iss` de Authorizer, aplica las reglas de rol y reenvía la identidad en `X-User-Id`, `X-User-Email`, `X-User-Roles` y `X-Correlation-Id`.

Controles aplicados:

- **Identidad obligatoria:** una petición sin `X-User-Id` se rechaza con `401`; los headers de identidad se pisan con los claims del token.
- **Propiedad del pago:** un cliente sólo puede consultar sus propios pagos; el acceso a pagos de terceros devuelve `403`.
- **Autorización administrativa:** `/api/payments/admin/**` exige el rol `admin`, verificado en el servicio con `CurrentUser.requireAdmin()` además del gateway.
- **Webhooks sin JWT:** `/api/webhooks/**` está excluido del rate limiting del gateway y se autentica con firma HMAC-SHA256 sobre `id:[data.id];request-id:[x-request-id];ts:[ts];`; sin secreto o con firma inválida la notificación se registra como `IGNORED` y se descarta.
- **Idempotencia:** `idempotency_key` y `(provider, provider_payment_id)` impiden aplicar dos veces el mismo cobro; el inbox descarta notificaciones repetidas.
- **Integridad de monto:** el monto del proveedor debe coincidir con el registrado; una diferencia se rechaza con `400`.
- **Secretos:** credenciales de Mercado Pago, base y mensajería se inyectan por variables de entorno y no se versionan.

---

## 9. Observabilidad

| Señal | Implementación |
|---|---|
| Health | `GET /actuator/health` con grupos `liveness` y `readiness`; `readiness` incluye `db` |
| Métricas | `GET /actuator/prometheus` y `/actuator/metrics`; tag `service=paymentService` |
| Trazas | Exportación OTLP (`OTLP_TRACING_ENDPOINT`); muestreo configurable (`TRACING_SAMPLING_PROBABILITY`, default `0.1`) |
| Logs | Salida estructurada `logstash` a consola; nivel por `LOGGING_LEVEL_ROOT` |
| Correlación | `X-Correlation-Id` aceptado y propagado (`CorrelationIdFilter` + `CorrelationIdInterceptor`) |
| Inbox | `payment_events` con estado, intentos y último error por notificación |
| Outbox | `outbox_events` con estado, intentos y último error; relay periódico |
| Apagado | `server.shutdown=graceful` con `spring.lifecycle.timeout-per-shutdown-phase=30s` |

---

## 10. Pruebas

| Nivel | Herramienta | Cobertura |
|---|---|---|
| Unitarias | JUnit 5 + Mockito | Reglas de pago y estados (`PaymentServiceTest`, `PaymentStatusTest`), webhook y firma (`WebhookServiceTest`, `WebhookSignatureValidatorTest`), mapeo del proveedor (`MercadoPagoStatusMapperTest`), cliente de pedidos (`OrderClientTest`) y generación de datos (`PaymentDataGeneratorTest`) |
| Integración | Spring Boot Test + Testcontainers | API de pagos (`PaymentApiIntegrationTest`), API admin (`AdminPaymentApiIntegrationTest`), mensajería y outbox (`PaymentMessagingIntegrationTest`), seeder (`DatabaseSeederIntegrationTest`, `SeederProfileGuardTest`) |

```powershell
Set-Location services/payment-service
.\mvnw.cmd test
```

Las pruebas de integración requieren Docker (Testcontainers). Si el daemon no está disponible, la verificación se limita a compilación y pruebas unitarias.

---

## 11. Operación local

| Aspecto | Valor |
|---|---|
| Servicio en Compose | `payment-service` |
| Puerto interno | `8080` (no se publica en el host) |
| Base de datos | `payment` (cluster PostgreSQL compartido `latiendita`) |
| Dependencias de runtime | PostgreSQL, Kafka, Eureka, `order-service`, API de Mercado Pago |
| Ruta en el gateway | `/api/payments/**` y `/api/webhooks/**` → `lb://paymentService` |

```powershell
docker compose -f runtime/docker/compose.yaml up -d payment-service
docker compose -f runtime/docker/compose.yaml logs -f payment-service
curl http://localhost:8081/api/payments -H "Authorization: Bearer <token>"
```

Mercado Pago requiere `MERCADO_PAGO_ACCESS_TOKEN`, `MERCADO_PAGO_WEBHOOK_SECRET` y una `MERCADO_PAGO_NOTIFICATION_URL` pública (túnel ngrok del gateway) para recibir webhooks. Sin token, la creación de preferencias responde `503`; sin secreto, los webhooks se descartan.

---

## 12. Compatibilidad y evolución del contrato

- **Versionado:** las rutas se versionan por prefijo; los cambios incompatibles requieren una ruta nueva.
- **Cambios aditivos:** `AdminPaymentSummaryResponse` creció con campos aditivos; los consumidores ignoran campos desconocidos.
- **Estados:** el enum `PaymentStatus` puede crecer; los consumidores deben ignorar estados desconocidos en lugar de fallar.
- **Eventos:** los payloads de `payment-events` evolucionan de forma aditiva; los consumidores toleran campos nuevos y descartan mensajes malformados.
- **Webhooks:** el contrato de firma y el inbox son parte del contrato; un cambio de proveedor requiere un adaptador nuevo.
- **Errores:** `ProblemDetail` y los códigos documentados son parte del contrato.
- **Persistencia:** el esquema se mantiene con `ddl-auto=update`; todo cambio de columna debe ser retrocompatible.
- **Deprecación:** un campo o endpoint obsoleto se mantiene al menos un ciclo de release y se anuncia en esta sección antes de retirarse.

---

## 13. Referencias

- [`services/payment-service/src/main/resources/application.properties`](../../services/payment-service/src/main/resources/application.properties): configuración del servicio.
- [`services/payment-service/src/main/java/com/latiendita/paymentService/webhook`](../../services/payment-service/src/main/java/com/latiendita/paymentService/webhook): validación de firma y procesamiento de webhooks.
- [`services/gateway/src/main/resources/application.properties`](../../services/gateway/src/main/resources/application.properties): rutas del gateway y exclusión de `/api/webhooks/**`.
- [`runtime/docker/compose.yaml`](../../runtime/docker/compose.yaml): definición del runtime local.
- [`runtime/docker/.env.example`](../../runtime/docker/.env.example): credenciales y URLs de Mercado Pago.
- [`docs/microservicios/`](.): documentación del resto de los servicios.

Nota de integración: el monto cobrado es `order.total`, que hoy suma solo los ítems del pedido (ver nota de integración en `shipment-service.md`).
