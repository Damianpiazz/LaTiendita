# Azurite

Azurite no se desarrolla en este repositorio: se opera como un contenedor del stack local y se integra en un único punto del backend, `product-service`. La aplicación no habla con Azurite desde el navegador: sube y sirve las imágenes a través de su propia API HTTP, de modo que el emulador queda como detalle de infraestructura. Este documento describe la configuración del contenedor, el contrato de almacenamiento, los flujos de subida y entrega, y qué cambia al migrar a una cuenta real de Azure.

---

## 1. Responsabilidad y contexto delimitado

Azurite es el **almacenamiento de objetos** del entorno local. Su única responsabilidad es persistir blobs y devolverlos por clave, con el protocolo de Azure Blob Storage.

**Pertenece a Azurite:**

- Almacenar los binarios de las imágenes del catálogo.
- Persistir el `Content-Type` de cada blob.
- Exponer el endpoint compatible con Azure Blob Storage en `127.0.0.1:10000`.
- Conservar los datos entre reinicios del contenedor mediante un volumen.

**No pertenece a Azurite:**

- La validación del archivo (tipo, tamaño): la aplica `ProductImageController`.
- La autorización de la subida: la aplica el gateway (`ROLE_ADMIN` sobre `/api/products/admin/**`).
- La decisión de qué imagen corresponde a qué producto: vive en PostgreSQL (`product.image_url`, `product.images_json`).
- La entrega pública de la imagen: la hace `product-service` como proxy; el navegador nunca accede a Azurite.
- Mensajería o tablas: el contenedor corre solo `azurite-blob`, no los servicios de queue ni table.

El contrato entre la aplicación y el storage es una **clave** (`productos/<uuid>.<ext>`), no una URL absoluta. Esa decisión mantiene el dato portable: el mismo registro sirve apuntando a Azurite o a Azure.

---

## 2. Arquitectura e integración

| Componente | Rol en la integración |
|---|---|
| `azurite` (contenedor) | Emulador de Blob Storage. Corre en modo *blob-only*. |
| Volumen `azurite-data` | Persiste `/data` (contenedores y blobs) entre reinicios. |
| `product-service` | Único consumidor. Usa el SDK `azure-storage-blob` con credencial de clave compartida. |
| `ImageStorageService` | Encapsula el cliente de blobs: crear contenedor, subir, descargar, borrar. |
| `ProductImageController` | API HTTP de subida y entrega; traduce entre la clave y los bytes. |
| PostgreSQL (`product`) | Guarda la referencia (`image_url`) y la galería (`images_json`), nunca el binario. |
| Gateway | Enruta `/api/products/**` y aplica la política de rol para el upload. |

```mermaid
flowchart LR
    ADM["Admin / Frontend"] -->|"POST /api/products/admin/images"| GW["Gateway"]
    GW -->|"ROLE_ADMIN"| PS["product-service"]
    PS -->|"upload / download"| ISS["ImageStorageService"]
    ISS -->|"SDK azure-storage-blob"| AZ[("Azurite :10000")]
    PS -->|"guarda clave"| DB[("PostgreSQL product")]
    PUB["Navegador"] -->|"GET /api/products/images/{key}"| GW
    GW -->|"GET /api/products/{id}/image"| PS
    PS -->|"download"| ISS
    ISS --> AZ
```

`azurite` publica solo `127.0.0.1:10000:10000`: el puerto existe para herramientas locales de inspección, no para el frontend. Dentro de la red Docker, `product-service` lo alcanza como `http://azurite:10000/devstoreaccount1`.

---

## 3. Configuración del servicio

Definición en `runtime/docker/compose.yaml`:

| Aspecto | Valor |
|---|---|
| Imagen | `mcr.microsoft.com/azure-storage/azurite:3.38.0` |
| Comando | `azurite-blob --blobHost 0.0.0.0 --blobPort 10000 --location /data --loose` |
| Modo | Solo Blob (`azurite-blob`); sin Queue ni Table |
| Puerto publicado | `127.0.0.1:10000:10000` (loopback) |
| Volumen | `azurite-data:/data` |
| Reinicio | `unless-stopped` |
| Healthcheck | `GET http://127.0.0.1:10000/devstoreaccount1?comp=list`; un `403` cuenta como vivo |

Notas de configuración:

- **`--loose`** relaja las validaciones de nombres y metadatos. Permite trabajar con nombres de contenedor/blob y encabezados que el emulador estricto rechazaría, a costa de no replicar al 100 % las restricciones de Azure. Es una comodidad de desarrollo, no un modo recomendado para validar compatibilidad fina.
- El healthcheck no espera un `200`: una lista anónima responde `403` justamente porque el contenedor existe y exige credencial. El `403` prueba que el puerto responde.
- `product-service` **no** depende de `azurite` en `depends_on` (solo depende de Postgres, Kafka y Eureka). Por eso el almacenamiento se verifica de forma *best-effort* al arrancar y se reintenta en cada subida.

---

## 4. Contrato de almacenamiento

| Elemento | Definición |
|---|---|
| Cuenta local | `devstoreaccount1` |
| Endpoint local | `http://azurite:10000/devstoreaccount1` (en Docker) / `http://localhost:10000/devstoreaccount1` (host) |
| Contenedor | `productos` |
| Clave del blob | `productos/<uuid>.<ext>` |
| Extensión | Derivada del nombre original, en minúsculas y solo `[a-z0-9]` |
| `Content-Type` | El `Content-Type` del archivo subido, si viene informado |
| Sobrescritura | Sí: `upload(..., overwrite=true)` reemplaza el blob si la clave ya existe |
| Borrado | `deleteIfExists`, idempotente |

La clave se genera con `ImageStorageService.newKey`:

```text
productos/8f14e45f-ceea-467f-a3f1-2f0f9c9d1a2b.png
```

El registro del producto guarda esa clave en `product.image_url` (máximo 500 caracteres). La galería se guarda en `product.images_json` como lista de referencias. El binario **nunca** se guarda en PostgreSQL.

El upload devuelve un contrato estable para el formulario de administración:

```json
{
  "key": "productos/8f14e45f-ceea-467f-a3f1-2f0f9c9d1a2b.png",
  "url": "/api/products/images/productos/8f14e45f-ceea-467f-a3f1-2f0f9c9d1a2b.png"
}
```

`url` es relativa a propósito: funciona igual en local y en producción porque el gateway ya enruta `/api/products/**`.

---

## 5. Configuración de la aplicación

`product-service` configura el storage por propiedades, con defaults pensados para desarrollo:

| Propiedad | Variable | Default | Uso |
|---|---|---|---|
| `app.storage.endpoint` | `AZURE_STORAGE_ENDPOINT` | `http://localhost:10000/devstoreaccount1` | Endpoint del servicio de blobs. |
| `app.storage.account` | `AZURE_STORAGE_ACCOUNT` | `devstoreaccount1` | Nombre de cuenta de la credencial compartida. |
| `app.storage.key` | `AZURE_STORAGE_KEY` | *(vacío)* | Clave de la cuenta. Vacía deshabilita el storage. |
| `app.storage.container` | `AZURE_STORAGE_CONTAINER` | `productos` | Contenedor donde viven los blobs. |

En Docker, `compose.yaml` inyecta el endpoint interno y la clave pública de desarrollo de Azurite. La clave de desarrollo es pública por diseño del emulador:

```text
Eby8vdM02xNOcqFlqUwJPLlmEtlCDXJ1OUzFT50uSRZ6IFsuFq2UVErCz4I6tq/K1SZFPTOtr/KBHBeksoGMGw==
```

**Storage deshabilitado:** si `app.storage.key` está vacía, `ImageStorageService` arranca con `container = null`, registra una advertencia y opera en modo degradado:

- `download(...)` devuelve `Optional.empty()` → la API responde `404`.
- `upload(...)` lanza `IllegalStateException` → la subida falla con error de servidor.
- `delete(...)` devuelve `false`.

Esto permite levantar el servicio y correr pruebas sin credenciales, pero **no** es un modo funcional para el catálogo con imágenes.

**Verificación del contenedor:** en `@PostConstruct`, `ensureContainer()` ejecuta `createIfNotExists()`. Si falla, registra el error y continúa: el storage caído no impide el arranque ni saca al servicio de readiness, con el mismo criterio que Kafka. La verificación se reintenta en cada operación.

---

## 6. Flujos

### 6.1 Subida (solo admin)

```mermaid
sequenceDiagram
    participant FE as Admin / Frontend
    participant GW as Gateway
    participant PS as product-service
    participant AZ as Azurite
    FE->>GW: POST /api/products/admin/images (multipart file)
    GW->>GW: valida JWT y ROLE_ADMIN
    GW->>PS: forward multipart
    PS->>PS: valida no vacío, image/* y máximo 5 MB
    PS->>PS: newKey(originalFilename)
    PS->>AZ: createIfNotExists + upload(overwrite)
    PS->>AZ: setHttpHeaders(Content-Type)
    PS-->>FE: key + url "/api/products/images/{key}"
    FE->>PS: PUT/POST del producto con imageUrl = url
```

Validaciones de `POST /api/products/admin/images`:

| Regla | Resultado |
|---|---|
| Archivo vacío | `IllegalArgumentException`: `El archivo de imagen está vacío` |
| `Content-Type` distinto de `image/*` | `IllegalArgumentException`: `El archivo debe ser una imagen` |
| Tamaño mayor a 5 MB | `IllegalArgumentException`: `La imagen no puede superar los 5 MB` |
| Sin `ROLE_ADMIN` | `403` en el gateway |

El límite es `5 * 1024 * 1024` bytes (5 MiB).

### 6.2 Entrega por clave

`GET /api/products/images/{*key}` sirve cualquier imagen del catálogo:

1. Quita una barra inicial si la hay.
2. Exige el prefijo `productos/` y rechaza `..` → si no, `400`.
3. Descarga el blob; si no existe, `404`.
4. Responde los bytes con `Cache-Control: public, max-age=3600` y el `Content-Type` del blob (o `application/octet-stream` si falta).

La comprobación de prefijo y la ausencia de `..` evitan escapar del contenedor de blobs mediante una clave manipulada.

### 6.3 Entrega por producto

`GET /api/products/{productId}/image` resuelve la referencia guardada:

| `image_url` | Respuesta |
|---|---|
| Vacío o nulo | `404` |
| `http://...` o `https://...` | `302 Found` hacia esa URL externa |
| Clave de blob | Proxy de los bytes, con cache de 1 hora |
| Clave inexistente | `404` |

La rama de redirección es la que usan los productos sembrados: el seeder genera URLs externas de ejemplo (`https://images.example.test/...`), no blobs en Azurite. Un producto con imagen subida por el admin usa la rama de proxy.

### 6.4 Borrado

`ImageStorageService.delete(key)` existe y es idempotente, pero **no está invocado** en el flujo de negocio. Eliminar un producto en PostgreSQL no elimina sus blobs; el archivo queda huérfano en Azurite (ver §12).

---

## 7. Seguridad

| Control | Estado actual |
|---|---|
| Credencial | Clave compartida de cuenta (`StorageSharedKeyCredential`). |
| Clave local | Pública, la de desarrollo de Azurite; no es un secreto. |
| Exposición de red | `127.0.0.1:10000` únicamente; no se publica en la red externa. |
| Acceso desde el navegador | Ninguno: todo pasa por `product-service` y el gateway. |
| Acceso anónimo a blobs | Bloqueado; el healthcheck obtiene `403`. |
| Autorización de escritura | `ROLE_ADMIN` en el gateway sobre `/api/products/admin/**`. |
| Validación de contenido | `image/*`, no vacío, máximo 5 MiB. |
| Path traversal | Prefijo `productos/` obligatorio y rechazo de `..`; cubierto por prueba. |
| TLS | No: HTTP claro dentro de la red Docker local. |
| ACL por blob / SAS | No se usan. El contenedor es privado y el acceso es por clave de cuenta. |
| Acceso público al contenedor | No se habilita; no hace falta porque la entrega es por proxy. |

**Sobre la clave de desarrollo:** es pública y conocida, válida solo para Azurite. En una cuenta real, la clave es un secreto de alta sensibilidad y debe inyectarse por un gestor de secretos, nunca por `compose.yaml` ni por el repositorio. El emulador no valida TLS ni impone las políticas de red de Azure.

---

## 8. Persistencia y ciclo de vida

| Aspecto | Comportamiento |
|---|---|
| Volumen | `azurite-data:/data`, nombrado por Compose. |
| Alcance | Sobrevive a `restart`, `stop` y `down`. Se pierde con `down -v` o al eliminar el volumen. |
| Creación del contenedor | `createIfNotExists` en el arranque (best-effort) y antes de cada upload. |
| Idempotencia | Subir la misma clave sobrescribe; borrar una clave inexistente no falla. |
| Huérfanos | Borrar un producto no borra su blob: `delete` no se invoca en el flujo. |
| Políticas de ciclo de vida | No configuradas. Azurite no aplica reglas de retención ni tiering. |
| Respaldo | Copiar el volumen o los blobs con herramientas de Azure Storage; no hay backup automático. |

Si se borra el volumen, las referencias en PostgreSQL quedan apuntando a blobs inexistentes y la API responde `404` para esas imágenes. Es un estado recuperable solo volviendo a subir los archivos.

---

## 9. Observabilidad y operación

| Señal | Cómo obtenerla |
|---|---|
| Estado del contenedor | `docker compose -f runtime/docker/compose.yaml ps azurite` |
| Logs | `docker compose -f runtime/docker/compose.yaml logs -f azurite` |
| Salud | Healthcheck del compose (una respuesta HTTP, aunque sea `403`) |
| Contenedor verificado por la app | Log `Container de imágenes OK: productos` |
| Storage inaccesible al arrancar | Log `No se pudo verificar el container de imágenes (¿storage caído?)` |
| Storage deshabilitado | Log `app.storage.key vacío: storage de imágenes DESHABILITADO` |

`product-service` no expone métricas propias de storage en Actuator: su healthcheck es el health estándar del servicio y **no** incluye una verificación de Azurite. La salud del almacenamiento se deduce de los logs y de una subida/lectura de prueba.

Herramientas de inspección desde el host:

```powershell
# Listar contenedores (Azure CLI con el emulador)
az storage container list `
  --connection-string "DefaultEndpointsProtocol=http;AccountName=devstoreaccount1;AccountKey=Eby8vdM02xNOcqFlqUwJPLlmEtlCDXJ1OUzFT50uSRZ6IFsuFq2UVErCz4I6tq/K1SZFPTOtr/KBHBeksoGMGw==;BlobEndpoint=http://127.0.0.1:10000/devstoreaccount1;"

# Ver el healthcheck tal cual lo hace Compose (403 esperado)
curl.exe -i "http://127.0.0.1:10000/devstoreaccount1?comp=list"
```

También sirve Azure Storage Explorer apuntando al endpoint local con la misma cadena de conexión.

| Operación | Acción |
|---|---|
| Reiniciar Azurite | `docker compose ... restart azurite` |
| Borrar todo el almacenamiento | `docker compose ... down` y eliminar el volumen `azurite-data` |
| Recrear el contenedor de blobs | Subir una imagen o reiniciar `product-service`; `createIfNotExists` lo recrea |

---

## 10. Pruebas

| Nivel | Cobertura |
|---|---|
| Unitaria (`ProductImageControllerTest`) | Subida válida devuelve `key` y URL relativa; rechazo de archivo vacío y de tipo no-imagen; entrega por clave con `Content-Type`; rechazo de claves fuera de `productos/` y con `..`. |
| Integración con Azurite | **No existe.** No hay Testcontainers ni prueba contra el emulador. |
| Integración de producto | Las pruebas de catálogo usan URLs de imagen, no blobs reales. |

```powershell
Set-Location services/product-service
.\mvnw.cmd -Dtest=ProductImageControllerTest test
```

Prueba de humo manual del circuito completo (con el stack levantado):

```powershell
# 1. Login admin y subida (requiere token con ROLE_ADMIN)
curl.exe -X POST http://localhost:8081/api/products/admin/images `
  -H "Authorization: Bearer <token>" `
  -F "file=@C:\ruta\foto.png"

# 2. Recuperar la imagen por la clave devuelta
curl.exe -i http://localhost:8081/api/products/images/productos/<uuid>.png

# 3. Verificar que una clave fuera del prefijo se rechaza
curl.exe -i http://localhost:8081/api/products/images/otro/archivo.png
```

Las pruebas unitarias mockean `ImageStorageService`; por eso no detectan un endpoint o una credencial mal configurada. Esa verificación requiere el emulador o Azure real.

---

## 11. Migración a Azure real

El código usa el SDK oficial y una credencial de clave compartida, así que el cambio es de configuración, no de lógica:

| Variable | Azurite | Azure real |
|---|---|---|
| `AZURE_STORAGE_ENDPOINT` | `http://azurite:10000/devstoreaccount1` | `https://<cuenta>.blob.core.windows.net` |
| `AZURE_STORAGE_ACCOUNT` | `devstoreaccount1` | Nombre de la cuenta |
| `AZURE_STORAGE_KEY` | Clave pública de desarrollo | Clave de la cuenta, desde un gestor de secretos |
| `AZURE_STORAGE_CONTAINER` | `productos` | El mismo nombre o el definido en la cuenta |

Consideraciones:

- El endpoint de Azure **no** incluye el nombre de cuenta en la ruta; el de Azurite sí. Es la diferencia de formato que hay que respetar.
- El contenedor se crea con `createIfNotExists` al arrancar. Si la identidad no tiene permiso de creación, el error se loguea y el servicio sigue; la subida fallará hasta que el contenedor exista.
- El contenedor debe ser **privado**: la entrega pública se hace por el proxy de `product-service`, no por acceso anónimo al blob.
- La credencial de clave compartida es la más simple, pero no la recomendada. Migrar a identidad administrada (o SAS de corta duración) requiere cambiar `ImageStorageService`, porque hoy construye `StorageSharedKeyCredential` de forma explícita.
- Falta definir política de ciclo de vida, redundancia (LRS/ZRS/GRS) y backup. No están en el código ni en el compose.
- La clave real nunca debe quedar en `compose.yaml` ni en el repositorio.

---

## 12. Limitaciones

- **Un solo nodo y sin réplica:** Azurite es un emulador de desarrollo; no ofrece alta disponibilidad ni durabilidad comparable a Azure.
- **Sin TLS:** tráfico HTTP claro dentro de la red Docker.
- **Clave pública:** la credencial local es conocida y no sirve como modelo de seguridad.
- **Solo Blob:** no se emulan Queue ni Table; el proyecto no los usa, pero no están disponibles si se necesitan.
- **`--loose`:** relaja validaciones y puede aceptar nombres o metadatos que Azure rechazaría.
- **Sin políticas de ciclo de vida:** no hay retención, tiering ni borrado automático.
- **Blobs huérfanos:** eliminar un producto no elimina su imagen; `ImageStorageService.delete` no se invoca en el flujo.
- **Sin prueba de integración:** el contrato con el emulador no está cubierto por Testcontainers; un cambio de endpoint o credencial solo se detecta manualmente.
- **Imágenes sembradas externas:** el seeder usa `https://images.example.test/...`, un dominio de ejemplo que no resuelve. Los productos sembrados responden `302` hacia una URL muerta hasta que se les sube una imagen real.
- **Sin CDN ni transformaciones:** la entrega es un proxy directo con cache de 1 hora; no hay redimensionado ni optimización.
- **Acoplamiento al SDK:** la versión de `azure-storage-blob` es fija (`12.30.0`) porque Spring Boot no gestiona el BOM de Azure; actualizarla es una decisión explícita.

---

## 13. Referencias

- [`runtime/docker/compose.yaml`](../../runtime/docker/compose.yaml): servicio `azurite`, volumen `azurite-data` y variables de `product-service`.
- [`runtime/docker/.env.example`](../../runtime/docker/.env.example): `AZURE_STORAGE_KEY` documentada.
- [`services/product-service/src/main/resources/application.properties`](../../services/product-service/src/main/resources/application.properties): propiedades `app.storage.*`.
- [`services/product-service/pom.xml`](../../services/product-service/pom.xml): dependencia `azure-storage-blob` `12.30.0`.
- [`services/product-service/src/main/java/com/latiendita/productService/storage/ImageStorageService.java`](../../services/product-service/src/main/java/com/latiendita/productService/storage/ImageStorageService.java): cliente de blobs, claves y modo deshabilitado.
- [`services/product-service/src/main/java/com/latiendita/productService/product/ProductImageController.java`](../../services/product-service/src/main/java/com/latiendita/productService/product/ProductImageController.java): subida, entrega por clave y por producto.
- [`services/product-service/src/test/java/com/latiendita/productService/product/ProductImageControllerTest.java`](../../services/product-service/src/test/java/com/latiendita/productService/product/ProductImageControllerTest.java): cobertura unitaria del contrato HTTP.
- [`docs/microservicios/product-service.md`](../microservicios/product-service.md): contrato completo del servicio que consume el storage.
