# Microservicio: `cart-service`

## 1. Responsabilidad

Gestiona el carrito de compras por usuario: persiste los ítems agregados desde el catálogo, controla cantidades contra el stock, calcula subtotales por línea y el total, y permite quitar ítems o vaciar el carrito. Es la fuente de verdad del carrito previo al checkout.

No calcula costos de envío (pertenece a `shipment-service`) ni crea ni modifica pedidos (pertenece a `order-service`). El checkout envía los ítems del carrito a `POST /api/orders`, servicio que vuelve a validar precios y stock en el servidor.

---

## 2. Endpoints

> **Contrato implementado.** El servicio persiste el carrito en PostgreSQL, valida producto, precio y stock contra `product-service`, consume `product-events` y publica métricas. Las notas de integración pendientes se indican explícitamente.

Todas las rutas son relativas a la raíz del servicio (ej. `http://cartService:8080`). La identidad se resuelve con el header `X-User-Id` (inyectado por el gateway desde el JWT de Authorizer); no se reciben identificadores de usuario en el body.

| Método | Ruta | Descripción | Request | Response | Auth |
|---|---|---|---|---|---|
| `GET` | `/actuator/health` | Estado del servicio y de la base de datos | — | `200` `{ status }` | No |
| `GET` | `/api/carts` | Obtiene el carrito del usuario actual (ítems, subtotales, contador, total) | — | `200` CartDto | Sí |
| `POST` | `/api/carts/items` | Agrega un ítem al carrito (o suma cantidad si ya existe) | `AddCartItemRequest` | `200` CartDto | Sí |
| `PATCH` | `/api/carts/items/{productId}` | Actualiza la cantidad de un ítem existente | `UpdateCartItemRequest` | `200` CartDto | Sí |
| `DELETE` | `/api/carts/items/{productId}` | Quita un ítem del carrito | — | `204` | Sí |
| `DELETE` | `/api/carts` | Vacía el carrito completo | — | `204` | Sí |

*Nota de integración:* el gateway aún no expone `/api/carts/**`; se debe agregar una ruta `Path=/api/carts/**` → `lb://cartService` (mismo patrón que `orders`/`products`).

---

## 3. Errores

Formato de respuesta de error: **ProblemDetail (RFC 7807)**, emitido por `GlobalExceptionHandler` (mismo formato en todos los servicios):

```json
{
  "type": "about:blank",
  "title": "Product not found",
  "status": 404,
  "detail": "Product with id 42 not found"
}
```

| Código | Error | Cuándo ocurre | Ejemplo de mensaje |
|---|---|---|---|
| `400` | Bad Request | Validación de campos falla | `Quantity must be between 1 and 99` |
| `401` | Unauthorized | Token ausente o inválido | `Missing Authorization header` |
| `403` | Forbidden | Header `X-User-Id` ausente (peticiones sin pasar por el gateway) | `Missing gateway identity header` |
| `404` | Not Found | Recurso inexistente (ítem del carrito o producto) | `Cart item for product 42 not found` |
| `409` | Conflict | Regla de negocio violada (stock, producto dado de baja) | `Requested quantity 5 exceeds available stock 3` |
| `422` | Unprocessable | Entidad válida pero no procesable (producto sin precio) | `Product 42 has no price assigned` |
| `500` | Internal Error | Fallo inesperado | `Unexpected error` |
| `503` | Service Unavailable | `product-service` caído en una operación de escritura | `Product service is not available` |

---

## 4. Modelo de datos (Entidad)

### 4.1 Entidades

#### `Cart` → tabla `carts`

| Campo | Tipo | PK | Nullable | Unique | Descripción |
|---|---|---|---|---|---|
| `id` | `UUID` | ✅ | ❌ | ✅ | Identificador único |
| `user_id` | `varchar(36)` | ❌ | ❌ | ✅ | `X-User-Id` (sub de Authorizer); un carrito por usuario |
| `created_at` | `timestamptz` | ❌ | ❌ | ❌ | Fecha de creación (auditoría) |
| `updated_at` | `timestamptz` | ❌ | ❌ | ❌ | Fecha de modificación (auditoría) |
| `version` | `bigint` | ❌ | ❌ | ❌ | Bloqueo optimista (`@Version`) |

#### `CartItem` → tabla `cart_items`

| Campo | Tipo | PK | Nullable | Unique | Descripción |
|---|---|---|---|---|---|
| `id` | `UUID` | ✅ | ❌ | ✅ | Identificador único |
| `cart_id` | `UUID` | ❌ | ❌ | ❌ | FK hacia `carts` (cascade + orphanRemoval) |
| `product_id` | `bigint` | ❌ | ❌ | ❌ | Referencia al catálogo; único por carrito (constraint `(cart_id, product_id)`) |
| `quantity` | `int` | ❌ | ❌ | ❌ | Cantidad solicitada (1..stock) |
| `unit_price` | `numeric(12,2)` | ❌ | ❌ | ❌ | Snapshot del precio al agregar/última sincronización |
| `product_title` | `varchar(255)` | ❌ | ❌ | ❌ | Snapshot del nombre para la vista del carrito |
| `image_url` | `varchar(500)` | ❌ | ❌ | ❌ | Snapshot de la imagen para la vista del carrito |
| `price_changed` | `boolean` | ❌ | ❌ | ❌ | Bandera de aviso cuando cambió el precio en el catálogo |
| `created_at` | `timestamptz` | ❌ | ❌ | ❌ | Fecha de agregado (auditoría) |
| `updated_at` | `timestamptz` | ❌ | ❌ | ❌ | Fecha de modificación (auditoría) |

### 4.2 Relaciones

| Relación | Tipo | Descripción |
|---|---|---|
| `Cart` 1 → N `CartItem` | Uno-a-muchos | Ítems del carrito |
| `Cart` 1 → 1 `User` | Uno-a-uno (referencia) | `user_id` coincide con `X-User-Id`; el usuario vive en Authorizer |
| `CartItem` N → 1 `Product` | Muchos-a-uno (referencia) | `product_id` resuelve en `product-service` (sin FK: es otro servicio) |

### 4.3 Reglas de negocio

| Regla | Detalle |
|---|---|
| Unicidad | Un solo carrito por `user_id` |
| Cantidades | `quantity` entre 1 y el stock disponible (`Product.quantity`). Al agregar un ítem existente se suman las cantidades y se vuelve a validar contra el stock; si lo supera → `409` |
| Precio | `unit_price` es un snapshot: se refresca con el evento `PRODUCT_PRICE_CHANGED` y se marca `price_changed=true` para que la UI informe el cambio; la bandera se limpia al reconfirmar el ítem (`POST`/`PATCH`) |
| Borrado de producto | Con `PRODUCT_DELETED` se elimina el ítem del carrito: no puede comprarse un producto inexistente |
| Totales | Subtotal por línea = `unit_price × quantity`; el total del carrito es informativo, `order-service` recalcula precios en el servidor al crear el pedido |
| Carrito anónimo | No soportado (justificado): la identidad llega únicamente en `X-User-Id` vía gateway y el checkout exige sesión; un carrito anónimo requeriría IDs generados en el cliente y fusionar al iniciar sesión, sin ganancia actual |
| Checkout | Al crear el pedido con éxito, el flujo de checkout vacía el carrito (`DELETE /api/carts`) |

### 4.4 DTOs (contratos de API)

Los campos derivados se calculan a partir de las entidades de §4.1 y de los casos de uso de §7.

| DTO | Uso | Campos | Origen / nota |
|---|---|---|---|
| `CartDto` | `GET /api/carts` (y respuesta de `POST`/`PATCH`) | `id`, `items[]`, `subtotal`, `itemCount`, `total` | `subtotal`, `itemCount` y `total` son computados (ver §7). `items[]` = proyección de `CartItem`: `productId`, `productTitle`, `imageUrl`, `quantity`, `unitPrice`, `lineSubtotal`, `priceChanged` |
| `AddCartItemRequest` | `POST /api/carts/items` | `productId`, `quantity` | El precio y el título se toman de `product-service`, nunca del cliente |
| `UpdateCartItemRequest` | `PATCH /api/carts/items/{productId}` | `quantity` | El `productId` va en la ruta; rango `1..stock` |

---

## 5. Configuración

### 5.1 Variables de entorno

No hay `JWT_SECRET`: el gateway valida el JWT (issuer/firma de Authorizer) y propaga la identidad en headers; el servicio solo lee `X-User-Id` y `X-Correlation-Id`.

| Variable | Descripción | Requerida | Default | Ejemplo |
|---|---|---|---|---|
| `SERVER_PORT` | Puerto HTTP del servicio | ❌ | `8080` | `8080` |
| `SPRING_DATASOURCE_URL` | JDBC URL de PostgreSQL | ✅ | — | `jdbc:postgresql://db:5432/cart` |
| `SPRING_DATASOURCE_USERNAME` | Usuario de la base de datos | ✅ | — | `cart` |
| `SPRING_DATASOURCE_PASSWORD` | Password de la base de datos | ✅ | — | *(secret)* |
| `PRODUCT_SERVICE_BASE_URL` | Base URL de `product-service` | ❌ | `http://localhost:8080` | `lb://productService` |
| `KAFKA_BOOTSTRAP_SERVERS` | Brokers Kafka (consumo de `product-events`) | ❌ | `localhost:9092` | `kafka:9092` |
| `EUREKA_URL` | URL del registro Eureka | ❌ | `http://localhost:8761/eureka` | `http://eureka:8761/eureka` |
| `LOGGING_LEVEL_ROOT` | Nivel de log (`INFO`, `DEBUG`) | ❌ | `INFO` | `INFO` |

*Registro:* `spring.application.name=cartService` (Eureka).

### 5.2 Perfiles y overrides

El servicio no declara perfiles Spring propios: la variación por entorno se resuelve con variables de entorno y con los valores por defecto de `application.properties`. El seeder valida `seeder.allowed-profiles` (`dev,test,local`) y está deshabilitado por defecto (`SEEDER_ENABLED=false`). No se versionan archivos de perfil ni secretos.

---

## 6. Dependencias

### 6.1 Dependencias internas (otros microservicios)

| Servicio | Para qué | Protocolo | Fallback si cae | Crítica |
|---|---|---|---|---|
| `product-service` | Validar producto, precio y stock al agregar/actualizar ítems; refrescar snapshot | HTTP/REST (`lb://productService`) | Escrituras: `503`; lecturas: servir snapshot persistido | ✅ Sí (escrituras) |

*Nota:* no hay llamada a `order-service`. En el checkout, el frontend (o el flujo de checkout) toma los ítems de `GET /api/carts` y los envía a `POST /api/orders`; `order-service` valida y recalcula todo en el servidor.

### 6.2 Dependencias externas

| Dependencia | Tipo | Para qué | Crítica | Comportamiento si cae |
|---|---|---|---|---|
| PostgreSQL | Base de datos | Persistencia del carrito | ✅ Sí | `503`, readiness en `DOWN` |
| Kafka | Mensajería | Consumo de `product-events` (precio/baja de producto) | ❌ No | El carrito opera con el snapshot persistido; el consumer group reanuda al volver |

### 6.3 Eventos publicados/consumidos

| Evento | Dirección | Trigger | Payload |
|---|---|---|---|
| `product-events` (`PRODUCT_PRICE_CHANGED`) | Consume | Cambio de precio en `product-service` | `{ productId, price, occurredAt }` |
| `product-events` (`PRODUCT_DELETED`) | Consume | Baja de producto en `product-service` | `{ productId, occurredAt }` |

*Sin eventos publicados:* el carrito no genera cambios relevantes para otros servicios; el checkout fluye por `POST /api/orders`.

---

## 7. Casos de uso y flujos

| Caso de uso | Flujo | Endpoints / eventos |
|---|---|---|
| Consultar el carrito | Recupera ítems, subtotales, contador y total del usuario autenticado | `GET /api/carts` |
| Agregar un ítem | Valida existencia, precio y stock en `product-service`, persiste el snapshot y suma la cantidad si el producto ya estaba | `POST /api/carts/items` |
| Actualizar cantidad | Revalida el stock disponible y actualiza la línea | `PATCH /api/carts/items/{productId}` |
| Quitar un ítem | Elimina la línea del carrito | `DELETE /api/carts/items/{productId}` |
| Vaciar el carrito | Elimina todos los ítems del usuario | `DELETE /api/carts` |
| Refrescar precios | `PRODUCT_PRICE_CHANGED` actualiza el snapshot y marca `priceChanged`; el usuario ve el aviso antes de confirmar | Evento `PRODUCT_PRICE_CHANGED` |
| Retirar productos dados de baja | `PRODUCT_DELETED` elimina el ítem para impedir comprar un producto inexistente | Evento `PRODUCT_DELETED` |
| Confirmar la compra | El cliente envía los ítems a `POST /api/orders`; al confirmarse el pedido se vacía el carrito | `POST /api/orders` (otro servicio) + `DELETE /api/carts` |

---

## 8. Seguridad

El servicio se ejecuta detrás del API Gateway y no valida JWT por sí mismo. El gateway valida la firma HS256 y el `iss` de Authorizer, aplica las reglas de rol y reenvía la identidad en `X-User-Id`, `X-User-Email`, `X-User-Roles` y `X-Correlation-Id`. La política por ruta está en la columna **Auth** de §2.

Controles aplicados:

- **Confianza en el borde:** una petición que omita `X-User-Id` se rechaza con `403`; el identificador de usuario nunca se toma del body ni de un parámetro de la URL.
- **Aislamiento por usuario:** todas las operaciones se resuelven contra el carrito del `X-User-Id` autenticado; no existe acceso a carritos de terceros.
- **Sin rutas administrativas:** el servicio no expone operaciones de administración.
- **Datos sensibles:** no se persisten credenciales ni datos de pago; sólo snapshots de catálogo (título, imagen, precio).
- **Secretos:** las credenciales de base y de mensajería se inyectan por variables de entorno y no se versionan.

---

## 9. Observabilidad

| Señal | Implementación |
|---|---|
| Health | `GET /actuator/health` con grupos `liveness` y `readiness`; `readiness` incluye `db` |
| Métricas | `GET /actuator/prometheus` y `/actuator/metrics`; tag `service=cartService` |
| Métricas de seeder | `seeder.rows`, `seeder.runs`, `seeder.duration`, `seeder.last.success` |
| Trazas | Exportación OTLP (`OTLP_TRACING_ENDPOINT`); muestreo configurable (`TRACING_SAMPLING_PROBABILITY`, default `0.1`) |
| Logs | Salida estructurada `logstash` a consola; nivel por `LOGGING_LEVEL_ROOT` |
| Correlación | `X-Correlation-Id` aceptado y propagado en llamadas salientes a `product-service` |
| Apagado | `server.shutdown=graceful` con `spring.lifecycle.timeout-per-shutdown-phase=30s` |

---

## 10. Pruebas

| Nivel | Herramienta | Cobertura |
|---|---|---|
| Unitarias | JUnit 5 + Mockito | Reglas del carrito (`CartServiceTest`), consumo de eventos (`ProductEventsConsumerTest`) y generación de datos (`CartDataGeneratorTest`) |
| Integración | Spring Boot Test + Testcontainers | API completa y persistencia (`CartApiIntegrationTest`), seeder (`DatabaseSeederIntegrationTest`, `SeederProfileGuardTest`) |

```powershell
Set-Location services/cart-service
.\mvnw.cmd test
```

Las pruebas de integración requieren Docker (Testcontainers). Si el daemon no está disponible, la verificación se limita a compilación y pruebas unitarias.

---

## 11. Operación local

| Aspecto | Valor |
|---|---|
| Servicio en Compose | `cart-service` |
| Puerto interno | `8080` (no se publica en el host) |
| Base de datos | `cart` (cluster PostgreSQL compartido `latiendita`) |
| Dependencias de runtime | PostgreSQL, Kafka, Eureka, `product-service` |
| Ruta en el gateway | `/api/carts/**` → `lb://cartService` |

```powershell
docker compose -f runtime/docker/compose.yaml up -d cart-service
docker compose -f runtime/docker/compose.yaml logs -f cart-service
curl http://localhost:8081/api/carts -H "Authorization: Bearer <token>"
```

Los seeds locales se habilitan con `SEEDER_ENABLED=true` y sólo se ejecutan en los perfiles `dev`, `test` o `local`.

---

## 12. Compatibilidad y evolución del contrato

- **Versionado:** las rutas se versionan por prefijo; los cambios incompatibles requieren una ruta nueva.
- **Cambios aditivos:** agregar campos opcionales a request o response no rompe consumidores; los clientes ignoran campos desconocidos.
- **Eventos:** los payloads de `product-events` evolucionan de forma aditiva; los consumidores toleran campos nuevos y descartan mensajes malformados.
- **Errores:** `ProblemDetail` y los códigos documentados son parte del contrato.
- **Persistencia:** el esquema se mantiene con `ddl-auto=update`; todo cambio de columna debe ser retrocompatible.
- **Snapshot de catálogo:** `product_title` y `image_url` se refrescan con los eventos; un cambio de formato de catálogo no requiere migrar el carrito.
- **Deprecación:** un campo o endpoint obsoleto se mantiene al menos un ciclo de release y se anuncia en esta sección antes de retirarse.

---

## 13. Referencias

- [`services/cart-service/src/main/resources/application.properties`](../../services/cart-service/src/main/resources/application.properties): configuración del servicio.
- [`services/gateway/src/main/resources/application.properties`](../../services/gateway/src/main/resources/application.properties): rutas y políticas del borde.
- [`runtime/docker/compose.yaml`](../../runtime/docker/compose.yaml): definición del runtime local.
- [`runtime/docker/.env.example`](../../runtime/docker/.env.example): variables de entorno de referencia.
- [`docs/microservicios/`](.): documentación del resto de los servicios.
