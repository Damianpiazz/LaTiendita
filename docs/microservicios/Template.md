# Microservicio: `<nombre>`

> **Estado:** `<implementado>`. `<Una línea con el propósito del servicio y su lugar en la arquitectura.>`

Documentación de referencia del servicio: contexto delimitado, contrato HTTP, modelo de datos, mensajería, seguridad, observabilidad, pruebas y operación local. Las rutas indicadas son relativas a la raíz del servicio; en el entorno local el acceso público se realiza a través del API Gateway.

---

## 1. Responsabilidad y contexto delimitado

`<Párrafo de 2 a 4 líneas: qué problema resuelve el servicio, qué datos posee y cuál es su límite de responsabilidad.>`

**Pertenece a este servicio:**

- `<Responsabilidad principal 1>`
- `<Responsabilidad principal 2>`

**No pertenece a este servicio:**

- `<Responsabilidad de otro servicio, indicando cuál>`
- `<Dato que el servicio sólo referencia, nunca copia>`

---

## 2. API HTTP

### 2.1 Convenciones

| Convención | Definición |
|---|---|
| Base URL local | `http://localhost:<puerto>` (interno `8080`) |
| Entrada pública | API Gateway, prefijo `<prefijo>` |
| Identidad | Headers `X-User-Id`, `X-User-Email`, `X-User-Roles`, inyectados por el gateway desde el JWT de Authorizer |
| Correlación | Header `X-Correlation-Id`, aceptado y propagado |
| Autenticación | El servicio no valida JWT; delega en el gateway y confía en los headers de identidad |
| Formato de error | `ProblemDetail` (RFC 7807) |
| Fechas | ISO-8601 en UTC |
| Paginación | Cuando aplica, paginación de Spring (`page` base 0, `size`, `sort`) |
| Idempotencia | `<Indicar endpoints idempotentes y su clave, o "no aplica">` |

### 2.2 Endpoints

| Método | Ruta | Descripción | Request | Response | Auth |
|---|---|---|---|---|---|
| `GET` | `/actuator/health` | Estado del servicio y de sus dependencias críticas | — | `200` `{ status }` | No |
| `GET` | `/api/<recurso>` | `<Descripción>` | — | `200` `<Dto>` | `<Sí/No>` |
| `POST` | `/api/<recurso>` | `<Descripción>` | `<RequestDto>` | `201` `<Dto>` | `<Sí/No>` |
| `PATCH` | `/api/<recurso>/{id}` | `<Descripción>` | `<RequestDto>` | `200` `<Dto>` | `<Sí/No>` |
| `DELETE` | `/api/<recurso>/{id}` | `<Descripción>` | — | `204` | `<Sí/No>` |

### 2.3 DTOs

| DTO | Uso | Campos | Notas |
|---|---|---|---|
| `<RequestDto>` | `<Endpoint>` | `<campo1>`, `<campo2>` | `<Validaciones>` |
| `<ResponseDto>` | `<Endpoint>` | `<campo1>`, `<campo2>`, `<campo3>` | `<Campos computados o derivados>` |

---

## 3. Errores

Formato de respuesta: **ProblemDetail (RFC 7807)**, emitido por el `GlobalExceptionHandler` del servicio.

```json
{
  "type": "about:blank",
  "title": "Resource not found",
  "status": 404,
  "detail": "Resource with id 42 not found"
}
```

| Código | Error | Cuándo ocurre | Ejemplo de mensaje |
|---|---|---|---|
| `400` | Bad Request | Validación de campos o parámetros inválidos | `Email must be valid` |
| `401` | Unauthorized | Token ausente o inválido | `Missing Authorization header` |
| `403` | Forbidden | Identidad ausente o rol insuficiente | `Missing gateway identity header` |
| `404` | Not Found | Recurso inexistente | `Resource with id 42 not found` |
| `409` | Conflict | Regla de negocio violada o concurrencia | `Resource already exists` |
| `422` | Unprocessable Entity | Entidad válida pero no procesable | `Resource is not in a valid state` |
| `500` | Internal Server Error | Fallo inesperado | `Unexpected error` |
| `503` | Service Unavailable | Dependencia crítica no disponible | `Resource service is not available` |

---

## 4. Modelo de datos

### 4.1 Entidades

#### `<Entidad>` → tabla `<tabla>`

| Campo | Tipo | PK | Nullable | Unique | Descripción |
|---|---|---|---|---|---|
| `id` | `UUID` | ✅ | ❌ | ✅ | Identificador único |
| `<campo>` | `<tipo>` | ❌ | `<✅/❌>` | `<✅/❌>` | `<Descripción>` |
| `created_at` | `timestamptz` | ❌ | ❌ | ❌ | Fecha de creación (auditoría) |
| `updated_at` | `timestamptz` | ❌ | ❌ | ❌ | Fecha de modificación (auditoría) |
| `version` | `bigint` | ❌ | ❌ | ❌ | Bloqueo optimista (`@Version`), cuando aplica |

### 4.2 Relaciones

| Relación | Tipo | Descripción |
|---|---|---|
| `<Entidad>` 1 → N `<Entidad>` | Uno-a-muchos | `<Descripción>` |
| `<Entidad>` N → 1 `<Servicio>.<Recurso>` | Muchos-a-uno (referencia) | `<Sin FK física: el recurso vive en otro servicio>` |

### 4.3 Reglas de negocio

| Regla | Detalle |
|---|---|
| Unicidad | `<Restricciones únicas>` |
| Validaciones | `<Rangos, formatos y obligatoriedad>` |
| Estados | `<Máquina de estados o transiciones permitidas>` |
| Borrado | `<Físico o lógico, y su efecto>` |
| Concurrencia | `<Bloqueo optimista u otra estrategia>` |
| Consistencia | `<Invariantes que el servicio garantiza>` |

---

## 5. Configuración

### 5.1 Variables de entorno

| Variable | Descripción | Requerida | Default | Ejemplo |
|---|---|---|---|---|
| `SERVER_PORT` | Puerto HTTP del servicio | ❌ | `8080` | `8080` |
| `SPRING_DATASOURCE_URL` | JDBC URL de PostgreSQL | ✅ | — | `jdbc:postgresql://db:5432/<base>` |
| `SPRING_DATASOURCE_USERNAME` | Usuario de la base de datos | ✅ | — | `<usuario>` |
| `SPRING_DATASOURCE_PASSWORD` | Password de la base de datos | ✅ | — | *(secret)* |
| `KAFKA_BOOTSTRAP_SERVERS` | Brokers de Kafka | ❌ | `localhost:9092` | `kafka:9092` |
| `EUREKA_URL` | URL del registro Eureka | ❌ | `http://localhost:8761/eureka` | `http://eureka:8761/eureka` |
| `EUREKA_ENABLED` | Habilita el registro en Eureka | ❌ | `true` | `true` |
| `TRACING_SAMPLING_PROBABILITY` | Muestreo de trazas | ❌ | `0.1` | `0.1` |
| `OTLP_TRACING_ENDPOINT` | Endpoint OTLP de trazas | ❌ | `http://localhost:4318/v1/traces` | `http://otel:4318/v1/traces` |
| `LOGGING_LEVEL_ROOT` | Nivel de log | ❌ | `INFO` | `INFO` |

### 5.2 Perfiles y overrides

El servicio no declara perfiles Spring propios: la variación por entorno se resuelve con variables de entorno y con los valores por defecto de `application.properties`. Los seeds de base de datos, cuando existen, validan `seeder.allowed-profiles` (`dev,test,local`) y están deshabilitados por defecto (`SEEDER_ENABLED=false`). No se versionan archivos de perfil ni secretos.

---

## 6. Dependencias y mensajería

### 6.1 Dependencias internas

| Servicio | Para qué | Protocolo | Fallback si cae | Crítica |
|---|---|---|---|---|
| `gateway` | Enrutamiento, validación de JWT y propagación de identidad | HTTP (upstream) | El servicio no se expone fuera del gateway | ✅ Sí |
| `<servicio>` | `<Para qué>` | HTTP/REST | `<Comportamiento>` | `<✅/❌>` |

### 6.2 Dependencias externas

| Dependencia | Tipo | Para qué | Crítica | Comportamiento si cae |
|---|---|---|---|---|
| PostgreSQL | Base de datos | Persistencia principal | ✅ Sí | `503`; `readiness` en `DOWN` |
| Kafka | Mensajería | Eventos de dominio | ❌ No | El outbox retiene eventos y el relay reintenta al volver |
| Eureka | Registro | Descubrimiento para el gateway | ❌ No | `EUREKA_ENABLED=false` permite operar sin registro |

### 6.3 Eventos

| Evento | Dirección | Trigger | Payload |
|---|---|---|---|
| `<EVENTO>` | Publica / Consume | `<Cuándo>` | `<Estructura del payload>` |

### 6.4 Resiliencia

`<Timeouts, reintentos, circuit breaker y política de degradación aplicados a las dependencias salientes.>`

---

## 7. Casos de uso y flujos

| Caso de uso | Flujo | Endpoints / eventos |
|---|---|---|
| `<Caso de uso>` | `<Pasos o comportamiento esperado>` | `<Endpoints o eventos involucrados>` |

---

## 8. Seguridad

El servicio se ejecuta detrás del API Gateway y no valida JWT por sí mismo. El gateway valida la firma HS256 y el `iss` de Authorizer, aplica las reglas de rol y reenvía la identidad en `X-User-Id`, `X-User-Email`, `X-User-Roles` y `X-Correlation-Id`. La política por ruta está en la columna **Auth** de §2.

Controles aplicados:

- **Confianza en el borde:** una petición que omita `X-User-Id` se rechaza; el identificador de usuario nunca se toma del body.
- **Autorización administrativa:** las rutas administrativas exigen el rol `admin`, validado en el gateway.
- **Datos sensibles:** no se exponen secretos ni campos internos; los logs no incluyen credenciales.
- **Secretos:** se inyectan por variables de entorno y no se versionan. Cada servicio usa credenciales dedicadas para su base.

---

## 9. Observabilidad

| Señal | Implementación |
|---|---|
| Health | `GET /actuator/health` con grupos `liveness` y `readiness`; `readiness` incluye `db` |
| Métricas | `GET /actuator/prometheus` y `/actuator/metrics`; tag `service=<spring.application.name>` |
| Trazas | Exportación OTLP (`OTLP_TRACING_ENDPOINT`); muestreo configurable (`TRACING_SAMPLING_PROBABILITY`) |
| Logs | Salida estructurada `logstash` a consola; nivel por `LOGGING_LEVEL_ROOT` |
| Correlación | `X-Correlation-Id` aceptado y propagado en llamadas salientes |
| Apagado | `server.shutdown=graceful` con `spring.lifecycle.timeout-per-shutdown-phase=30s` |

`<Métricas de negocio, contadores o particularidades de observabilidad del servicio.>`

---

## 10. Pruebas

| Nivel | Herramienta | Cobertura |
|---|---|---|
| Unitarias | JUnit 5 + Mockito | `<Reglas y servicios de dominio>` |
| Integración | Spring Boot Test + Testcontainers | `<API, persistencia y mensajería>` |

```powershell
Set-Location services/<nombre>
.\mvnw.cmd test
```

Las pruebas de integración requieren Docker (Testcontainers). Si el daemon no está disponible, la verificación se limita a compilación y pruebas unitarias.

---

## 11. Operación local

| Aspecto | Valor |
|---|---|
| Servicio en Compose | `<nombre>` |
| Puerto interno | `8080` |
| Base de datos | `<base>` |
| Dependencias de runtime | `<PostgreSQL, Kafka, Eureka, otros>` |
| Ruta en el gateway | `<prefijo>` → `<destino>` |

```powershell
docker compose -f runtime/docker/compose.yaml up -d <nombre>
docker compose -f runtime/docker/compose.yaml logs -f <nombre>
curl http://localhost:8081/actuator/health
```

`<Pasos específicos: seeds, storage, credenciales externas o túneles.>`

---

## 12. Compatibilidad y evolución del contrato

- **Versionado:** las rutas se versionan por prefijo; los cambios incompatibles requieren una ruta nueva.
- **Cambios aditivos:** agregar campos opcionales a request o response no rompe consumidores; los clientes ignoran campos desconocidos.
- **Eventos:** los payloads evolucionan de forma aditiva; los consumidores toleran campos nuevos y descartan mensajes malformados.
- **Errores:** `ProblemDetail` y los códigos documentados son parte del contrato.
- **Persistencia:** el esquema se mantiene con `ddl-auto=update`; todo cambio de columna debe ser retrocompatible.
- **Deprecación:** un campo o endpoint obsoleto se mantiene al menos un ciclo de release y se anuncia en esta sección antes de retirarse.

---

## 13. Referencias

- [`services/gateway/src/main/resources/application.properties`](../../services/gateway/src/main/resources/application.properties): rutas y políticas del borde.
- [`runtime/docker/compose.yaml`](../../runtime/docker/compose.yaml): definición del runtime local.
- [`runtime/docker/.env.example`](../../runtime/docker/.env.example): variables de entorno de referencia.
- [`docs/microservicios/`](.): documentación del resto de los servicios.
