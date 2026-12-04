# Microservicio: `product-service`


## 1. Responsabilidad

Gestiona el catálogo de la tienda: productos y categorías (ABM, búsqueda, filtrado, paginación y ordenamiento) y el servicio de las imágenes de producto a través de un proxy de Azure Blob Storage. Es la única fuente de verdad sobre datos de catálogo; otros servicios (p. ej. `order-service`) la consultan por HTTP pero nunca almacenan copias propias más allá de la instantánea congelada en los ítems de un pedido. No gestiona reseñas ni valoraciones (las maneja `review-service`), ni carrito/pedidos (`order-service`), ni usuarios/autenticación (`authorizer` + gateway), ni pagos (`payment-service`).

---

## 2. Endpoints

Todas las rutas son relativas a la raíz del servicio (ej. `http://productService:8080`). El gateway enruta `/api/products/**` y `/api/categories/**` hacia este servicio.

> **Auth:** el servicio NO valida JWT ni roles; la identidad llega en headers `X-User-Id`, `X-User-Email`, `X-User-Roles` inyectados por el gateway. Los `GET` son públicos y las operaciones de escritura requieren rol `admin`, **pero esa validación la hace únicamente el gateway** (`SecurityConfig`), por lo que este servicio responde `400`/`404` y nunca `401`/`403` por auth (salvo acceso directo sin gateway, que no está soportado). El header `X-Correlation-Id` se propaga en cada request (`CorrelationIdFilter`).

| Método | Ruta | Descripción | Request | Response | Auth |
|---|---|---|---|---|---|
| `GET` | `/actuator/health` | Estado del servicio y de sus dependencias críticas (`readiness` incluye `db`) | — | `200` `{ status }` | No |
| `GET` | `/api/products` | Listado paginado de productos con filtros opcionales `q` (búsqueda por título), `categoryId`, `featured` y `sort` | — | `200` Page\<ProductDto\> | No |
| `GET` | `/api/products/{productIdOrSlug}` | Obtiene un producto por su ID numérico histórico o por su `slug` (para las rutas amigables del catálogo) | — | `200` ProductDto | No |
| `GET` | `/api/products/{productId}/image` | Sirve la imagen del producto: si `image_url` es `http(s)://` redirige (`302`); si es clave de blob, proxya los bytes con `Cache-Control: public, max-age=3600` | — | `200` binario / `302` / `404` | No |
| `POST` | `/api/products` | Crea un producto (valida SKU y slug duplicados y existencia de la categoría; genera el `slug` desde `title` si no se envía) | `ProductDto` | `201` ProductDto + `Location` | Sí (admin, vía gateway) |
| `PUT` | `/api/products` | Actualiza un producto (el ID viene en el body) | `ProductDto` | `200` ProductDto | Sí (admin, vía gateway) |
| `PUT` | `/api/products/{productId}` | Actualiza un producto (el ID de la ruta tiene prioridad) | `ProductDto` | `200` ProductDto | Sí (admin, vía gateway) |
| `DELETE` | `/api/products/{productId}` | Elimina un producto (borrado físico) | — | `204` | Sí (admin, vía gateway) |
| `GET` | `/api/products/admin/low-stock` | Productos con stock bajo para el KPI del Admin Resumen (`threshold`, `size`) | — | `200` `AdminLowStockResponse` | No |
| `GET` | `/api/products/admin/summary` | Totales del subtítulo de Admin Productos; `q` y `categoryId` filtran `totalProducts` y `totalLowStock`, `totalCategories` es global | — | `200` `AdminProductSummaryResponse` | No |
| `GET` | `/api/products/admin` | Listado paginado del ABM con `q` (título o SKU), `status` (`publicado`/`borrador`/`agotado`), `categoryId`, `page`, `size` y `sort` | — | `200` Page\<AdminProductResponse\> | No |
| `POST` | `/api/products/admin/status` | Publica o archiva productos en lote (`productIds` no vacío, `published` booleano) | `ProductStatusUpdateRequest` | `204` | Sí (admin, vía gateway) |
| `DELETE` | `/api/products/admin` | Elimina productos en lote con los IDs en el body (`productIds` no vacío) | `ProductIdsRequest` | `204` | Sí (admin, vía gateway) |
| `GET` | `/api/products/admin/export.csv` | Exporta el mismo filtrado/orden del listado como CSV (`text/csv`, cabecera + filas citadas según RFC 4180) | — | `200` CSV | No |
| `GET` | `/api/categories` | Listado paginado de categorías (`Pageable`, con `sort` validado) y filtro opcional `featured` para la Home | — | `200` Page\<CategoryDto\> | No |
| `GET` | `/api/categories/paging` | Listado paginado con `page` (default `0`) y `size` (default `10`) | — | `200` Page\<CategoryDto\> | No |
| `GET` | `/api/categories/paging-and-sorting` | Listado paginado y ordenado con `pageNo` (default `0`), `pageSize` (default `10`) y `sortBy` (default `categoryId`) | — | `200` Page\<CategoryDto\> | No |
| `GET` | `/api/categories/{categoryIdOrSlug}` | Obtiene una categoría por su ID numérico histórico o por el `slug` derivado de su nombre | — | `200` CategoryDto | No |
| `POST` | `/api/categories` | Crea una categoría (valida nombre duplicado) | `CategoryDto` | `201` CategoryDto + `Location` | Sí (admin, vía gateway) |
| `PUT` | `/api/categories` | Actualiza una categoría (el ID viene en el body) | `CategoryDto` | `200` CategoryDto | Sí (admin, vía gateway) |
| `PUT` | `/api/categories/{categoryId}` | Actualiza una categoría (el ID de la ruta tiene prioridad) | `CategoryDto` | `200` CategoryDto | Sí (admin, vía gateway) |
| `DELETE` | `/api/categories/{categoryId}` | Elimina una categoría (borrado físico) | — | `204` | Sí (admin, vía gateway) |

**Comportamiento de `sort`:** formato `propiedad` o `propiedad,asc|desc`. Propiedades permitidas en productos: `id`, `title`, `imageUrl`, `sku`, `price`, `quantity`, `categoryId`, `slug`, `subcategory`, `featured`, `published`, `originalPrice`, `fulfillment`; en categorías: `id`, `name`, `description`, `featured`. Cualquier otra (incluidos `-id` o `campo:1`) responde `400` vía `SortValidator` **antes** de llegar a JPA.

**Filtros combinables de `GET /api/products`:** `q` + `categoryId` + `featured`, y cualquier subconjunto (incluido ninguno). Se resuelven con una única query JPQL con parámetros anulables, sin inferencia de tipos ante `null`. Sin filtros, el contrato de respuesta es idéntico al histórico: `published` se acepta sólo en el body de `POST`/`PUT` y no se serializa en el catálogo.

**Filtros de las rutas admin:** `q` busca por título **o SKU**; `status` se calcula en JPQL a partir de `quantity` y `published`. Un valor de `status` fuera de `publicado`/`borrador`/`agotado` se ignora (sin filtro). `/api/products/admin/export.csv` y `/api/products/admin` comparten las mismas condiciones; los parámetros `page`/`size` del CSV se ignoran y se exportan todas las filas coincidentes.

### 2.1 Endpoints pendientes

| Método | Ruta | Descripción | Estado |
|---|---|---|---|
| `POST` | `/api/products/{productId}/images` | Subida de imágenes desde el ABM de administración (hoy la galería se envía como JSON en `POST`/`PUT /api/products`) | `<a implementar>` |

> El KPI "Stock bajo" del Admin Resumen ya está cubierto por `GET /api/products/admin/low-stock` (detalle) y por `totalLowStock` de `GET /api/products/admin/summary` (aggregate).

---

## 3. Errores

Formato de respuesta de error: **ProblemDetail (RFC 7807)**, emitido por `GlobalExceptionHandler` (mismo formato en todos los servicios):

```json
{
  "type": "about:blank",
  "title": "Producto no encontrado",
  "status": 404,
  "detail": "Producto no encontrado con id 42"
}
```

| Código | Error | Cuándo ocurre | Ejemplo de mensaje |
|---|---|---|---|
| `400` | Bad Request | Validación de campos falla (`errors` en el body) | `title: must not be blank` |
| `400` | Bad Request | `sort` con propiedad no permitida o formato inválido (`Sort inválido`) | `Propiedad de sort no soportada: 'nombre'. Use 'propiedad' o 'propiedad,asc\|desc'...` |
| `400` | Bad Request | Uso inválido de la API de Spring Data (`Solicitud inválida`) | `Unsupported property ...` |
| `404` | Not Found | Recurso inexistente (`Producto no encontrado` / `Categoría no encontrada`) | `Producto no encontrado con id 42` |
| `404` | Not Found | `GET /api/products/{id}/image` sin `image_url` o blob inexistente | *(body vacío)* |
| `409` | Conflict | SKU duplicado (`Recurso duplicado`) | `El SKU 'SKU-001' ya está en uso` |
| `409` | Conflict | Slug duplicado (`Recurso duplicado`) | `El slug 'auriculares-inalambricos' ya está en uso` |
| `409` | Conflict | Categoría duplicada (`Recurso duplicado`) | `La categoría 'Tecnología' ya existe` |
| `409` | Conflict | Conflicto de concurrencia por `@Version` (optimistic locking) | `El recurso fue modificado por otra operación; reintente la petición` |
| `409` | Conflict | Violación de restricción única (`DataIntegrityViolationException`) | `Violación de restricción única (posible carrera entre peticiones simultáneas)` |
| `500` | Internal Error | Fallo inesperado (respuesta por defecto de Spring, sin handler explícito) | `Unexpected error` |

> `401`/`403` **no se emiten desde este servicio**: las rutas autenticadas o restringidas a `admin` devuelven `401`/`403` sólo desde el gateway.

---

## 4. Modelo de datos (Entidad)

### 4.1 Entidades

#### `ProductEntity` → tabla `products`

| Campo | Tipo | PK | Nullable | Unique | Descripción |
|---|---|---|---|---|---|
| `id` | `bigserial` | ✅ | ❌ | ✅ | Identificador único |
| `title` | `varchar(255)` | ❌ | ❌ | ❌ | Título del producto (no es `@NotBlank`) |
| `image_url` | `varchar(500)` | ❌ | ❌ | ❌ | Referencia de imagen: clave de blob (`productos/<SKU>.<ext>` o `productos/<uuid>.<ext>`) o URL `http(s)` externa |
| `sku` | `varchar(100)` | ❌ | ❌ | ✅ | Código único de producto (`@NotBlank`) |
| `price` | `numeric(12,2)` | ❌ | ❌ | ❌ | Precio unitario, `>= 0`, hasta 2 decimales |
| `quantity` | `integer` | ❌ | ❌ | ❌ | Stock disponible, `>= 0` |
| `category_id` | `bigint` | ❌ | ❌ | ❌ | Referencia a `categories.id` (sin FK en JPA; se valida existencia en servicio) |
| `slug` | `varchar(255)` | ❌ | ❌ | ✅ | Identificador amigable para rutas del catálogo; se genera desde `title` (normalizando acentos) si no se envía |
| `subcategory` | `varchar(100)` | ❌ | ❌ | ❌ | Agrupación dentro de la categoría (ej. `Audio` bajo `Tecnología`) |
| `featured` | `boolean` | ❌ | ❌ | ❌ | Marca el producto para la grilla "Featured" del Home (default `false`) |
| `published` | `boolean` | ❌ | ❌ | ❌ | Estado de publicación del ABM (`true` = publicado), independiente de `featured`. Default `true` en Java (`@Builder.Default`) y en DDL (`@ColumnDefault("true")`); con `ddl-auto=update` la columna nueva se agrega con ese default y las filas existentes quedan publicadas |
| `original_price` | `numeric(12,2)` | ❌ | ❌ | ❌ | Precio anterior tachado en la tarjeta/detalle, `>= 0`, hasta 2 decimales |
| `fulfillment` | `varchar(100)` | ❌ | ❌ | ❌ | Texto de disponibilidad/envío (ej. `24/48 hs`) |
| `images_json` | `text` | ❌ | ❌ | ❌ | Galería de imágenes como array JSON de strings (`JsonListConverter`); `image_url` sigue siendo la imagen principal/proxy |
| `description_json` | `text` | ❌ | ❌ | ❌ | Párrafos de descripción como array JSON (`JsonListConverter`) |
| `highlights_json` | `text` | ❌ | ❌ | ❌ | Puntos destacados como array JSON (`JsonListConverter`) |
| `specs_json` | `text` | ❌ | ❌ | ❌ | Especificaciones como array JSON de `{label,value}` (`JsonSpecsConverter` y `ProductSpec`) |
| `version` | `bigint` | ❌ | ❌ | ❌ | Optimistic locking (`@Version`) |

#### `CategoryEntity` → tabla `categories`

| Campo | Tipo | PK | Nullable | Unique | Descripción |
|---|---|---|---|---|---|
| `id` | `bigserial` | ✅ | ❌ | ✅ | Identificador único |
| `name` | `varchar(100)` | ❌ | ❌ | ✅ | Nombre único de la categoría (`@NotBlank`) |
| `description` | `varchar(500)` | ❌ | ❌ | ❌ | Descripción de la categoría |
| `featured` | `boolean` | ❌ | ❌ | ❌ | Categoría mostrada en la Home; default `false` para filas nuevas y existentes |
| `version` | `bigint` | ❌ | ❌ | ❌ | Optimistic locking (`@Version`) |

### 4.2 Relaciones

| Relación | Tipo | Descripción |
|---|---|---|
| `Category` 1 → N `Product` | Uno-a-muchos (logical) | `products.category_id` referencia `categories.id`; la consistencia la garantiza el servicio (`validateCategory`), no una FK en la BD |

### 4.3 Reglas de negocio

| Regla | Detalle |
|---|---|
| Unicidad | `products.sku`, `products.slug` y `categories.name` no pueden repetirse (chequeo previo `existsBySku` / `existsBySlug` / `existsByName` + constraint de BD) |
| Slug | Se normaliza (`NFKD`, sin diacríticos, minúsculas, guiones) desde el `slug` provisto o, si falta, desde `title` (o `sku` como último recurso). En `update` se conserva el existente si no se envía uno nuevo |
| Referencia de categoría | Un producto con `categoryId != null` sólo se crea/actualiza si la categoría existe; si es `null` está permitido (producto sin categoría) |
| Borrado | Físico (`delete`) en ambos modelos; no hay borrado lógico ni protección de referencias hacia productos al borrar una categoría |
| Concurrencia | Ambas entidades usan `@Version`: actualizaciones concurrentes devuelven `409` |
| Ordenamiento | `sort` validado contra allowlist (`SortValidator`) antes de tocar JPA |
| Estado del ABM | `status` NO se persiste: `agotado` si `quantity <= 0` (o nulo), si no `publicado` con `published=true` y `borrador` con `published=false`. Se deriva en `AdminProductMapper.status` y se filtra en JPQL; `featured` pertenece al Home y no interviene |
| Publicación por defecto | `POST`/`PUT /api/products` aceptan `published` (booleano, `null`/ausente ⇒ `true`). El campo es de sólo escritura en `ProductDto`, por lo que el payload de `GET /api/products` no cambia |
| Imágenes | `image_url` guarda la CLAVE del blob (no la URL absoluta), de modo que el storage pueda cambiarse sin migrar el dato; el `GET .../image` resuelve clave → bytes. La galería se gestiona como JSON desde la API (§4.4); no hay seeders |

### 4.4 DTOs (contratos de API)

Campos derivados de las entidades de §4.1 y de los casos de uso de §7. Se omite `version` (auditoría interna).

| DTO | Uso | Campos | Origen / nota |
|---|---|---|---|
| `ProductDto` | `GET /api/products`, `GET /api/products/{productIdOrSlug}`, body de `POST`/`PUT /api/products` | Históricos: `productId`, `title`, `imageUrl`, `sku`, `price`, `quantity`, `categoryId`. Alias derivados: `id` (= `productId` como string), `name` (= `title`), `stock` (= `quantity`), `galleryCount`. Catálogo/detalle: `slug`, `categoryName`, `subcategory`, `featured`, `originalPrice`, `fulfillment`, `images`, `description`, `highlights`, `specs` (`[{label,value}]`) | La entidad conserva los campos históricos; el mapper agrega los alias y el `categoryName` (resuelto con `findAllById` para evitar N+1). Si `images` viene vacío, usa `imageUrl` como única imagen. `published` es de **sólo entrada** (`@JsonProperty(WRITE_ONLY)`): lo envían `POST`/`PUT` para el toggle del ABM y no aparece en la respuesta del catálogo. **No incluye** `installmentCount`, `rating`, `reviewCount` ni `soldCount`: cuotas y valoraciones quedan fuera de este servicio |
| `AdminProductResponse` | Item de `GET /api/products/admin` y filas del CSV | `productId` (string), `name`, `sku`, `category`, `price`, `stock`, `status` (`publicado`/`borrador`/`agotado`), `published` | `status` se deriva en `AdminProductMapper` con la regla de §4.3; `category` es el nombre resuelto en lote (`findAllById`) |
| `AdminProductSummaryResponse` | `GET /api/products/admin/summary` | `totalProducts`, `totalCategories`, `totalLowStock`, `lowStockThreshold` | `lowStockThreshold` es `5`; `totalLowStock` cuenta `quantity < 5` |
| `ProductStatusUpdateRequest` | Body de `POST /api/products/admin/status` | `productIds` (`@NotEmpty`), `published` (`@NotNull`) | Los IDs inexistentes se ignoran; la operación es idempotente |
| `ProductIdsRequest` | Body de `DELETE /api/products/admin` | `productIds` (`@NotEmpty`) | Borrado físico; los IDs inexistentes se ignoran |
| `CategoryDto` | `GET /api/categories[/{idOrSlug}]`, body de `POST`/`PUT /api/categories` | `categoryId` (string en JSON), `name`, `description`, `slug`, `featured`, `productCount` | `slug` se deriva del `name` con la misma normalización que el catálogo; `productCount` se calcula con `countByCategoryId`; `featured` es el flag persistido. El constructor de 3 argumentos sigue disponible para clientes internos |

> Nota de compatibilidad: el constructor de 7 argumentos de `ProductDto` (`productId, title, imageUrl, sku, price, quantity, categoryId`) se conserva para los clientes internos que aún lo usan; los campos nuevos defaultan a vacío/`false` en ese constructor. Clientes como `order-service` y `cart-service` deserializan los campos históricos sin cambios.

---

## 5. Configuración

### 5.1 Variables de entorno

| Variable | Descripción | Requerida | Default | Ejemplo |
|---|---|---|---|---|
| `SERVER_PORT` | Puerto HTTP del servicio | ❌ | `8080` | `8080` |
| `SPRING_DATASOURCE_URL` | JDBC URL de la base de datos | ✅ | — | `jdbc:postgresql://db:5432/product` |
| `SPRING_DATASOURCE_USERNAME` | Usuario de la base de datos | ✅ | — | `product` |
| `SPRING_DATASOURCE_PASSWORD` | Password de la base de datos | ✅ | — | *(secret)* |
| `EUREKA_URL` | URL del registro Eureka | ❌ | `http://localhost:8761/eureka` | `http://eureka:8761/eureka` |
| `EUREKA_ENABLED` | Habilita el registro en Eureka | ❌ | `true` | `true` |
| `AZURE_STORAGE_ENDPOINT` | Endpoint de Azure Blob Storage (Azurite en local) | ❌ | `http://localhost:10000/devstoreaccount1` | `http://azurite:10000/devstoreaccount1` |
| `AZURE_STORAGE_ACCOUNT` | Cuenta de storage | ❌ | `devstoreaccount1` | `devstoreaccount1` |
| `AZURE_STORAGE_KEY` | Key de la cuenta; **vacío ⇒ storage deshabilitado** (permite arrancar y testear sin credenciales) | ✅ (en entornos con storage) | *(vacío)* | *(secret)* |
| `AZURE_STORAGE_CONTAINER` | Container de imágenes | ❌ | `productos` | `productos` |
| `TRACING_SAMPLING_PROBABILITY` | Muestreo de tracing | ❌ | `0.1` | `0.1` |
| `OTLP_TRACING_ENDPOINT` | Endpoint OTLP de trazas | ❌ | `http://localhost:4318/v1/traces` | `http://otel:4318/v1/traces` |

### 5.2 Perfiles y overrides

El servicio no declara perfiles Spring propios: la variación por entorno se resuelve con variables de entorno y con los valores por defecto de `application.properties`. El seeder valida `seeder.allowed-profiles` (`dev,test,local`) y está deshabilitado por defecto (`SEEDER_ENABLED=false`). El storage se deshabilita dejando `AZURE_STORAGE_KEY` vacío. No se versionan archivos de perfil ni secretos.

---

## 6. Dependencias

### 6.1 Dependencias internas (otros microservicios)

| Servicio | Para qué | Protocolo | Fallback si cae | Crítica |
|---|---|---|---|---|
| `gateway` | Enruta `/api/products/**` y `/api/categories/**`, valida el JWT, inyecta `X-User-Id`/`X-User-Email`/`X-User-Roles` y propaga `X-Correlation-Id` | HTTP/REST (upstream; este servicio no lo llama) | El servicio no está expuesto directamente fuera del gateway | ✅ Sí |
| `authorizer` | Emite el JWT que el gateway valida (issuer/firma) | HTTP/REST (sólo lo consume el gateway) | Login/signup caídos → `401` en el gateway | ✅ Sí |

*Este servicio no realiza llamadas salientes a otros microservicios; es una dependencia de `order-service`, que consulta `GET /api/products/{id}` con circuit breaker + retry.*

### 6.2 Dependencias externas

| Dependencia | Tipo | Para qué | Crítica | Comportamiento si cae |
|---|---|---|---|---|
| PostgreSQL | Base de datos | Persistencia principal (`ddl-auto=update`) | ✅ Sí | `readiness` en `DOWN` (el group incluye `db`) |
| Azure Blob Storage (Azurite en local) | Almacenamiento de objetos | Imágenes de producto (`ImageStorageService`) | ❌ No | Arranque y lecturas continúan: `@PostConstruct` best-effort y `download` devuelve `404` |
| Eureka | Registro de servicios | Descubrimiento para el gateway (`spring.application.name=productService`) | ❌ No | `EUREKA_ENABLED=false` para operar sin registro |
| Collector OTLP | Observabilidad | Trazas y métricas (`/actuator/prometheus`, `/actuator/metrics`) | ❌ No | Sólo pierde observabilidad |

### 6.3 Eventos publicados/consumidos

| Evento | Dirección | Trigger | Payload |
|---|---|---|---|
| — | — | *Este servicio no publica ni consume eventos de Kafka; no tiene configuración de Kafka.* | — |

---

## 7. Casos de uso y flujos

| Caso de uso | Flujo | Endpoints / eventos |
|---|---|---|
| Explorar el catálogo | Lista paginada con búsqueda por título, filtro por categoría y destacados, con ordenamiento validado | `GET /api/products?q=&categoryId=&featured=&page=&size=&sort=` |
| Consultar un producto | Resuelve por ID numérico o slug y devuelve datos comerciales, galería, descripción, destacados y especificaciones | `GET /api/products/{productIdOrSlug}` |
| Servir imágenes | Si la referencia es una URL externa redirige; si es una clave de blob proxya los bytes con caché | `GET /api/products/{productId}/image` |
| Explorar categorías | Lista categorías paginadas, filtradas por destacadas y con conteo de productos | `GET /api/categories`, `GET /api/categories/{categoryIdOrSlug}` |
| Crear o editar un producto | Valida SKU, slug y categoría; normaliza el slug y persiste la galería y el contenido como JSON | `POST /api/products`, `PUT /api/products[/{productId}]` |
| Eliminar un producto | Borrado físico individual o masivo; los IDs inexistentes se ignoran | `DELETE /api/products/{productId}`, `DELETE /api/products/admin` |
| Publicar o archivar en lote | Actualiza el flag `published` de un conjunto de productos de forma idempotente | `POST /api/products/admin/status` |
| Buscar en el ABM y exportar | Lista administrativa filtrada por texto, estado y categoría; exporta el mismo conjunto a CSV | `GET /api/products/admin`, `GET /api/products/admin/export.csv` |
| Consultar KPIs del catálogo | Devuelve totales, productos con stock bajo y el detalle de bajo stock | `GET /api/products/admin/summary`, `GET /api/products/admin/low-stock` |
| Gestionar categorías | Alta, edición y baja de categorías; la baja se rechaza si tiene productos asociados | `POST`/`PUT`/`DELETE /api/categories` |

---

## 8. Seguridad

El servicio se ejecuta detrás del API Gateway y no valida JWT por sí mismo. El gateway valida la firma HS256 y el `iss` de Authorizer, aplica las reglas de rol y reenvía la identidad en `X-User-Id`, `X-User-Email`, `X-User-Roles` y `X-Correlation-Id`. La política por ruta está en la columna **Auth** de §2.

Controles aplicados:

- **Lectura pública:** catálogo y categorías son de consulta pública; sólo se exponen productos y campos destinados a la tienda.
- **Escritura administrativa:** `POST`/`PUT`/`DELETE` de productos y categorías exigen el rol `admin`, validado en el gateway.
- **Confianza en el borde:** el servicio no emite `401`/`403`; una petición directa sin gateway no está soportada.
- **Imágenes:** `image_url` persiste la clave del blob, no la URL absoluta, de modo que el storage pueda cambiarse sin migrar datos; las URLs externas se resuelven con redirección.
- **Secretos:** `AZURE_STORAGE_KEY` y las credenciales de base se inyectan por variables de entorno y no se versionan.

---

## 9. Observabilidad

| Señal | Implementación |
|---|---|
| Health | `GET /actuator/health` con grupos `liveness` y `readiness`; `readiness` incluye `db` |
| Métricas | `GET /actuator/prometheus` y `/actuator/metrics`; tag `service=productService` |
| Métricas de seeder | `seeder.rows`, `seeder.runs`, `seeder.duration`, `seeder.last.success` |
| Trazas | Exportación OTLP (`OTLP_TRACING_ENDPOINT`); muestreo configurable (`TRACING_SAMPLING_PROBABILITY`, default `0.1`) |
| Logs | Salida estructurada `logstash` a consola; nivel por `LOGGING_LEVEL_ROOT` |
| Correlación | `X-Correlation-Id` aceptado y propagado (`CorrelationIdFilter`) |
| Storage | La inicialización del contenedor es best-effort; una caída del storage no impide arrancar ni leer el catálogo |
| Apagado | `server.shutdown=graceful` con `spring.lifecycle.timeout-per-shutdown-phase=30s` |

---

## 10. Pruebas

| Nivel | Herramienta | Cobertura |
|---|---|---|
| Unitarias | JUnit 5 + Mockito | Reglas del catálogo y de categorías (`ProductServiceTest`, `CategoryServiceTest`), validación de `sort` (`SortValidatorTest`), modelo de catálogo (`ProductCatalogModelTest`), ABM (`AdminProductUnitTest`) y controlador de imágenes (`ProductImageControllerTest`) |
| Integración | Spring Boot Test + Testcontainers | API de productos (`ProductApiIntegrationTest`), API de categorías (`CategoryApiIntegrationTest`, `CategoryAdminApiIntegrationTest`, `CategoryLookupIntegrationTest`), catálogo público (`HomeCatalogApiIntegrationTest`), migración de destacados (`CategoryFeaturedMigrationIntegrationTest`), seeder (`DatabaseSeederIntegrationTest`, `SeederProfileGuardTest`) |

```powershell
Set-Location services/product-service
.\mvnw.cmd test
```

Las pruebas de integración requieren Docker (Testcontainers). Si el daemon no está disponible, la verificación se limita a compilación y pruebas unitarias.

---

## 11. Operación local

| Aspecto | Valor |
|---|---|
| Servicio en Compose | `product-service` |
| Puerto interno | `8080` (no se publica en el host) |
| Base de datos | `product` (cluster PostgreSQL compartido `latiendita`) |
| Dependencias de runtime | PostgreSQL, Eureka, Azure Blob Storage (Azurite en local) |
| Ruta en el gateway | `/api/products/**` y `/api/categories/**` → `lb://productService` |

```powershell
docker compose -f runtime/docker/compose.yaml up -d product-service
docker compose -f runtime/docker/compose.yaml logs -f product-service
curl http://localhost:8081/api/products?page=0&size=10
```

Azurite sirve las imágenes en local; sin `AZURE_STORAGE_KEY` el storage queda deshabilitado y las lecturas de imagen por clave devuelven `404`. Los seeds locales se habilitan con `SEEDER_ENABLED=true` y sólo se ejecutan en los perfiles `dev`, `test` o `local`.

---

## 12. Compatibilidad y evolución del contrato

- **Versionado:** las rutas se versionan por prefijo; los cambios incompatibles requieren una ruta nueva.
- **Aliases históricos:** `ProductDto` conserva `productId`, `title`, `quantity` y expone `id`, `name` y `stock`; el constructor de 7 argumentos se mantiene para clientes internos como `order-service` y `cart-service`.
- **Campos de sólo entrada:** `published` se acepta en `POST`/`PUT` y no se serializa en el catálogo público.
- **Cambios aditivos:** agregar campos opcionales a request o response no rompe consumidores; los clientes ignoran campos desconocidos.
- **Errores:** `ProblemDetail` y los códigos documentados son parte del contrato.
- **Persistencia:** el esquema se mantiene con `ddl-auto=update`; todo cambio de columna debe ser retrocompatible.
- **Imágenes:** la clave de blob es estable; cambiar de proveedor de storage no requiere migrar `image_url`.
- **Deprecación:** un campo o endpoint obsoleto se mantiene al menos un ciclo de release y se anuncia en esta sección antes de retirarse.

---

## 13. Referencias

- [`services/product-service/src/main/resources/application.properties`](../../services/product-service/src/main/resources/application.properties): configuración del servicio.
- [`services/gateway/src/main/resources/application.properties`](../../services/gateway/src/main/resources/application.properties): rutas del gateway.
- [`services/gateway/src/main/java/com/latiendita/gateway/security/SecurityConfig.java`](../../services/gateway/src/main/java/com/latiendita/gateway/security/SecurityConfig.java): política de autorización del borde.
- [`runtime/docker/compose.yaml`](../../runtime/docker/compose.yaml): definición del runtime local.
- [`runtime/docker/.env.example`](../../runtime/docker/.env.example): variables de entorno de referencia.
- [`docs/microservicios/`](.): documentación del resto de los servicios.

---

## Anexo A. Admin Categorías — contrato real

Este anexo precisa el contrato de las filas de `/api/categories` de §2 y la guarda de borrado del ABM. No cambia rutas ni verbos: el gateway sigue exigiendo `hasRole("admin")` para `POST`/`PUT`/`DELETE` en `/api/categories/**` y permite `GET` público.

### A.1 `GET /api/categories?q=&featured=&page=&size=&sort=`

Devuelve `Page<CategoryDto>` sin cambios de ruta ni de verbo. Cada elemento expone:

| Campo | Tipo | Origen |
| --- | --- | --- |
| `categoryId` | string | ID numérico serializado como texto (`ToStringSerializer`) |
| `name` | string | `name` de la categoría |
| `slug` | string | `slug` persistido; en filas anteriores a la columna se deriva de `name` con `CategoryMapper.slugify` |
| `description` | string\|null | `description` |
| `featured` | boolean | flag del Home, **no** se reutiliza como `active` |
| `active` | boolean | visibilidad en tienda; default `true` (`null` se interpreta como activo) |
| `imageUrl` | string\|null | URL de imagen; no existe endpoint de upload para categorías (`ImageStorageService` es product-only) |
| `productCount` | number | `productRepository.countByCategoryId` |
| `lowStockCount` | number | productos con `quantity < 5`: mismo umbral que `/api/products/admin/low-stock` (`ProductService.LOW_STOCK_THRESHOLD`) |

`q` filtra por nombre con substring case-insensitive y se combina con `featured`. Sin filtros el listado conserva el comportamiento histórico (`findAll`/`findByFeatured`). `sort` mantiene `SortValidator` y la allowlist `id`, `name`, `description`, `featured`; cualquier otra propiedad o formato responde `400` con `ProblemDetail` (`Sort inválido`).

### A.2 Escritura y persistencia

- `POST /api/categories` → `201` + `Location`. Deriva el `slug` de `name` y lo guarda; acepta `active` e `imageUrl` (ausentes ⇒ `active=true`, `imageUrl=null`).
- `PUT /api/categories[/{categoryId}]` → `200`. Actualiza `active` e `imageUrl`; conserva el `slug` persistido cuando el body no envía otro valor y lo materializa desde `name` en filas legacy con `slug` nulo.
- `DELETE /api/categories/{categoryId}` → `204` sólo cuando `productCount = 0`. Con productos asociados responde `409` con `ProblemDetail` (`title: "Categoría en uso"`) y **no** borra ni reasigna productos; no hay borrado en cascada.
- Esquema vía `ddl-auto=update` (sin Flyway): columnas nuevas `active` (`boolean default true`, no nula), `image_url` y `slug` (ambas anulables). Las filas existentes no cambian de visibilidad.

### A.3 Errores

Se conserva el `ProblemDetail` de `GlobalExceptionHandler`: `404` para `CategoryNotFoundException`, `409` para `DuplicateCategoryException` (`Recurso duplicado`), `409` para `CategoryHasProductsException` (`Categoría en uso`), `400` para validación de Bean Validation y `400` para `InvalidSortException`.
