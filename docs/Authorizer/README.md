# Authorizer

Authorizer no se desarrolla en este repositorio: se opera como un contenedor con persistencia SQLite y se integra en dos puntos. El **gateway** lo expone bajo `/api/auth/*` y valida sus JWT; el **frontend/BFF** consume esos endpoints para login, alta y recuperación de contraseña. Este documento describe la configuración, el contrato expuesto, los flujos de identidad y las limitaciones del entorno local.

---

## 1. Responsabilidad y contexto delimitado

Authorizer es el **proveedor de identidad (IdP)** del sistema. Es la única fuente de verdad sobre quién es un usuario y qué roles tiene.

**Pertenece a Authorizer:**

- Registro de usuarios y almacenamiento de credenciales con su política de contraseña.
- Emisión y firma de JWT (`HS256`) con los claims de identidad y roles.
- Roles del sistema (`admin`, `cliente`), rol por defecto y roles protegidos.
- MFA (TOTP, email OTP, mobile OTP) y el flujo de omisión de configuración inicial.
- Recuperación de contraseña.
- Persistencia de usuarios y sesiones en SQLite.

**No pertenece a Authorizer:**

- La autorización por ruta y por rol: la aplica el API Gateway (`SecurityConfig`).
- El perfil de cliente (nombre, dirección, newsletter): pertenece a `customer-service`.
- Datos de negocio (catálogo, pedidos, pagos, envíos).
- La emisión de eventos de dominio hacia Kafka.

El contrato de identidad que consumen los servicios es un `sub` estable (claim estándar de Authorizer) más los roles. Los servicios **no** validan el token por sí mismos: reciben `X-User-Id`, `X-User-Email` y `X-User-Roles` desde el gateway.

---

## 2. Arquitectura e integración

| Componente | Rol en la integración |
|---|---|
| `authorizer` (contenedor) | IdP. Recibe toda la configuración por CLI flags y persiste en SQLite. |
| Volumen `./authorizer/data` | Contiene `data.db`: usuarios, roles, sesiones y secretos MFA. Es el estado que hay que respaldar. |
| `gateway` | Expone `/api/auth/*` hacia Authorizer, valida el JWT (firma + issuer) y propaga la identidad. |
| Frontend / BFF | Consume `/api/auth/login`, `/signup`, `/skip_mfa_setup`, `/forgot_password` a través del gateway. |
| `authorizer-seed` | Contenedor one-shot que siembra cuentas de prueba directamente contra la API de Authorizer. |

```mermaid
flowchart LR
    FE["Frontend / BFF"] -->|"/api/auth/*"| GW["Gateway"]
    GW -->|"RewritePath /v1/*"| AU["Authorizer"]
    AU --> DB[("SQLite data.db")]
    GW -->|"valida JWT HS256 + iss"| GW
    GW -->|"X-User-Id / Email / Roles"| MS["Microservicios"]
    SEED["authorizer-seed"] -->|"Admin API /v1"| AU
```

Authorizer **no** registra en Eureka y **no** se resuelve por `lb://`: el gateway lo alcanza por URL directa (`AUTHORIZER_BASE_URL`, en Docker `http://authorizer:8080`). Tampoco publica puerto al host salvo el loopback `127.0.0.1:8080`, que existe para diagnóstico local.

---

## 3. API expuesta por el gateway

Solo se proxyan los cuatro endpoints que usa el BFF. La ruta usa `RewritePath=/api/auth/(?<segment>.*),/v1/${segment}`; por eso el cliente pega en `/api/auth/*` y Authorizer recibe `/v1/*`.

| Método | Ruta pública (gateway) | Ruta interna | Descripción | Auth |
|---|---|---|---|---|
| `POST` | `/api/auth/login` | `POST /v1/login` | Inicia sesión; devuelve JWT o un desafío MFA. | No |
| `POST` | `/api/auth/signup` | `POST /v1/signup` | Alta de usuario con `given_name`, `family_name`, `roles`. | No |
| `POST` | `/api/auth/skip_mfa_setup` | `POST /v1/skip_mfa_setup` | Omite la configuración MFA de primer ingreso. | No |
| `POST` | `/api/auth/forgot_password` | `POST /v1/forgot_password` | Inicia la recuperación de contraseña. | No |

**Decisión de seguridad:** la ruta es explícita y **no** un comodín. Un `Path=/api/auth/**` habría expuesto en el borde la API administrativa de Authorizer (`/v1/admin/*`), que solo debe ser accesible desde la red interna (la usa el seeder).

---

## 4. Identidad, roles y JWT

| Elemento | Definición |
|---|---|
| Identificador estable | `sub` del JWT. Es la clave que usan `customer-service`, `order-service`, etc. |
| Claims de identidad | `sub`, `email`, `given_name`, `family_name` |
| Claim de roles | `roles` (array). El gateway lo mapea a authorities con prefijo `ROLE_`. |
| Roles válidos | `admin`, `cliente` (`--roles=admin,cliente`) |
| Rol por defecto | `cliente` (`--default-roles=cliente`) |
| Rol protegido | `admin` (`--protected-roles=admin`): no se puede asignar por signup público; se promueve por API admin |
| Firmador | `HS256` (`--jwt-type=HS256`) con `--jwt-secret` |
| Issuer | El valor de `--url`; el gateway exige que `iss` coincida (`JWT_ISSUER=${AUTHORIZER_URL}`) |
| Política de contraseña | Exige minúscula, mayúscula, número y carácter especial |

El `sub` es la referencia que los servicios guardan (por ejemplo `authorizer_sub` en `customer-service`). **Recrear una cuenta cambia el `sub`**: un borrado y alta deja huérfano el perfil anterior, y `customer-service` lo absorbe por email al reclamarlo.

---

## 5. Configuración

Authorizer v2 recibe **toda** la configuración por CLI flags. En Docker, cada flag se alimenta desde `runtime/docker/.env`; los valores se interpolan en `compose.yaml`.

| Flag | Variable de entorno | Requerido | Uso |
|---|---|---|---|
| `--url` | `AUTHORIZER_URL` | Sí | URL canónica de la instancia; también es el `iss` de los JWT. |
| `--client-id` | `AUTHORIZER_CLIENT_ID` | Sí | Identificador del cliente OAuth de la aplicación. |
| `--client-secret` | `AUTHORIZER_CLIENT_SECRET` | Sí | Secreto del cliente OAuth. |
| `--admin-secret` | `AUTHORIZER_ADMIN_SECRET` | Sí | Secreto de la API administrativa; lo usa el seeder. |
| `--jwt-type` | — (fijo) | — | `HS256`. |
| `--jwt-secret` | `AUTHORIZER_JWT_SECRET` | Sí | Clave de firma. Debe tener al menos 32 caracteres. El gateway usa el mismo valor como `JWT_SECRET`. |
| `--encryption-key` | `AUTHORIZER_ENCRYPTION_KEY` | Sí | Cifra datos sensibles (MFA). **Distinta** de la clave JWT: rotar la firma no debe invalidar el MFA enrolado. |
| `--database-type` | — (fijo) | — | `sqlite`. |
| `--database-url` | — (fijo) | — | `/authorizer/data/data.db` (volumen `./authorizer/data`). |
| `--organization-name` | — (fijo) | — | `LaTiendita`. |
| `--roles` | — (fijo) | — | `admin,cliente`. |
| `--default-roles` | — (fijo) | — | `cliente`. |
| `--protected-roles` | — (fijo) | — | `admin`. |
| `--allowed-origins` | `CORS_ALLOWED_ORIGINS` | Recomendado | Orígenes aceptados en escrituras. Un Origin no permitido responde `403`. |

Notas de configuración:

- `AUTHORIZER_URL`, `AUTHORIZER_CLIENT_ID`, `AUTHORIZER_CLIENT_SECRET`, `AUTHORIZER_ADMIN_SECRET`, `AUTHORIZER_JWT_SECRET` y `AUTHORIZER_ENCRYPTION_KEY` no tienen valor por defecto en `compose.yaml`: sin ellos el contenedor no arranca (`:?`).
- `AUTHORIZER_JWT_SECRET` y `JWT_SECRET` del gateway deben ser **el mismo valor**.
- `AUTHORIZER_ENCRYPTION_KEY` debe ser **distinto** de la clave JWT.
- El `.env` resultante no se versiona; `runtime/docker/.env.example` documenta las variables.

---

## 6. Flujos de autenticación

```mermaid
sequenceDiagram
    participant FE as Frontend/BFF
    participant GW as Gateway
    participant AU as Authorizer
    FE->>GW: POST /api/auth/login
    GW->>AU: POST /v1/login
    alt Credenciales válidas sin MFA
        AU-->>GW: access_token (JWT HS256)
        GW-->>FE: 200 + token
    else MFA requerido
        AU-->>GW: desafío + cookie mfa_session
        GW-->>FE: desafío MFA
        FE->>GW: POST /api/auth/skip_mfa_setup + cookie mfa_session
        GW->>AU: POST /v1/skip_mfa_setup
        AU-->>GW: access_token
        GW-->>FE: 200 + token
    end
```

| Flujo | Comportamiento |
|---|---|
| Login sin MFA | `/v1/login` devuelve `access_token` si las credenciales son válidas. |
| Login con MFA | Devuelve un desafío (`should_show_*_screen`) y la cookie `mfa_session`; el usuario completa el segundo factor. |
| Signup | `/v1/signup` crea la cuenta con rol `cliente` (el rol `admin` está protegido y no se acepta por esta vía). |
| Omisión de MFA inicial | `/v1/skip_mfa_setup` con la cookie `mfa_session` permite operar sin enrolar MFA (lo usa el seeder). |
| Recuperación | `/v1/forgot_password` inicia el flujo de reseteo. |
| Promoción a admin | Solo por API administrativa (`/v1/admin/update_user`), nunca por signup público. |

---

## 7. Integración con el gateway

### 7.1 Ruteo

- Ruta `auth` del gateway: `Path=/api/auth/login,/api/auth/signup,/api/auth/skip_mfa_setup,/api/auth/forgot_password` → `AUTHORIZER_BASE_URL` (default `http://127.0.0.1:8080`, en Docker `http://authorizer:8080`).
- `RewritePath` traduce `/api/auth/{segment}` a `/v1/{segment}`.
- Rate limit específico de la ruta `auth`: 10 tokens de capacidad y 10 de recarga por minuto.

### 7.2 Validación del JWT

El gateway se comporta como *resource server* OAuth2:

| Control | Implementación |
|---|---|
| Algoritmo | `NimbusJwtDecoder.withSecretKey(...).macAlgorithm(HS256)`; el secreto debe tener al menos 32 caracteres. |
| Firma | HMAC-SHA256 con `JWT_SECRET`. |
| Claims temporales | `exp` e `iat` válidos (`JwtValidators.createDefaultWithIssuer`). |
| Issuer | `iss` debe coincidir con `JWT_ISSUER` (`AUTHORIZER_URL`): un JWT firmado con el mismo secreto pero de otro emisor se rechaza. |
| Roles | Claim configurable (default `roles`) → authorities `ROLE_<rol>`; sin el claim, el token queda autenticado sin roles. |
| Sesión | `SessionCreationPolicy.STATELESS`: no hay sesión de servidor; cada request se autentica con el bearer. |

### 7.3 Propagación de identidad

Para las rutas autenticadas, el gateway inyecta `X-User-Id` (`sub`), `X-User-Email` y `X-User-Roles`, y propaga `X-Correlation-Id`. Los servicios leen esos headers y **no** vuelven a validar el JWT.

### 7.4 Política de autorización (resumen)

| Ámbito | Regla |
|---|---|
| Público | `/api/auth/**`, `/api/webhooks/**`, health/info/prometheus, lecturas públicas de catálogo y reseñas |
| Rol `admin` | Escrituras de producto/categoría, `/api/admin/reviews/**`, `/api/admin/promotions/**`, listados admin de customers/orders/payments |
| Autenticado | Perfil propio (`/api/customers/me`, `POST /api/customers`), carrito, pedidos, pagos, envíos y rutas no-admin de ofertas |

La política completa vive en `services/gateway/src/main/java/com/latiendita/gateway/security/SecurityConfig.java`.

---

## 8. Seeder de cuentas

El servicio `authorizer-seed` (`node:22-alpine`) corre `runtime/docker/authorizer/seed/seed.mjs` contra la API pública de Authorizer, sin pasar por gateway ni frontend. La referencia operativa detallada está en [`SEED.md`](./SEED.md).

**Cuentas sembradas** (`runtime/docker/authorizer/seed/accounts.json`):

| Email | Nombre | Rol |
|---|---|---|
| `ana.prueba@latiendita.test` | Ana Pérez | `cliente` |
| `bruno.prueba@latiendita.test` | Bruno Díaz | `cliente` |
| `camila.prueba@latiendita.test` | Camila Torres | `cliente` |
| `diego.prueba@latiendita.test` | Diego Ruiz | `cliente` |
| `elena.admin@latiendita.test` | Elena Morales | `admin` |
| `franco.admin@latiendita.test` | Franco Vega | `admin` |

Contraseña por defecto `Password123!`, override con `SEED_USER_PASSWORD`.

**Flujo idempotente por cuenta:**

1. `POST /v1/login`. Si devuelve JWT o desafío MFA, la cuenta ya existe.
2. Si falla con `401/404`, `POST /v1/signup` con `given_name`, `family_name` y `roles: ["cliente"]`.
3. Si el email existe pero la contraseña no coincide, se reclama vía API admin: `/v1/admin/login` → `/v1/admin/user` → `/v1/admin/delete_user`, y se recrea con la contraseña configurada.
4. Si aparece MFA de primer ingreso, `POST /v1/skip_mfa_setup` con la cookie `mfa_session`.
5. Sincroniza roles con `/v1/admin/update_user`. Las cuentas `admin` se crean como `cliente` y se promueven, porque `admin` es rol protegido.

**Reclamo y `sub`:** al borrar y recrear, el `sub` cambia. `customer-service` recupera el perfil huérfano por email cuando el usuario vuelve a entrar.

**Perfil de cliente:** no se siembra acá. Se crea la primera vez que el usuario entra a `/mi-cuenta` con `POST /api/customers`, idempotente por `sub`.

---

## 9. Seguridad

- **Credenciales y secretos:** `JWT_SECRET`/`AUTHORIZER_JWT_SECRET`, `AUTHORIZER_ADMIN_SECRET` y `AUTHORIZER_ENCRYPTION_KEY` se inyectan por entorno y no se versionan. La clave de firma exige mínimo 32 caracteres.
- **Separación de claves:** la clave de firma JWT y la de cifrado de MFA son distintas por diseño.
- **API admin no expuesta:** el gateway solo proxya cuatro rutas de `/v1`; `/v1/admin/*` queda en la red interna.
- **Orígenes:** Authorizer rechaza escrituras con un `Origin` no listado en `--allowed-origins` (`403`).
- **Roles protegidos:** `admin` no se asigna por signup público; requiere API admin.
- **Alcance de red:** Authorizer publica solo `127.0.0.1:8080`; el acceso público es exclusivamente a través del gateway.
- **Sesiones stateless en el borde:** el gateway no crea sesión; el estado de sesión vive en Authorizer (SQLite) y en el token.

**Limitaciones conocidas del entorno local:**

- Firma **simétrica HS256**: el mismo secreto firma y valida. En producción conviene evaluar un esquema asimétrico (RS256/JWKS) para no distribuir la clave de firma.
- Persistencia **SQLite de un solo nodo**: no hay alta disponibilidad ni escritura concurrente multi-instancia.
- Sin TLS dentro de la red Docker: el tráfico es claro en el entorno local.
- El `compose.yaml` **no declara** `healthcheck` para `authorizer`, pero `gateway` y `authorizer-seed` usan `condition: service_healthy`. Eso presupone que la imagen declara su propio `HEALTHCHECK`; conviene verificarlo al actualizar la versión. El seeder, además, reintenta sus propias llamadas (3 intentos con backoff) y no consulta `/v1/meta`.

---

## 10. Observabilidad y operación

| Señal | Cómo obtenerla |
|---|---|
| Estado del contenedor | `docker compose -f runtime/docker/compose.yaml ps authorizer` |
| Disponibilidad | `GET http://localhost:8080/v1/meta` (loopback) |
| Logs | `docker compose -f runtime/docker/compose.yaml logs -f authorizer` |
| Logs del seeder | `docker compose -f runtime/docker/compose.yaml logs authorizer-seed` |
| Persistencia | Volumen `./authorizer/data` (archivo `data.db` y sus `-shm`/`-wal`) |
| Respaldo | Copiar `runtime/docker/authorizer/data` con el contenedor detenido para consistencia |
| Reinicio | `docker compose ... restart authorizer` |

No expone métricas Prometheus propias en este stack; la observabilidad de identidad se apoya en logs del contenedor y del gateway.

---

## 11. Pruebas y verificación

| Nivel | Cobertura |
|---|---|
| Gateway (unitarias/integración) | `GatewayRoutingIntegrationTest`, `IdentityPropagationFilterTest`, `TestJwtFactory`, `CorrelationIdFilterTest`: ruteo de `/api/auth/*`, propagación de identidad y validación JWT. |
| Seeder | Verificación funcional con el stack levantado: salida `N/N ready` y login posterior de cada cuenta. |

```powershell
# Levantar Authorizer y sembrar cuentas
docker compose -f runtime/docker/compose.yaml up -d authorizer authorizer-seed
docker compose -f runtime/docker/compose.yaml logs authorizer-seed

# Verificar disponibilidad (loopback)
curl http://localhost:8080/v1/meta
```

---

## 12. Limitaciones y evolución

- **Un solo nodo / SQLite:** para escalar, migrar el backend de Authorizer a PostgreSQL y definir estrategia de HA.
- **HS256 compartido:** si el número de consumidores crece, evaluar claves asimétricas y rotación.
- **Modelo de roles plano:** `admin`/`cliente`. Permisos finos por recurso requerirían un motor de políticas aparte.
- **Sin refresh token documentado en este stack:** el gateway valida el access token tal cual llega; cualquier rotación/refresh se resuelve en el BFF o en Authorizer.
- **Version pin:** `2.4.4`. Actualizar implica revisar flags de CLI y compatibilidad de la base SQLite.

---

## 13. Referencias

- [`runtime/docker/compose.yaml`](../../runtime/docker/compose.yaml): servicio `authorizer` y `authorizer-seed`.
- [`runtime/docker/.env.example`](../../runtime/docker/.env.example): variables de Authorizer.
- [`runtime/docker/authorizer/seed/seed.mjs`](../../runtime/docker/authorizer/seed/seed.mjs): lógica de siembra.
- [`runtime/docker/authorizer/seed/accounts.json`](../../runtime/docker/authorizer/seed/accounts.json): cuentas de prueba.
- [`docs/Authorizer/SEED.md`](./SEED.md): guía operativa del seeder.
- [`services/gateway/src/main/resources/application.properties`](../../services/gateway/src/main/resources/application.properties): ruta `auth`, `jwt.*` y rate limit.
- [`services/gateway/src/main/java/com/latiendita/gateway/security/SecurityConfig.java`](../../services/gateway/src/main/java/com/latiendita/gateway/security/SecurityConfig.java): validación JWT y política de autorización.
- [`services/gateway/src/main/java/com/latiendita/gateway/security/JwtProperties.java`](../../services/gateway/src/main/java/com/latiendita/gateway/security/JwtProperties.java): contrato de configuración JWT.
- [`docs/microservicios/`](../microservicios/): contrato de los servicios que consumen la identidad.
