# Microservicio: `shipment-service`

## 1. Responsabilidad

Cotiza los envíos (costo y fecha estimada de entrega), administra las direcciones de entrega del cliente y gestiona el despacho de los pedidos pagados: al despachar, publica el evento que hace que `order-service` pase el pedido de `Pagado` a `Enviado`. Es la única fuente de verdad sobre el estado del envío de un pedido.

No le pertenece: procesar pagos (`payment-service`), calcular el total del pedido o cambiar su estado por sí solo (`order-service`, salvo el efecto del despacho vía evento), ni administrar el carrito o el catálogo.

> **Contrato implementado.** El servicio persiste envíos y direcciones en PostgreSQL, cotiza con tarifa plana, expone la API de checkout y despacho, consume eventos de pago y cancelación, y publica eventos de envío vía outbox.

---

## 2. Endpoints

Todas las rutas son relativas a la raíz del servicio (ej. `http://shipmentService:8080`) y se publican a través del gateway bajo `/api/shipments/**`.

| Método | Ruta | Descripción | Request | Response | Auth |
|---|---|---|---|---|---|
| `GET` | `/actuator/health` | Estado del servicio y de sus dependencias críticas (`readiness` incluye `db`) | — | `200` `{ status }` | No |
| `POST` | `/api/shipments/quote` | Cotiza el envío para un subtotal: costo, si es gratis y ventana estimada de entrega | `QuoteRequest` `{ subtotal }` | `200` QuoteResponse | Sí |
| `POST` | `/api/shipments/addresses` | Guarda una dirección de entrega (checkbox "Guardar esta dirección para futuras compras") | `CreateAddressRequest` | `201` AddressResponse | Sí |
| `GET` | `/api/shipments/addresses` | Lista las direcciones guardadas del cliente | — | `200` AddressResponse[] | Sí |
| `PUT` | `/api/shipments/addresses/{id}` | Actualiza una dirección guardada | `UpdateAddressRequest` | `200` AddressResponse | Sí |
| `DELETE` | `/api/shipments/addresses/{id}` | Elimina una dirección guardada | — | `204` | Sí |
| `POST` | `/api/shipments` | Registra el envío de un pedido (paso "Continuar al pago" del checkout) | `CreateShipmentRequest` `{ orderId, addressId?, address?, shippingCost, currency, estimatedFrom, estimatedTo }` | `201` ShipmentResponse (+ header `Location`) | Sí |
| `GET` | `/api/shipments/{id}` | Obtiene un envío por su ID | — | `200` ShipmentResponse | Sí |
| `GET` | `/api/shipments/order/{orderId}` | Envío asociado a un pedido | — | `200` ShipmentResponse | Sí |
| `GET` | `/api/shipments` | Lista de envíos con filtro opcional por `status` y paginación | query | `200` Page&lt;ShipmentResponse&gt; | Sí |
| `GET` | `/api/shipments/pending-dispatch` | Conteo de envíos pendientes de despacho | — | `200` `{ count }` | Sí |
| `POST` | `/api/shipments/{id}/dispatch` | Acción de despacho: marca el envío como despachado (`DISPATCHED`) y publica `SHIPMENT_DISPATCHED` | — | `200` ShipmentResponse | Sí |
| `POST` | `/api/shipments/{id}/deliver` | Marca el envío como entregado (`DELIVERED`) y publica `SHIPMENT_DELIVERED` | — | `200` ShipmentResponse | Sí |

Notas de identidad y trazabilidad:

- El gateway valida el JWT (Authorizer) y propaga `X-User-Id`, `X-User-Email` y `X-User-Roles`; el servicio lee la identidad con `CurrentUser` (sin `X-User-Id` → `401`). La pertenencia se valida para direcciones y envíos del cliente.
- `X-Correlation-Id` se propaga de punta a punta con `CorrelationIdFilter`.

Flujo del checkout (paso "Envío"):

1. El frontend llama a `POST /api/shipments/quote`; el servicio responde el costo fijo (`2.499`) y la ventana estimada (3–5 días hábiles) que se muestra al cliente.
2. El cliente completa el formulario de dirección; si marca la casilla, se persiste con `POST /api/shipments/addresses`.
3. Al "Continuar al pago", `POST /api/shipments` registra el envío del pedido con la dirección elegida (snapshot), el costo cotizado y la ventana estimada, en estado `AWAITING_PAYMENT`. El servicio exige que el pedido exista y esté `PENDING` en `order-service`.
4. Cuando el pago se aprueba (`PAYMENT_APPROVED` desde `payment-service`), el envío pasa a `PENDING_DISPATCH` (alimenta el conteo de pendientes de despacho).
5. El admin despacha con `POST /api/shipments/{id}/dispatch`: el envío pasa a `DISPATCHED` y se publica `SHIPMENT_DISPATCHED` (outbox) para que `order-service` pase el pedido de `PAID` a `SHIPPED`.
6. La entrega se confirma con `POST /api/shipments/{id}/deliver`: el envío pasa a `DELIVERED` y se publica `SHIPMENT_DELIVERED`.

---

## 3. Errores

Formato de respuesta de error: **ProblemDetail (RFC 7807)**, emitido por `GlobalExceptionHandler` (mismo formato en todos los servicios):

```json
{
  "type": "about:blank",
  "title": "Envío no encontrado",
  "status": 404,
  "detail": "Envío no encontrado con id 12"
}
```

| Código | Error | Cuándo ocurre | Ejemplo de mensaje |
|---|---|---|---|
| `400` | Bad Request | Validación de campos falla (subtotal negativo, dirección incompleta) | `subtotal debe ser mayor o igual a 0` |
| `401` | Unauthorized | Falta `X-User-Id` (la petición no pasó por el gateway) | `Falta o es inválido el header 'X-User-Id'; la petición debe pasar por el Gateway` |
| `403` | Forbidden | Dirección o envío perteneciente a otro usuario | `No tiene permiso sobre la dirección 7` |
| `404` | Not Found | Envío, dirección o pedido inexistente | `Envío no encontrado con id 12` |
| `409` | Conflict | Envío ya registrado para el pedido, transición inválida o carrera de concurrencia | `Ya existe un envío para el pedido 42` / `No se puede despachar un envío en estado AWAITING_PAYMENT` |
| `422` | Unprocessable | Entidad válida pero no procesable | *(sin uso actual)* |
| `500` | Internal Error | Fallo inesperado | `Unexpected error` |
| `503` | Service Unavailable | `order-service` no responde o devuelve un error al validar el pedido | `El servicio de pedidos no está disponible` |

---

## 4. Modelo de datos (Entidad)

### 4.1 Entidades

#### `Shipment` → tabla `shipments`

| Campo | Tipo | PK | Nullable | Unique | Descripción |
|---|---|---|---|---|---|
| `id` | `bigserial` | ✅ | ❌ | ✅ | Identificador único |
| `order_id` | `bigint` | ❌ | ❌ | ✅ | Pedido asociado; un solo envío por pedido |
| `customer_id` | `varchar(36)` | ❌ | ❌ | ❌ | Cliente dueño (`sub` del JWT) |
| `status` | `varchar(20)` | ❌ | ❌ | ❌ | `AWAITING_PAYMENT`, `PENDING_DISPATCH`, `DISPATCHED`, `DELIVERED`, `CANCELLED` |
| `shipping_cost` | `numeric(12,2)` | ❌ | ❌ | ❌ | Costo cotizado (tarifa plana) |
| `currency` | `char(3)` | ❌ | ❌ | ❌ | Moneda (`ARS`) |
| `recipient_name` | `varchar(120)` | ❌ | ❌ | ❌ | Snapshot del destinatario |
| `phone` | `varchar(30)` | ❌ | ❌ | ❌ | Snapshot del teléfono |
| `address_line` | `varchar(200)` | ❌ | ❌ | ❌ | Snapshot de la dirección |
| `city` | `varchar(100)` | ❌ | ❌ | ❌ | Snapshot de la ciudad |
| `province` | `varchar(100)` | ❌ | ❌ | ❌ | Snapshot de la provincia |
| `postal_code` | `varchar(10)` | ❌ | ❌ | ❌ | Snapshot del código postal |
| `references` | `varchar(200)` | ❌ | ✅ | ❌ | Referencias del lugar (opcional); se mapea a la columna `reference_notes` porque `references` es palabra reservada en PostgreSQL |
| `estimated_from` | `date` | ❌ | ❌ | ❌ | Inicio de la ventana (3 días hábiles) |
| `estimated_to` | `date` | ❌ | ❌ | ❌ | Fin de la ventana (5 días hábiles) |
| `dispatched_at` | `timestamptz` | ❌ | ✅ | ❌ | Momento del despacho |
| `delivered_at` | `timestamptz` | ❌ | ✅ | ❌ | Momento de la entrega |
| `created_at` | `timestamptz` | ❌ | ❌ | ❌ | Fecha de creación (auditoría) |
| `updated_at` | `timestamptz` | ❌ | ❌ | ❌ | Fecha de modificación (auditoría) |
| `version` | `bigint` | ❌ | ❌ | ❌ | Optimistic locking |

#### `DeliveryAddress` → tabla `delivery_addresses`

| Campo | Tipo | PK | Nullable | Unique | Descripción |
|---|---|---|---|---|---|
| `id` | `bigserial` | ✅ | ❌ | ✅ | Identificador único |
| `customer_id` | `varchar(36)` | ❌ | ❌ | ❌ | Cliente dueño |
| `recipient_name` | `varchar(120)` | ❌ | ❌ | ❌ | Nombre y apellido del destinatario |
| `phone` | `varchar(30)` | ❌ | ❌ | ❌ | Teléfono de contacto |
| `address_line` | `varchar(200)` | ❌ | ❌ | ❌ | Dirección (calle y número) |
| `city` | `varchar(100)` | ❌ | ❌ | ❌ | Ciudad |
| `province` | `varchar(100)` | ❌ | ❌ | ❌ | Provincia |
| `postal_code` | `varchar(10)` | ❌ | ❌ | ❌ | Código postal |
| `references` | `varchar(200)` | ❌ | ✅ | ❌ | Referencias (opcional); se mapea a `reference_notes` por ser palabra reservada en PostgreSQL |
| `is_default` | `boolean` | ❌ | ❌ | ❌ | Dirección por defecto del cliente |
| `created_at` | `timestamptz` | ❌ | ❌ | ❌ | Fecha de creación (auditoría) |
| `updated_at` | `timestamptz` | ❌ | ❌ | ❌ | Fecha de modificación (auditoría) |

### 4.2 Relaciones

| Relación | Tipo | Descripción |
|---|---|---|
| `Shipment` N → 1 `Order` | Muchos-a-uno | `order_id`; el pedido reside en `order-service` (sin FK) |
| `Shipment` N → 1 `DeliveryAddress` | Muchos-a-uno | Referencia al momento de crear; luego el envío conserva su propio snapshot (sin FK) |
| `Shipment` N → 1 `Customer` | Muchos-a-uno | `customer_id`; reside en `customer-service` (sin FK) |
| `DeliveryAddress` N → 1 `Customer` | Muchos-a-uno | `customer_id`; direcciones guardadas en `delivery_addresses` |

### 4.3 Reglas de negocio

| Regla | Detalle |
|---|---|
| Costo de envío | Tarifa plana: `shippingCost = 2.499` (`SHIPMENT_FLAT_RATE`), sin modalidad de envío gratis. Moneda `ARS` |
| Fecha estimada | Ventana de 3 a 5 días hábiles desde el registro (sábados y domingos excluidos; feriados nacionales **no** contemplados — limitación conocida) |
| Unicidad | Un solo envío por pedido (`order_id` unique) |
| Snapshot de dirección | La dirección se copia al envío al registrarlo; editar o borrar la dirección guardada no altera envíos existentes |
| Estados | `AWAITING_PAYMENT` → `PENDING_DISPATCH` (pago aprobado) → `DISPATCHED` (despacho admin) → `DELIVERED`; `CANCELLED` desde `AWAITING_PAYMENT` o `PENDING_DISPATCH` si el pedido se cancela |
| Despacho | Solo desde `PENDING_DISPATCH`; al despachar se publica `SHIPMENT_DISPATCHED` por outbox y el pedido pasa `PAID` → `SHIPPED` en `order-service` |
| Idempotencia | Reenviar `PAYMENT_APPROVED` no duplica el envío; repetir el despacho responde `200` sin re-publicar el evento |
| Sin pago aprobado | Si `PAYMENT_APPROVED` llega sin envío registrado, se crea con la dirección por defecto del cliente; si no hay ninguna, queda `PENDING_DISPATCH` sin dirección para resolución manual |
| Borrado | Físico; las direcciones del cliente también (sin borrado lógico) |
| Concurrencia | `version` (optimistic locking) → `409` ante escrituras simultáneas |

### 4.4 DTOs (contratos de API)

Campos derivados de las entidades de §4.1 y de los casos de uso de §7. Tarifa plana: sin `freeShipping` en ningún DTO.

| DTO | Uso | Campos | Origen / nota |
|---|---|---|---|
| `QuoteRequest` | `POST /api/shipments/quote` | `subtotal` | Explícito en §2. Hoy es informativo: no altera el costo (tarifa plana de `2.499`) |
| `QuoteResponse` | `POST /api/shipments/quote` | `shippingCost`, `currency`, `estimatedFrom`, `estimatedTo` | Alimenta la fila de envío y la ventana de 3–5 días hábiles (§7) |
| `AddressResponse` | `GET`/`POST`/`PUT /api/shipments/addresses` | `id`, `recipientName`, `phone`, `addressLine`, `city`, `province`, `postalCode`, `references`, `isDefault` | De `DeliveryAddress` (`delivery_addresses` es la fuente única); `id` se omite en el request |
| `CreateAddressRequest` / `UpdateAddressRequest` | `POST`/`PUT /api/shipments/addresses` | `recipientName`, `phone`, `addressLine`, `city`, `province`, `postalCode`, `references`, `isDefault` | Igual proyección que `AddressResponse`, sin `id`. Corresponde al formulario de dirección del checkout |
| `CreateShipmentRequest` | `POST /api/shipments` | `orderId`, `addressId?`, `address?`, `shippingCost`, `currency`, `estimatedFrom`, `estimatedTo` | Explícito en §2; `address` se usa cuando no hay `addressId` guardada |
| `ShipmentResponse` | `POST /api/shipments`, `GET /api/shipments[/{id}\|/order/{orderId}]`, `POST /{id}/dispatch` | `id`, `orderId`, `status`, `shippingCost`, `currency`, `recipientName`, `phone`, `addressLine`, `city`, `province`, `postalCode`, `references`, `estimatedFrom`, `estimatedTo`, `dispatchedAt`, `deliveredAt` | De `Shipment`; conserva el snapshot de dirección. Se omite `version` (auditoría interna) |

---

## 5. Configuración

### 5.1 Variables de entorno

| Variable | Descripción | Requerida | Default | Ejemplo |
|---|---|---|---|---|
| `SERVER_PORT` | Puerto HTTP del servicio | ❌ | `8080` | `8080` |
| `SPRING_DATASOURCE_URL` | JDBC URL de la base de datos | ✅ | — | `jdbc:postgresql://db:5432/shipment` |
| `SPRING_DATASOURCE_USERNAME` | Usuario de la base de datos | ✅ | — | `shipment` |
| `SPRING_DATASOURCE_PASSWORD` | Password de la base de datos | ✅ | — | *(secret)* |
| `KAFKA_BOOTSTRAP_SERVERS` | Brokers de Kafka (outbox + listeners) | ❌ | `localhost:9092` | `kafka:9092` |
| `KAFKA_CONSUMER_GROUP_ID` | Grupo consumidor de los listeners | ❌ | `shipment-service` | `shipment-service` |
| `ORDER_SERVICE_BASE_URL` | URL base de `order-service` | ❌ | `http://localhost:8080` | `http://order-service:8080` |
| `HTTP_CLIENT_CONNECT_TIMEOUT_MS` | Timeout de conexión hacia `order-service` | ❌ | `2000` | `2000` |
| `HTTP_CLIENT_READ_TIMEOUT_MS` | Timeout de lectura hacia `order-service` | ❌ | `3000` | `3000` |
| `SHIPMENT_FLAT_RATE` | Costo fijo de envío | ❌ | `2499` | `2499` |
| `SHIPMENT_ETA_MIN_BUSINESS_DAYS` | Mínimo de días hábiles de entrega | ❌ | `3` | `3` |
| `SHIPMENT_ETA_MAX_BUSINESS_DAYS` | Máximo de días hábiles de entrega | ❌ | `5` | `5` |
| `SHIPMENT_DEFAULT_CURRENCY` | Moneda del costo de envío | ❌ | `ARS` | `ARS` |
| `OUTBOX_RELAY_POLL_INTERVAL_MS` / `OUTBOX_RELAY_BATCH_SIZE` / `OUTBOX_RELAY_MAX_ATTEMPTS` | Relay del outbox → Kafka | ❌ | `1000` / `50` / `10` | `1000` |
| `EUREKA_URL` / `EUREKA_ENABLED` | Registro en Eureka (`spring.application.name=shipmentService`) | ❌ | `http://localhost:8761/eureka` / `true` | — |
| `LOGGING_LEVEL_ROOT` | Nivel de log | ❌ | `INFO` | `INFO` |

Nota: no requiere `JWT_SECRET`; la validación del token la hace el gateway (patrón del repo).

### 5.2 Perfiles y overrides

El servicio no declara perfiles Spring propios: la variación por entorno se resuelve con variables de entorno y con los valores por defecto de `application.properties`. El seeder valida `seeder.allowed-profiles` (`dev,test,local`) y está deshabilitado por defecto (`SEEDER_ENABLED=false`). No se versionan archivos de perfil ni secretos.

---

## 6. Dependencias

### 6.1 Dependencias internas (otros microservicios)

| Servicio | Para qué | Protocolo | Fallback si cae | Crítica |
|---|---|---|---|---|
| `order-service` | Validar que el pedido existe y está `PENDING` al registrar el envío (`GET /api/orders/{orderId}`) | HTTP/REST (`ORDER_SERVICE_BASE_URL`) con timeouts de conexión y lectura | `503` (`OrderServiceUnavailableException`); `404` si el pedido no existe | ✅ Sí |
| `payment-service` | Recibir `PAYMENT_APPROVED` para mover el envío a `PENDING_DISPATCH` | Kafka (`payment-events`) | El envío permanece en `AWAITING_PAYMENT` hasta que el evento llegue | ❌ No |
| `order-service` | Recibir `ORDER_CANCELLED` para cancelar el envío si aún no fue despachado | Kafka (`order-events`) | El envío conserva su estado; la cancelación se resuelve manualmente | ❌ No |

**Decisión sobre las direcciones:** `delivery_addresses` de este servicio es la única fuente de verdad de las direcciones de entrega; `customer-service` no almacena ni expone direcciones. La dirección de entrega es un dato logístico del que dependen el costo, la ventana estimada y el despacho; además, el envío conserva su propio snapshot para no reescribir el historial cuando la dirección guardada cambie o se borre.

### 6.2 Dependencias externas

| Dependencia | Tipo | Para qué | Crítica | Comportamiento si cae |
|---|---|---|---|---|
| PostgreSQL | Base de datos | Persistencia de `shipments` y `delivery_addresses` | ✅ Sí | `503`, readiness en `DOWN` |
| Kafka | Mensajería | Eventos de dominio (vía outbox transaccional) + consumo de `payment-events`/`order-events` | ❌ No | El outbox retiene eventos y el relay los reintenta al volver; los listeners reintentan mensajes |
| Eureka | Registro de servicios | Descubrimiento para el gateway (`spring.application.name=shipmentService`) | ❌ No | `EUREKA_ENABLED=false` para operar sin registro |

### 6.3 Eventos publicados/consumidos

Publicados en `shipment-events` con key `orderId`, mediante outbox transaccional (`OutboxWriter` + `OutboxRelay`), mismo patrón que `payment-service`.

| Evento | Dirección | Trigger | Payload |
|---|---|---|---|
| `PAYMENT_APPROVED` | Consume (topic `payment-events`) | Pago aprobado (`payment-service`) | Envío → `PENDING_DISPATCH` (o lo crea) — `{ paymentId, orderId, customerId, amount, currency, … }` |
| `ORDER_CANCELLED` | Consume (topic `order-events`) | Pedido cancelado (`order-service`) | Envío → `CANCELLED` si estaba `AWAITING_PAYMENT` o `PENDING_DISPATCH` — `{ orderId, orderNumber, customerId, reason, refundRequired, occurredAt }` |
| `SHIPMENT_DISPATCHED` | Publica | Acción de despacho (`POST /api/shipments/{id}/dispatch`) | `{ type, shipmentId, orderId, customerId, dispatchedAt, estimatedTo, occurredAt }`; `order-service` lo consume y pasa el pedido `PAID` → `SHIPPED` |
| `SHIPMENT_DELIVERED` | Publica | Confirmación de entrega (`POST /api/shipments/{id}/deliver`) | `{ type, shipmentId, orderId, customerId, deliveredAt, occurredAt }` |
| `SHIPMENT_CANCELLED` | Publica | Cancelación de envío | `{ type, shipmentId, orderId, customerId, occurredAt }` |

---

## 7. Casos de uso y flujos

| Caso de uso | Flujo | Endpoints / eventos |
|---|---|---|
| Cotizar el envío | Devuelve la tarifa plana, la moneda y la ventana estimada de 3–5 días hábiles desde hoy (sábados y domingos excluidos) | `POST /api/shipments/quote` |
| Guardar una dirección | Persiste una dirección del cliente; puede marcarse como predeterminada | `POST /api/shipments/addresses` |
| Consultar direcciones | Lista las direcciones del cliente autenticado, de la más reciente a la más antigua | `GET /api/shipments/addresses` |
| Editar o eliminar una dirección | Valida pertenencia antes de modificar o borrar | `PUT`/`DELETE /api/shipments/addresses/{id}` |
| Registrar el envío | Valida pedido `PENDING` en `order-service`, congela el snapshot de dirección y crea el envío en `AWAITING_PAYMENT` | `POST /api/shipments` |
| Consultar un envío | Devuelve un envío por ID o por pedido, validando pertenencia | `GET /api/shipments/{id}`, `GET /api/shipments/order/{orderId}` |
| Confirmar el pago | `PAYMENT_APPROVED` mueve el envío a `PENDING_DISPATCH`; si no existe, lo crea con la dirección predeterminada | Evento `PAYMENT_APPROVED` |
| Panel de envíos | Listado paginado con filtro por estado y conteo de pendientes de despacho | `GET /api/shipments`, `GET /api/shipments/pending-dispatch` |
| Despachar | Sólo desde `PENDING_DISPATCH`; idempotente si ya está `DISPATCHED`; publica el evento | `POST /api/shipments/{id}/dispatch` → `SHIPMENT_DISPATCHED` |
| Confirmar la entrega | Sólo desde `DISPATCHED`; idempotente si ya está `DELIVERED`; publica el evento | `POST /api/shipments/{id}/deliver` → `SHIPMENT_DELIVERED` |
| Cancelar por pedido | `ORDER_CANCELLED` cancela el envío si todavía no fue despachado y publica el evento | Evento `ORDER_CANCELLED` → `SHIPMENT_CANCELLED` |

---

## 8. Seguridad

El servicio se ejecuta detrás del API Gateway y no valida JWT por sí mismo. El gateway valida la firma HS256 y el `iss` de Authorizer, aplica las reglas de rol y reenvía la identidad en `X-User-Id`, `X-User-Email`, `X-User-Roles` y `X-Correlation-Id`.

Controles aplicados:

- **Identidad obligatoria:** una petición que omita `X-User-Id` se rechaza con `401` (`MissingGatewayHeaderException`).
- **Propiedad de direcciones:** listar, editar o borrar una dirección exige que pertenezca al cliente autenticado; el acceso ajeno devuelve `403`.
- **Propiedad de envíos:** las consultas de cliente (`GET /api/shipments/{id}` y `/order/{orderId}`) validan `customerId == X-User-Id`.
- **Creación de envíos:** el `customerId` se toma siempre de la identidad, nunca del body.
- **Autenticación administrativa:** el gateway exige autenticación para todo `/api/shipments/**`; el servicio no distingue el rol `admin` en el listado ni en el despacho. La restricción de rol para esas operaciones queda como limitación conocida del borde.
- **Secretos:** las credenciales de base y de mensajería se inyectan por variables de entorno y no se versionan; no se requiere `JWT_SECRET`.

---

## 9. Observabilidad

| Señal | Implementación |
|---|---|
| Health | `GET /actuator/health` con grupos `liveness` y `readiness`; `readiness` incluye `db` |
| Métricas | `GET /actuator/prometheus` y `/actuator/metrics`; tag `service=shipmentService` |
| Métricas de seeder | `seeder.rows`, `seeder.runs`, `seeder.duration`, `seeder.last.success` |
| Trazas | Exportación OTLP (`OTLP_TRACING_ENDPOINT`); muestreo configurable (`TRACING_SAMPLING_PROBABILITY`, default `0.1`) |
| Logs | Salida estructurada `logstash` a consola; nivel por `LOGGING_LEVEL_ROOT` |
| Correlación | `X-Correlation-Id` aceptado y propagado (`CorrelationIdFilter`) |
| Outbox | `outbox_events` con estado, intentos y último error; relay cada `1 s` (batch 50, máx. 10 intentos) |
| Integración | Timeouts acotados hacia `order-service` (`2 s` conexión, `3 s` lectura); un fallo se traduce en `503` |
| Apagado | `server.shutdown=graceful` con `spring.lifecycle.timeout-per-shutdown-phase=30s` |

---

## 10. Pruebas

| Nivel | Herramienta | Cobertura |
|---|---|---|
| Unitarias | JUnit 5 + Mockito | Reglas de envío y estados (`ShipmentServiceTest`), direcciones (`DeliveryAddressServiceTest`), cotización (`QuoteServiceTest`), consumidores (`PaymentApprovedConsumerTest`, `OrderCancelledConsumerTest`), payload de despacho (`ShipmentDispatchedPayloadTest`), outbox (`OutboxRelayTest`) y generación de datos (`ShipmentDataGeneratorTest`) |
| Integración | Spring Boot Test + Testcontainers | API completa (`ShipmentApiIntegrationTest`), seeder (`DatabaseSeederIntegrationTest`, `SeederProfileGuardTest`) |

```powershell
Set-Location services/shipment-service
.\mvnw.cmd test
```

Las pruebas de integración requieren Docker (Testcontainers). Si el daemon no está disponible, la verificación se limita a compilación y pruebas unitarias.

---

## 11. Operación local

| Aspecto | Valor |
|---|---|
| Servicio en Compose | `shipment-service` |
| Puerto interno | `8080` (no se publica en el host) |
| Base de datos | `shipment` (cluster PostgreSQL compartido `latiendita`) |
| Dependencias de runtime | PostgreSQL, Kafka, Eureka, `order-service` |
| Ruta en el gateway | `/api/shipments/**` → `lb://shipmentService` |

```powershell
docker compose -f runtime/docker/compose.yaml up -d shipment-service
docker compose -f runtime/docker/compose.yaml logs -f shipment-service
curl http://localhost:8081/api/shipments/pending-dispatch -H "Authorization: Bearer <token>"
```

Los seeds locales se habilitan con `SEEDER_ENABLED=true` y sólo se ejecutan en los perfiles `dev`, `test` o `local`. Si Kafka no está disponible, los eventos quedan en el outbox y se publican al recuperarse.

---

## 12. Compatibilidad y evolución del contrato

- **Versionado:** las rutas se versionan por prefijo; los cambios incompatibles requieren una ruta nueva.
- **Estados:** `ShipmentStatus` puede crecer; los consumidores deben ignorar estados desconocidos en lugar de fallar.
- **Cambios aditivos:** agregar campos opcionales a request o response no rompe consumidores; los clientes ignoran campos desconocidos.
- **Eventos:** los payloads de `shipment-events`, `payment-events` y `order-events` evolucionan de forma aditiva; los consumidores descartan mensajes malformados.
- **Snapshot de dirección:** el envío conserva una copia de la dirección; un cambio en `delivery_addresses` no altera envíos históricos.
- **Errores:** `ProblemDetail` y los códigos documentados son parte del contrato.
- **Persistencia:** el esquema se mantiene con `ddl-auto=update`; todo cambio de columna debe ser retrocompatible. La columna `reference_notes` es el nombre físico estable de `references`.
- **Deprecación:** un campo o endpoint obsoleto se mantiene al menos un ciclo de release y se anuncia en esta sección antes de retirarse.

---

## 13. Referencias

- [`services/shipment-service/src/main/resources/application.properties`](../../services/shipment-service/src/main/resources/application.properties): configuración del servicio.
- [`services/shipment-service/src/main/java/com/latiendita/shipmentService/shipment/ShipmentService.java`](../../services/shipment-service/src/main/java/com/latiendita/shipmentService/shipment/ShipmentService.java): reglas de estado y despacho.
- [`services/shipment-service/src/main/java/com/latiendita/shipmentService/address/DeliveryAddressService.java`](../../services/shipment-service/src/main/java/com/latiendita/shipmentService/address/DeliveryAddressService.java): gestión de direcciones.
- [`services/gateway/src/main/resources/application.properties`](../../services/gateway/src/main/resources/application.properties): rutas del gateway.
- [`runtime/docker/compose.yaml`](../../runtime/docker/compose.yaml): definición del runtime local.
- [`docs/microservicios/`](.): documentación del resto de los servicios.
