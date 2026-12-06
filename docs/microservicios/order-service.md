# Microservicio: `order-service`


## 1. Responsabilidad

Gestiona el ciclo de vida de los pedidos: creación del pedido desde el carrito (validando precios contra `product-service`), consulta de los pedidos del cliente, cambio de estado y cancelación, más la publicación de eventos de dominio por Kafka mediante outbox transaccional. Es la única fuente de verdad sobre pedidos; conserva una instantánea congelada de los ítems (título, SKU, precio al momento de comprar) para que un cambio posterior de catálogo no altere pedidos históricos. No gestiona el carrito en sí (es estado del frontend hasta confirmar la compra), el catálogo (lo consulta a `product-service`), los pagos ni reembolsos (los ejecuta `payment-service`, que confirma vía `PAYMENT_APPROVED`), ni reseñas (`review-service`).

---

## 2. Endpoints

Todas las rutas son relativas a la raíz del servicio (ej. `http://orderService:8080`). El gateway enruta `/api/orders/**` hacia este servicio.

> **Auth:** el gateway exige JWT para todo `/api/orders/**` y propaga `X-User-Id`, `X-User-Email`, `X-User-Roles` + `X-Correlation-Id`. El servicio **exige `X-User-Id`** (`CurrentUser.id()` → `401` si falta, porque la petición no pasó por el gateway) y **verifica pertenencia**: sólo el dueño del pedido (`customer_id == X-User-Id`) puede leerlo, cambiar su estado o cancelarlo (`403` si es de otro usuario). Los `401`/`403` por *autenticación/autorización de rol* (p. ej. no tener JWT) los emite el gateway; los de este servicio son por header ausente o pertenencia.

| Método | Ruta | Descripción | Request | Response | Auth |
|---|---|---|---|---|---|
| `GET` | `/actuator/health` | Estado del servicio y de sus dependencias críticas (`readiness` incluye `db`) | — | `200` `{ status }` | No |
| `POST` | `/api/orders` | Crea un pedido desde el carrito (valida ítems, precios y total) | `CreateOrderRequest` | `201` OrderResponse + `Location` | Sí |
| `GET` | `/api/orders` | Lista los pedidos del usuario autenticado (paginado) | — | `200` Page\<OrderResponse\> | Sí |
| `GET` | `/api/orders/{orderId}` | Obtiene un pedido con sus ítems (sólo si es del usuario) | — | `200` OrderResponse | Sí (dueño) |
| `POST` | `/api/orders/{orderId}/status` | Cambia el estado del pedido según la máquina de transiciones (`CANCELLED` no está permitido acá) | `UpdateOrderStatusRequest` | `200` OrderResponse | Sí (dueño) |
| `POST` | `/api/orders/{orderId}/cancel` | Cancela un pedido (`PENDING` o `PAID`), con motivo opcional | `CancelOrderRequest` | `200` OrderResponse | Sí (dueño) |
| `GET` | `/api/orders/admin` | Listado **global** de pedidos (filtros `q`, `status`, `from`, `to`) para el Admin Pedidos | — | `200` Page\<AdminOrderResponse\> | Sí (admin) |
| `GET` | `/api/orders/admin/stats` | Totales y contadores por estado para el panel Admin Pedidos | `from`, `to` (opcionales) | `200` AdminOrderStatsResponse | Sí (admin) |
| `GET` | `/api/orders/admin/summary` | KPIs del Admin Resumen derivados de `orders` | — | `200` AdminOrderSummaryResponse | Sí (admin) |
| `GET` | `/api/orders/admin/customers/stats` | Agregados por cliente para Admin Clientes (`customerIds` separados por coma) | — | `200` `List<AdminCustomerOrderStatsResponse>` | Sí (admin) |
| `GET` | `/api/orders/admin/customers/summary` | KPIs de clientes con pedidos (`recurringCustomers`, `averageTicket`) | — | `200` AdminCustomerOrderSummaryResponse | Sí (admin) |

El `POST /api/orders/{orderId}/status` acepta además a un `admin` sobre pedidos de terceros: el servicio comprueba el rol propagado por el gateway y omite la verificación de propiedad **sólo** para ese endpoint. La lectura y la cancelación siguen exigiendo ser el dueño.

**Formatos de request:**

```jsonc
// POST /api/orders — CreateOrderRequest
{ "items": [ { "productId": 1, "quantity": 2 } ], "total": 199.98, "couponCode": "BIENVENIDO10" }   // total y couponCode opcionales

// POST /api/orders/{id}/status — UpdateOrderStatusRequest
{ "status": "PAID" }

// POST /api/orders/{id}/cancel — CancelOrderRequest
{ "reason": "Me arrepentí" }                                          // reason opcional, máx. 500
```

### 2.1 Endpoints del admin

| Método | Ruta | Descripción | Estado |
|---|---|---|---|
| `GET` | `/api/orders/admin` | Listado **global** de pedidos para la tabla del Admin Pedidos; admite `q` (orderNumber/customerId), `status`, `from`, `to`, paginado; `GET /api/orders` sigue devolviendo sólo los del usuario actual | ✅ Implementado |
| `GET` | `/api/orders/admin/stats` | Totales del panel y contadores por estado (`todos/pendiente/pagado/enviado/entregado/cancelado`) para Admin Pedidos; admite `from`/`to` opcionales y acota todos los contadores (incluido `cancelledInPeriod`) a esa misma ventana que el listado | ✅ Implementado |
| `GET` | `/api/orders/admin/summary` | KPIs del Admin Resumen: ventas de hoy/ayer, pedidos de hoy, pedidos pendientes (incl. sin pago acreditado), ventas/órdenes de la semana y semana previa, serie de 7 días (total, pedidos, ticket promedio), últimos pedidos | ✅ Implementado |
| `GET` | `/api/orders/admin/customers/stats` | Agregados por cliente para Admin Clientes: `orderCount`, `totalSpent` y `lastPurchaseAt`; siempre devuelve una entrada por cada `customerIds` solicitado, con ceros si no tiene pedidos | ✅ Implementado |
| `GET` | `/api/orders/admin/customers/summary` | Dueño del cálculo de `recurringCustomers` (clientes con ≥ 2 pedidos) y `averageTicket` (total / clientes con pedidos), excluyendo `CANCELLED` | ✅ Implementado |
| `POST` | `/api/orders/{orderId}/status` con rol `admin` sobre pedidos de terceros | El cambio de estado permite al admin actuar sobre cualquier pedido | ✅ Implementado |

> El gateway exige `ROLE_admin` para `/api/orders/admin/**`; el servicio vuelve a verificar `X-User-Roles` para no depender de que la petición haya pasado por el gateway. Los importes y conteos de todos los resúmenes, incluidos los agregados de Admin Clientes, excluyen pedidos `CANCELLED`; la serie usa días naturales en UTC (ver §4.3). `customer-service` es un consumidor de estos agregados: no calcula ni almacena copias de pedidos.

---

## 3. Errores

Formato de respuesta de error: **ProblemDetail (RFC 7807)**, emitido por `GlobalExceptionHandler` (mismo formato en todos los servicios):

```json
{
  "type": "about:blank",
  "title": "Transición de estado inválida",
  "status": 409,
  "detail": "No se puede pasar de SHIPPED a PAID"
}
```

| Código | Error | Cuándo ocurre | Ejemplo de mensaje |
|---|---|---|---|
| `400` | Bad Request | Validación de campos falla (`errors` en el body) | `items: must not be empty` |
| `400` | Bad Request | Pedido inválido (`InvalidOrderException`): sin ítems, `productId` repetido, producto sin precio, o `status=CANCELLED` enviado al endpoint de cambio de estado | `No puede repetir el mismo productId en los ítems del pedido` |
| `400` | Bad Request | `TotalMismatchException`: el `total` del request no coincide con el calculado en el servidor | `El total enviado (100.00) no coincide con el total calculado en el servidor (199.98)` |
| `401` | Unauthorized | Falta `X-User-Id` (la petición no pasó por el gateway) | `Falta o es inválido el header 'X-User-Id'; la petición debe pasar por el Gateway` |
| `403` | Forbidden | El pedido pertenece a otro usuario | `No tiene permiso sobre el pedido 42` |
| `403` | Forbidden | Falta el rol `admin` en un endpoint administrativo | `Se requiere el rol 'admin' para esta operación` |
| `404` | Not Found | Pedido inexistente | `Pedido no encontrado con id 42` |
| `404` | Not Found | Producto inexistente al crear el pedido (respuesta `404` de `product-service`) | `Producto no encontrado con id 42` |
| `409` | Conflict | Transición de estado inválida | `No se puede pasar de DELIVERED a PAID` |
| `409` | Conflict | Conflicto de concurrencia por `@Version` (optimistic locking) | `El recurso fue modificado por otra operación; reintente la petición` |
| `409` | Conflict | Violación de restricción única (p. ej. `order_number`) | `Violación de restricción única (posible carrera entre peticiones simultáneas)` |
| `503` | Service Unavailable | `product-service` caído, circuit breaker abierto o error no-404 | `El servicio de productos no está disponible` |
| `500` | Internal Error | Fallo inesperado (respuesta por defecto de Spring, sin handler explícito) | `Unexpected error` |

---

## 4. Modelo de datos (Entidad)

### 4.1 Entidades

#### `OrderEntity` → tabla `orders`

| Campo | Tipo | PK | Nullable | Unique | Descripción |
|---|---|---|---|---|---|
| `id` | `bigserial` | ✅ | ❌ | ✅ | Identificador numérico interno |
| `order_number` | `bigint` | ❌ | ❌ | ✅ | Correlativo numérico visible del pedido, asignado en la creación (p. ej. `1042`) |
| `customer_id` | `varchar(36)` | ❌ | ❌ | ❌ | `sub` del token (header `X-User-Id`); sin FK a usuarios |
| `status` | `varchar(20)` | ❌ | ❌ | ❌ | Enum `OrderStatus`: `PENDING`, `PAID`, `SHIPPED`, `DELIVERED`, `CANCELLED` |
| `total` | `numeric(12,2)` | ❌ | ❌ | ❌ | Total calculado en el servidor (suma de subtotales) |
| `cancel_reason` | `varchar(500)` | ❌ | ❌ | ❌ | Motivo de cancelación (opcional) |
| `refund_required` | `boolean` | ❌ | ❌ | ❌ | `true` si se canceló estando `PAID` (dispara `REFUND_REQUESTED`) |
| `created_at` | `timestamptz` | ❌ | ❌ | ❌ | Fecha de creación (auditoría) |
| `updated_at` | `timestamptz` | ❌ | ❌ | ❌ | Última modificación (auditoría) |
| `version` | `bigint` | ❌ | ❌ | ❌ | Optimistic locking (`@Version`) |

#### `OrderItemEntity` → tabla `order_items`

| Campo | Tipo | PK | Nullable | Unique | Descripción |
|---|---|---|---|---|---|
| `id` | `bigserial` | ✅ | ❌ | ✅ | Identificador único |
| `order_id` | `bigint` | ❌ | ❌ | ❌ | FK a `orders.id` (cascade + orphanRemoval) |
| `product_id` | `bigint` | ❌ | ❌ | ❌ | Referencia al producto en `product-service` |
| `product_title` | `varchar(255)` | ❌ | ❌ | ❌ | Instantánea del título al momento de comprar |
| `sku` | `varchar(100)` | ❌ | ❌ | ❌ | Instantánea del SKU al momento de comprar |
| `quantity` | `integer` | ❌ | ❌ | ❌ | Cantidad, `>= 1` |
| `unit_price` | `numeric(12,2)` | ❌ | ❌ | ❌ | Precio unitario congelado (viene de `product-service`, no del cliente) |
| `subtotal` | `numeric(12,2)` | ❌ | ❌ | ❌ | `unit_price * quantity` |

#### `OutboxEvent` → tabla `outbox_events`

| Campo | Tipo | PK | Nullable | Unique | Descripción |
|---|---|---|---|---|---|
| `id` | `bigserial` | ✅ | ❌ | ✅ | Identificador único |
| `topic` | `varchar(50)` | ❌ | ❌ | ❌ | Topic de destino (p. ej. `order-events`) |
| `aggregate_id` | `varchar(64)` | ❌ | ❌ | ❌ | Key de partición (ID del pedido) |
| `event_type` | `varchar(30)` | ❌ | ❌ | ❌ | Tipo (`ORDER_CREATED`, `ORDER_STATUS_CHANGED`, `ORDER_CANCELLED`, `REFUND_REQUESTED`) |
| `payload` | `text` | ❌ | ❌ | ❌ | JSON serializado del evento |
| `status` | `varchar(20)` | ❌ | ❌ | ❌ | `PENDING` → `SENT` / `FAILED` |
| `attempts` | `integer` | ❌ | ❌ | ❌ | Intentos de publicación (máx. `OUTBOX_RELAY_MAX_ATTEMPTS`) |
| `last_error` | `varchar(500)` | ❌ | ❌ | ❌ | Último error de publicación |
| `created_at` | `timestamptz` | ❌ | ❌ | ❌ | Momento de escritura en la transacción |
| `sent_at` | `timestamptz` | ❌ | ❌ | ❌ | Momento de publicación exitosa |

### 4.2 Relaciones

| Relación | Tipo | Descripción |
|---|---|---|
| `Order` 1 → N `OrderItem` | Uno-a-muchos | `order_items.order_id` con `CascadeType.ALL` y `orphanRemoval`; se cargan con `@EntityGraph` (`findWithItemsById`, `findByCustomerId`) |
| `Order` N → 1 `Customer` | Referencia lógica | `orders.customer_id` = `X-User-Id` (sin FK: los usuarios viven en `authorizer`, no en esta BD) |
| `OutboxEvent` | Eventos | Se escriben **en la misma transacción** que el cambio de dominio (outbox transaccional) |

### 4.3 Reglas de negocio

| Regla | Detalle |
|---|---|
| Creación desde el carrito | `POST /api/orders` recibe sólo `{ productId, quantity }` por ítem. Debe haber ≥ 1 ítem y `productId` sin repetir. El **precio no se acepta del cliente**: para cada ítem se llama a `GET /api/products/{id}` de `product-service` y se congela `unitPrice`, `productTitle` y `sku` en el ítem |
| Validación de precios (`TotalMismatchException`) | El total se recalcula en el servidor (Σ `unit_price * quantity`). Si el request trae `total` y no coincide → `400`. Si un producto viene sin `price` → `400` (`InvalidOrderException`) |
| Estado inicial | Todo pedido nace en `PENDING` con `orderNumber` = correlativo numérico asignado desde una secuencia y `createdAt/updatedAt = now` |
| Máquina de transiciones (`OrderStatus.canTransitionTo`) | `PENDING → PAID \| CANCELLED`; `PAID → SHIPPED \| CANCELLED`; `SHIPPED → DELIVERED`; `DELIVERED` y `CANCELLED` son **finales**. Cualquier otra combinación → `409` (`No se puede pasar de X a Y`) |
| `POST /{id}/status` | Rechaza `CANCELLED` explícitamente (`Para cancelar un pedido use POST /api/orders/{orderId}/cancel`); valida la transición con la máquina |
| `POST /{id}/cancel` | Sólo sobre `PENDING` o `PAID` (`cancellable()`); si estaba `PAID` setea `refundRequired=true` y publica además `REFUND_REQUESTED`. Motivo opcional, máx. 500 caracteres |
| Pago aprobado (asíncrono) | `PaymentApprovedConsumer` escucha `payment-events`; sólo actúa si `type == PAYMENT_APPROVED` y el pedido está en `PENDING` → `PAID` (idempotente: un evento repetido se ignora). **No publica** evento de cambio de estado por esta vía |
| Despacho confirmado (asíncrono) | `ShipmentDispatchedConsumer` escucha `shipment-events`; sólo actúa si `type == SHIPMENT_DISPATCHED` y el pedido está en `PAID` → `SHIPPED` (idempotente: otro estado se ignora) |
| Propiedad | Todo acceso a un pedido exige `customerId == X-User-Id`; si no → `403`. Excepción: `POST /{id}/status` con rol `admin` (propagado en `X-User-Roles`) permite actuar sobre pedidos de terceros |
| Consultas admin | `GET /api/orders/admin`, `/admin/stats` y `/admin/summary` exigen rol `admin` en el gateway **y** en el servicio. El listado admite `q` (búsqueda por `orderNumber` o `customerId`, case-insensitive), `status`, `from` (inclusive) y `to` (exclusive) sobre `created_at`, paginado con `createdAt DESC` por defecto |
| Resumen admin | `salesToday`/`ordersToday` y `salesByDay` se calculan de `orders` en UTC, excluyendo `CANCELLED`. `pendingOrders` = `PENDING` + `PAID`; `pendingWithoutPayment` = `PENDING` (sin `PAYMENT_APPROVED`). La serie cubre 7 días naturales y cada día expone `total`, `orders` y `averageTicket` (`total / pedidos`, 2 decimales). `recentOrders` son los 5 pedidos más recientes |
| Stats admin pedidos | `GET /api/orders/admin/stats` expone `totalOrders`, `pendingDispatch` (`PENDING` + `PAID`), `cancelledInPeriod` y `statusCounts` por estado para las pestañas del panel; con `from`/`to` (misma ventana que el listado) todos los contadores se acotan a ese rango, y sin parámetros son globales |
| Agregados de Admin Clientes | `GET /api/orders/admin/customers/stats?customerIds=<uuid,uuid,...>` agrupa pedidos no cancelados por cliente y devuelve `customerId`, `orderCount`, `totalSpent` y `lastPurchaseAt` (ceros y `null` si no hay pedidos). `GET /api/orders/admin/customers/summary` devuelve `recurringCustomers` (≥ 2 pedidos) y `averageTicket` = total gastado / cantidad de clientes con al menos un pedido, 2 decimales. Ambos exigen rol `admin` en el servicio, no sólo en el gateway |
| Propagación de cupón | `couponCode` del `CreateOrderRequest` (opcional) se copia al `ORDER_CREATED`; si no se envía, el campo sale `null` y los consumidores antiguos siguen funcionando |
| Concurrencia | `@Version` en `orders`: cambios concurrentes → `409` |
| Outbox transaccional | Los eventos se agregan a `outbox_events` dentro de la misma transacción; `OutboxRelay` (poll cada `1 s`, batch 50, máx. 10 intentos con re-lectura de `FAILED`) los publica a Kafka con key = `aggregateId` |
| Métricas | Micrometer: `latiendita.orders.create` (timer), `latiendita.orders.created`, `latiendita.orders.revenue`, `latiendita.orders.status.changed{from,to}`, `latiendita.orders.cancelled{refund}`, `latiendita.orders.refunds.requested` |

### 4.4 DTOs (contratos de API)

Campos documentados en §2 (requests) y derivados de las entidades de §4.1 (respuesta). Se omite `version` (auditoría interna).

| DTO | Uso | Campos | Origen / nota |
|---|---|---|---|
| `CreateOrderRequest` | `POST /api/orders` | `items[]` con `productId`, `quantity` + `total?` + `couponCode?` | Ejemplo en §2:27-36; `total` es opcional y se re-valida contra el servidor (`TotalMismatchException`); `couponCode` es opcional y se propaga en `ORDER_CREATED` (retrocompatible: ausente ⇒ `null`) |
| `UpdateOrderStatusRequest` | `POST /api/orders/{id}/status` | `status` | Ejemplo en §2; `CANCELLED` rechazado acá |
| `CancelOrderRequest` | `POST /api/orders/{id}/cancel` | `reason?` | Ejemplo en §2; máx. 500 caracteres |
| `OrderResponse` | `POST /api/orders`, `GET /api/orders[/{id}]`, cambio de estado y cancelación | `id`, `orderNumber`, `customerId`, `status`, `total`, `cancelReason`, `refundRequired`, `createdAt`, `updatedAt`, `items[]` | De `OrderEntity`; `orderNumber` es correlativo numérico (§4.1). `items[]` = `OrderItemEntity`: `productId`, `productTitle`, `sku`, `quantity`, `unitPrice`, `subtotal` |
| `AdminOrderResponse` | `GET /api/orders/admin`, `recentOrders[]` del resumen | `id`, `orderNumber`, `customerId`, `customerEmail`, `paymentMethod`, `status`, `total`, `itemCount`, `createdAt` | Fila de la tabla global; `customerEmail` y `paymentMethod` son nullable (order-service no posee esos datos; el frontend puede enriquecerlos). `itemCount` = tamaño de `items` |
| `AdminOrderStatsResponse` | `GET /api/orders/admin/stats` | `totalOrders`, `pendingDispatch`, `cancelledInPeriod`, `statusCounts { todos, pendiente, pagado, enviado, entregado, cancelado }` | Contadores para el encabezado y las pestañas del panel Admin Pedidos |
| `AdminSalesDayResponse` | `salesByDay[]` del resumen | `date` (ISO `yyyy-MM-dd`, UTC), `total`, `orders`, `averageTicket` | Serie de 7 días naturales, incluidos los días sin pedidos |
| `AdminOrderSummaryResponse` | `GET /api/orders/admin/summary` | `salesToday`, `salesYesterday`, `ordersToday`, `pendingOrders`, `pendingWithoutPayment`, `weekOrders`, `previousWeekSales`, `salesByDay[]`, `recentOrders[]` | Ver reglas en §4.3 |
| `AdminCustomerOrderStatsResponse` | `GET /api/orders/admin/customers/stats` | `customerId`, `orderCount`, `totalSpent`, `lastPurchaseAt` | Una entrada por `customerIds` solicitado; pedidos `CANCELLED` excluidos |
| `AdminCustomerOrderSummaryResponse` | `GET /api/orders/admin/customers/summary` | `recurringCustomers`, `averageTicket` | Ver reglas en §4.3; consumido por `customer-service` |

---

## 5. Configuración

### 5.1 Variables de entorno

| Variable | Descripción | Requerida | Default | Ejemplo |
|---|---|---|---|---|
| `SERVER_PORT` | Puerto HTTP del servicio | ❌ | `8080` | `8080` |
| `SPRING_DATASOURCE_URL` | JDBC URL de la base de datos | ✅ | — | `jdbc:postgresql://db:5432/orders` |
| `SPRING_DATASOURCE_USERNAME` | Usuario de la base de datos | ✅ | — | `orders` |
| `SPRING_DATASOURCE_PASSWORD` | Password de la base de datos | ✅ | — | *(secret)* |
| `KAFKA_BOOTSTRAP_SERVERS` | Servidores de Kafka | ❌ | `localhost:9092` | `kafka:9092` |
| `OUTBOX_RELAY_POLL_INTERVAL_MS` | Intervalo de polling del relay de outbox | ❌ | `1000` | `1000` |
| `OUTBOX_RELAY_BATCH_SIZE` | Tamaño de lote por corrida del relay | ❌ | `50` | `50` |
| `OUTBOX_RELAY_MAX_ATTEMPTS` | Intentos máximos por evento antes de dejarlo en `FAILED` | ❌ | `10` | `10` |
| `PRODUCT_SERVICE_BASE_URL` | Base URL de `product-service` para validar precios | ❌ | `http://localhost:8080` | `http://productService:8080` |
| `HTTP_CLIENT_CONNECT_TIMEOUT_MS` | Timeout de conexión del RestClient | ❌ | `2000` | `2000` |
| `HTTP_CLIENT_READ_TIMEOUT_MS` | Timeout de lectura del RestClient | ❌ | `3000` | `3000` |
| `RESILIENCE_MAX_ATTEMPTS` | Reintentos del Retry hacia `product-service` | ❌ | `3` | `3` |
| `RESILIENCE_WAIT_DURATION` | Backoff base del retry | ❌ | `200ms` | `200ms` |
| `RESILIENCE_WAIT_DURATION_MULTIPLIER` | Multiplicador del backoff exponencial | ❌ | `2.0` | `2.0` |
| `RESILIENCE_FAILURE_RATE_THRESHOLD` | Umbral de fallos del circuit breaker (%) | ❌ | `50` | `50` |
| `RESILIENCE_SLIDING_WINDOW_SIZE` | Ventana del circuit breaker | ❌ | `10` | `10` |
| `RESILIENCE_MINIMUM_NUMBER_OF_CALLS` | Mínimo de llamadas antes de evaluar el CB | ❌ | `5` | `5` |
| `RESILIENCE_WAIT_DURATION_IN_OPEN_STATE` | Tiempo en estado abierto | ❌ | `10s` | `10s` |
| `EUREKA_URL` | URL del registro Eureka | ❌ | `http://localhost:8761/eureka` | `http://eureka:8761/eureka` |
| `EUREKA_ENABLED` | Habilita el registro en Eureka | ❌ | `true` | `true` |
| `TRACING_SAMPLING_PROBABILITY` | Muestreo de tracing | ❌ | `0.1` | `0.1` |
| `OTLP_TRACING_ENDPOINT` | Endpoint OTLP de trazas | ❌ | `http://localhost:4318/v1/traces` | `http://otel:4318/v1/traces` |

### 5.2 Perfiles y overrides

El servicio no declara perfiles Spring propios: la variación por entorno se resuelve con variables de entorno y con los valores por defecto de `application.properties`. El seeder valida `seeder.allowed-profiles` (`dev,test,local`) y está deshabilitado por defecto (`SEEDER_ENABLED=false`). No se versionan archivos de perfil ni secretos.

---

## 6. Dependencias

### 6.1 Dependencias internas (otros microservicios)

| Servicio | Para qué | Protocolo | Fallback si cae | Crítica |
|---|---|---|---|---|
| `product-service` | Obtener precio, título y SKU de cada ítem al crear el pedido (`ProductClient.findById`) | HTTP/REST (`PRODUCT_SERVICE_BASE_URL`, por defecto `http://localhost:8080`) | Retry (3 intentos, backoff exponencial) + circuit breaker `productService`; si sigue fallando → `503 El servicio de productos no está disponible` | ✅ Sí |
| `payment-service` | Confirmar el pago del pedido (publica `PAYMENT_APPROVED`; este servicio lo consume) | Kafka (`payment-events`) | El pedido permanece en `PENDING` hasta que el evento llegue | ✅ Sí |
| `shipment-service` | Confirmar el despacho del pedido (publica `SHIPMENT_DISPATCHED`; este servicio lo consume y pasa de `PAID` a `SHIPPED`) | Kafka (`shipment-events`) | El pedido permanece en `PAID` hasta que el evento llegue | ✅ Sí |
| `gateway` | Enruta `/api/orders/**`, valida el JWT y agrega `X-User-Id`/`X-User-Email`/`X-User-Roles`/`X-Correlation-Id` | HTTP/REST (upstream) | Sin gateway no hay identidad → `401` en este servicio | ✅ Sí |

> `X-Correlation-Id` se propaga hacia `product-service` mediante `CorrelationIdInterceptor` en el `RestClient`.

### 6.2 Dependencias externas

| Dependencia | Tipo | Para qué | Crítica | Comportamiento si cae |
|---|---|---|---|---|
| PostgreSQL | Base de datos | Persistencia principal (`ddl-auto=update`) | ✅ Sí | `readiness` en `DOWN` (el group incluye `db`) |
| Kafka | Mensajería | Publicación de eventos (outbox transaccional) y consumo de `payment-events` | ❌ No | Los eventos quedan en `outbox_events` como `PENDING`/`FAILED` y el relay los reintenta al volver; los pagos aprobados en vuelo se procesan al recuperarse (`auto-offset-reset=earliest`) |
| Eureka | Registro de servicios | Descubrimiento para el gateway (`spring.application.name=orderService`) | ❌ No | `EUREKA_ENABLED=false` para operar sin registro |
| Collector OTLP | Observabilidad | Trazas y métricas (`/actuator/prometheus`, `/actuator/metrics`) | ❌ No | Sólo pierde observabilidad |

### 6.3 Eventos publicados/consumidos

| Evento | Dirección | Trigger | Payload |
|---|---|---|---|
| `ORDER_CREATED` | Publica (topic `order-events`, vía outbox) | `POST /api/orders` exitoso | `{ orderId, orderNumber, customerId, total, couponCode, items: [{ productId, quantity, unitPrice, subtotal }], occurredAt }` — `couponCode` es `null` si el request no lo envió; `offer-service` lo usa para registrar el uso del cupón |
| `ORDER_STATUS_CHANGED` | Publica (topic `order-events`, vía outbox) | `POST /api/orders/{id}/status` con transición válida | `{ orderId, orderNumber, customerId, from, to, occurredAt }` |
| `ORDER_CANCELLED` | Publica (topic `order-events`, vía outbox) | `POST /api/orders/{id}/cancel` sobre `PENDING` o `PAID` | `{ orderId, orderNumber, customerId, reason, refundRequired, occurredAt }` |
| `REFUND_REQUESTED` | Publica (topic `order-events`, vía outbox) | Cancelación de un pedido que estaba `PAID` (sólo si `refundRequired`) | `{ orderId, orderNumber, customerId, amount, occurredAt }` |
| `PAYMENT_APPROVED` | **Consume** (topic `payment-events`, grupo `order-service`) | `payment-service` confirma el cobro → `PaymentApprovedConsumer` pasa el pedido de `PENDING` a `PAID` (idempotente) | `{ type, paymentId, orderId, orderNumber, customerId, amount, currency, provider, providerPaymentId, occurredAt }` |
| `SHIPMENT_DISPATCHED` | **Consume** (topic `shipment-events`, grupo `order-service`) | `shipment-service` confirma el despacho → `ShipmentDispatchedConsumer` pasa el pedido de `PAID` a `SHIPPED` (idempotente) | `{ type, shipmentId, orderId, occurredAt }` |

> Publicaciones: `OutboxWriter.append(...)` en la transacción de dominio + `OutboxRelay` (`@Scheduled`) hacia Kafka. Consumo: `@KafkaListener(topics = "payment-events")`; los mensajes con otro `type` o malformados se descartan con log.

---

## 7. Casos de uso y flujos

| Caso de uso | Flujo | Endpoints / eventos |
|---|---|---|
| Crear un pedido | Valida ítems, consulta precios y stock en `product-service`, congela `unitPrice`/`subtotal` y crea el pedido en `PENDING`; publica `ORDER_CREATED` | `POST /api/orders` → `ORDER_CREATED` |
| Consultar pedidos propios | Lista paginada de pedidos del usuario autenticado | `GET /api/orders` |
| Consultar un pedido | Devuelve el pedido con sus ítems sólo si pertenece al usuario (o al admin en los endpoints habilitados) | `GET /api/orders/{orderId}` |
| Cambiar de estado | Aplica la máquina de transiciones; el admin puede operar sobre pedidos de terceros; publica `ORDER_STATUS_CHANGED` | `POST /api/orders/{orderId}/status` → `ORDER_STATUS_CHANGED` |
| Cancelar un pedido | Sólo desde `PENDING` o `PAID`; si estaba `PAID` marca `refundRequired` y publica `ORDER_CANCELLED` + `REFUND_REQUESTED` | `POST /api/orders/{orderId}/cancel` |
| Confirmar el pago | `PAYMENT_APPROVED` pasa el pedido de `PENDING` a `PAID` de forma idempotente | Evento `PAYMENT_APPROVED` |
| Confirmar el despacho | `SHIPMENT_DISPATCHED` pasa el pedido de `PAID` a `SHIPPED` de forma idempotente | Evento `SHIPMENT_DISPATCHED` |
| Panel de pedidos | Listado global con filtros, contadores por estado y KPIs del resumen | `GET /api/orders/admin`, `/admin/stats`, `/admin/summary` |
| Agregados por cliente | Calcula compras, ticket promedio y clientes recurrentes para el panel de clientes | `GET /api/orders/admin/customers/stats`, `/customers/summary` |

---

## 8. Seguridad

El servicio se ejecuta detrás del API Gateway y no valida JWT por sí mismo. El gateway valida la firma HS256 y el `iss` de Authorizer, aplica las reglas de rol y reenvía la identidad en `X-User-Id`, `X-User-Email`, `X-User-Roles` y `X-Correlation-Id`.

Controles aplicados:

- **Identidad obligatoria:** una petición que omita `X-User-Id` se rechaza con `401`; el identificador nunca se toma del body.
- **Propiedad del pedido:** toda lectura, cambio de estado o cancelación exige `customerId == X-User-Id` (`403` en caso contrario).
- **Excepción administrativa acotada:** sólo `POST /api/orders/{orderId}/status` permite al rol `admin` operar sobre pedidos de terceros; lectura y cancelación siguen exigiendo ser el dueño.
- **Autorización administrativa:** `/api/orders/admin/**` exige `ROLE_admin` en el gateway y el servicio vuelve a verificar `X-User-Roles`.
- **Integridad de importes:** el precio y el total se calculan en el servidor; un `total` enviado por el cliente que no coincida se rechaza con `400`.
- **Secretos:** las credenciales de base y de mensajería se inyectan por variables de entorno y no se versionan.

---

## 9. Observabilidad

| Señal | Implementación |
|---|---|
| Health | `GET /actuator/health` con grupos `liveness` y `readiness`; `readiness` incluye `db` |
| Métricas | `GET /actuator/prometheus` y `/actuator/metrics`; tag `service=orderService` |
| Métricas de negocio | `latiendita.orders.create` (timer), `latiendita.orders.created`, `latiendita.orders.revenue`, `latiendita.orders.status.changed{from,to}`, `latiendita.orders.cancelled{refund}`, `latiendita.orders.refunds.requested` |
| Trazas | Exportación OTLP (`OTLP_TRACING_ENDPOINT`); muestreo configurable (`TRACING_SAMPLING_PROBABILITY`, default `0.1`) |
| Logs | Salida estructurada `logstash` a consola; nivel por `LOGGING_LEVEL_ROOT` |
| Correlación | `X-Correlation-Id` aceptado y propagado a `product-service` (`CorrelationIdInterceptor`) |
| Outbox | `outbox_events` con estado, intentos y último error; relay cada `1 s` (batch 50, máx. 10 intentos) |
| Apagado | `server.shutdown=graceful` con `spring.lifecycle.timeout-per-shutdown-phase=30s`; el relay publica en vuelo hasta terminar |

---

## 10. Pruebas

| Nivel | Herramienta | Cobertura |
|---|---|---|
| Unitarias | JUnit 5 + Mockito | Reglas y máquina de estados (`OrderServiceTest`), agregados administrativos (`AdminOrderServiceTest`, `AdminCustomerOrderServiceTest`), consumidores (`PaymentApprovedConsumerTest`, `ShipmentDispatchedConsumerTest`), cliente de productos (`ProductClientTest`), identidad (`CurrentUserTest`) y generación de datos (`OrderDataGeneratorTest`) |
| Integración | Spring Boot Test + Testcontainers | API completa (`OrderApiIntegrationTest`), mensajería y outbox (`OrderMessagingIntegrationTest`), seeder (`DatabaseSeederIntegrationTest`, `SeederProfileGuardTest`) |

```powershell
Set-Location services/order-service
.\mvnw.cmd test
```

Las pruebas de integración requieren Docker (Testcontainers). Si el daemon no está disponible, la verificación se limita a compilación y pruebas unitarias.

---

## 11. Operación local

| Aspecto | Valor |
|---|---|
| Servicio en Compose | `order-service` |
| Puerto interno | `8080` (no se publica en el host) |
| Base de datos | `orders` (cluster PostgreSQL compartido `latiendita`) |
| Dependencias de runtime | PostgreSQL, Kafka, Eureka, `product-service` |
| Ruta en el gateway | `/api/orders/**` → `lb://orderService` |

```powershell
docker compose -f runtime/docker/compose.yaml up -d order-service
docker compose -f runtime/docker/compose.yaml logs -f order-service
curl http://localhost:8081/api/orders -H "Authorization: Bearer <token>"
```

Los seeds locales se habilitan con `SEEDER_ENABLED=true` y sólo se ejecutan en los perfiles `dev`, `test` o `local`. Los eventos quedan en `outbox_events` si Kafka no está disponible y se publican al recuperarse.

---

## 12. Compatibilidad y evolución del contrato

- **Versionado:** las rutas se versionan por prefijo; los cambios incompatibles requieren una ruta nueva.
- **Cambios aditivos:** `couponCode` se agregó de forma opcional y los consumidores antiguos siguen funcionando cuando llega `null`; agregar campos opcionales no rompe clientes.
- **Eventos:** los payloads de `order-events` evolucionan de forma aditiva; los consumidores toleran campos nuevos y descartan mensajes malformados.
- **Estados:** el enum `OrderStatus` puede crecer; los consumidores deben ignorar estados desconocidos en lugar de fallar.
- **Errores:** `ProblemDetail` y los códigos documentados son parte del contrato.
- **Persistencia:** el esquema se mantiene con `ddl-auto=update`; todo cambio de columna debe ser retrocompatible.
- **Deprecación:** un campo o endpoint obsoleto se mantiene al menos un ciclo de release y se anuncia en esta sección antes de retirarse.

---

## 13. Referencias

- [`services/order-service/src/main/resources/application.properties`](../../services/order-service/src/main/resources/application.properties): configuración del servicio.
- [`services/order-service/src/main/java/com/latiendita/orderService/order/payment/PaymentApprovedConsumer.java`](../../services/order-service/src/main/java/com/latiendita/orderService/order/payment/PaymentApprovedConsumer.java): consumo de `payment-events`.
- [`services/order-service/src/main/java/com/latiendita/orderService/order/shipment/ShipmentDispatchedConsumer.java`](../../services/order-service/src/main/java/com/latiendita/orderService/order/shipment/ShipmentDispatchedConsumer.java): consumo de `shipment-events`.
- [`services/gateway/src/main/resources/application.properties`](../../services/gateway/src/main/resources/application.properties): rutas del gateway.
- [`runtime/docker/compose.yaml`](../../runtime/docker/compose.yaml): definición del runtime local.
- [`docs/microservicios/`](.): documentación del resto de los servicios.
