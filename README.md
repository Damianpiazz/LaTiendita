<div align="center">

# La Tiendita

**Plataforma de comercio electrónico distribuida bajo una arquitectura de microservicios.**

Frontend en Next.js, servicios de negocio en Spring Boot, descubrimiento con Eureka, enrutamiento centralizado mediante API Gateway e identidad delegada en Authorizer. El entorno local integra PostgreSQL, Kafka, Azurite y ngrok, con el mismo modelo de aislamiento por servicio que guía el diseño del sistema.

[Arquitectura](#arquitectura) · [Inicio rápido](#inicio-rápido) · [Servicios y enrutamiento](#servicios-y-enrutamiento) · [Configuración](#configuración) · [Verificación](#verificación) · [Documentación](#documentación)

![Java](https://img.shields.io/badge/Java_17-ED8B00?logo=openjdk&logoColor=white)
![Spring Boot](https://img.shields.io/badge/Spring_Boot_4.1-6DB33F?logo=springboot&logoColor=white)
![Spring Cloud](https://img.shields.io/badge/Spring_Cloud_Gateway-6DB33F?logo=spring&logoColor=white)
![Next.js](https://img.shields.io/badge/Next.js_16-000000?logo=nextdotjs&logoColor=white)
![React](https://img.shields.io/badge/React_19-149ECA?logo=react&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL_17-4169E1?logo=postgresql&logoColor=white)
![Kafka](https://img.shields.io/badge/Apache_Kafka-231F20?logo=apachekafka&logoColor=white)
![Docker](https://img.shields.io/badge/Docker_Compose-2496ED?logo=docker&logoColor=white)

</div>

---

## Tabla de contenidos

- [Descripción general](#descripción-general)
- [Arquitectura](#arquitectura)
- [Stack tecnológico](#stack-tecnológico)
- [Estructura del repositorio](#estructura-del-repositorio)
- [Servicios y enrutamiento](#servicios-y-enrutamiento)
- [Inicio rápido](#inicio-rápido)
- [Configuración](#configuración)
- [Verificación](#verificación)
- [Observabilidad y operación](#observabilidad-y-operación)
- [Documentación](#documentación)
- [Estado del proyecto](#estado-del-proyecto)

## Descripción general

La Tiendita es un sistema de e-commerce orientado a demostrar prácticas de ingeniería de software aplicadas a sistemas distribuidos: separación de responsabilidades por dominio, persistencia independiente por servicio, comunicación sincrónica a través de un gateway y comunicación asincrónica basada en eventos.

El diseño prioriza tres propiedades:

- **Aislamiento de dominio.** Cada microservicio es propietario de su modelo de datos y expone capacidades a través de contratos HTTP o eventos.
- **Borde de entrada único.** El cliente no consume microservicios directamente; todas las solicitudes de negocio ingresan por el API Gateway.
- **Operabilidad local reproducible.** El stack completo puede levantarse con Docker Compose, mientras el frontend se ejecuta en el host para facilitar el ciclo de desarrollo.

## Arquitectura

```mermaid
flowchart LR
    subgraph CLIENT["Capa de cliente"]
        FE["Frontend\nNext.js 16 / React 19\n:3000"]
    end

    subgraph EDGE["Capa de borde"]
        GW["API Gateway\nSpring Cloud Gateway\n:8081\nJWT · RBAC · CORS · Rate limit"]
        AUTHZ[("Authorizer\nIdentidad, usuarios y roles\n:8080")]
    end

    subgraph DISCOVERY["Descubrimiento"]
        EUREKA["Eureka Server\n:8761"]
    end

    subgraph SERVICES["Servicios de negocio (Spring Boot / :8080 interno)"]
        PRODUCT["product-service"]
        ORDER["order-service"]
        PAYMENT["payment-service"]
        CART["cart-service"]
        CUSTOMER["customer-service"]
        OFFER["offer-service"]
        SHIPMENT["shipment-service"]
        REVIEW["review-service"]
    end

    subgraph DATA["Persistencia e infraestructura"]
        PG[("PostgreSQL 17\nUna base por servicio")]
        KAFKA[("Kafka KRaft\nEventos de dominio")]
        AZURITE[("Azurite\nBlob Storage local")]
    end

    subgraph PUBLIC["Exposición pública opcional"]
        NGROK["ngrok\nFrontend + Gateway"]
        MP["Mercado Pago\nWebhook firmado"]
    end

    FE -->|"HTTPS / HTTP"| GW
    GW -->|"/api/auth/*\nrewrite /v1/*"| AUTHZ
    GW -->|"lb:// + Eureka"| PRODUCT
    GW -->|"lb:// + Eureka"| ORDER
    GW -->|"lb:// + Eureka"| PAYMENT
    GW -->|"lb:// + Eureka"| CART
    GW -->|"lb:// + Eureka"| CUSTOMER
    GW -->|"lb:// + Eureka"| OFFER
    GW -->|"lb:// + Eureka"| SHIPMENT
    GW -->|"lb:// + Eureka"| REVIEW

    PRODUCT -.->|registro| EUREKA
    ORDER -.->|registro| EUREKA
    PAYMENT -.->|registro| EUREKA
    CART -.->|registro| EUREKA
    CUSTOMER -.->|registro| EUREKA
    OFFER -.->|registro| EUREKA
    SHIPMENT -.->|registro| EUREKA
    REVIEW -.->|registro| EUREKA
    GW -.->|descubrimiento| EUREKA

    PRODUCT --> PG
    ORDER --> PG
    PAYMENT --> PG
    CART --> PG
    CUSTOMER --> PG
    OFFER --> PG
    SHIPMENT --> PG
    REVIEW --> PG

    ORDER <-->|"order-events / payment-events"| KAFKA
    PAYMENT <-->|"payment-events"| KAFKA
    PRODUCT <-->|"product-events"| KAFKA
    CART -->|"consume product-events"| KAFKA
    CUSTOMER <-->|"customer-events / user-events"| KAFKA
    OFFER <-->|"promotion-events / order-events"| KAFKA
    SHIPMENT <-->|"shipment-events / payment-events / order-events"| KAFKA
    REVIEW <-->|"review-events / order-events"| KAFKA

    PRODUCT -->|"imágenes"| AZURITE
    MP -->|"/api/webhooks/mercado-pago"| GW
    NGROK --> FE
    NGROK --> GW
```

### Decisiones de diseño relevantes

| Decisión | Implementación | Motivación |
|---|---|---|
| Base de datos por servicio | Un clúster PostgreSQL con bases `product`, `orders`, `payment`, `cart`, `customer`, `offer`, `shipment`, `review` | Evita acoplamiento por esquema y preserva autonomía de dominio. |
| Gateway como punto de entrada | Spring Cloud Gateway en `:8081` con rutas `/api/**` | Centraliza autenticación, autorización, CORS, rate limiting y correlación. |
| Identidad delegada | Authorizer expone `/v1/*`; el gateway reescribe `/api/auth/*` y valida JWT HS256 | Separa el dominio de identidad del dominio de negocio. |
| Propagación de identidad | Gateway inyecta `X-User-Id`, `X-User-Email`, `X-User-Roles` | Los servicios confían en el borde autenticado y no revalidan tokens. |
| Consistencia eventual | Kafka con patrón outbox transaccional en servicios de negocio | Reduce pérdida de eventos entre escritura local y publicación. |
| Storage desacoplado | `product-service` persiste la clave del blob y la resuelve por endpoint propio | El cliente no depende de URLs internas del storage. |

## Stack tecnológico

| Capa | Tecnología | Detalle |
|---|---|---|
| Frontend | Next.js 16, React 19, TypeScript, Tailwind CSS 4 | Ejecución en host; modo mock opcional con `NEXT_PUBLIC_USE_MOCKS`. |
| Servicios | Java 17, Spring Boot 4.1, Maven | Imagen compartida `services/Dockerfile.spring`, un módulo por servicio. |
| Gateway / descubrimiento | Spring Cloud Gateway, Eureka | Enrutamiento `lb://` para servicios registrados; Authorizer se consume por URL directa. |
| Identidad | Authorizer 2.4.4 | JWT HS256, roles `admin` y `cliente`, SQLite persistido localmente. |
| Persistencia | PostgreSQL 17 | Una base lógica por microservicio dentro del mismo clúster local. |
| Mensajería | Apache Kafka 4.3.2 (KRaft) | Topics de dominio creados por los servicios. |
| Objetos | Azurite 3.38.0 | Emulación local de Azure Blob Storage para imágenes de catálogo. |
| Exposición pública | ngrok 3 | Túneles opcionales para frontend y gateway. |
| Pruebas | Vitest, Testing Library, JUnit/Mockito | Frontend con Vitest; servicios Java con Maven Surefire/Failsafe según módulo. |

## Estructura del repositorio

```text
.
├── docs/
│   ├── microservicios/          # Contratos y documentación por servicio
│   ├── design-system/           # Referencias de diseño
│   └── OpenPencil/              # Wireframes del storefront y administración
├── frontend/                    # Aplicación Next.js
├── odd/
│   └── tasks/                   # Seguimiento de trabajo por feature
├── runtime/
│   └── docker/
│       ├── authorizer/          # Datos/seed de Authorizer
│       ├── ngrok/               # Plantilla de túneles
│       ├── postgres/init/       # Inicialización de bases
│       ├── compose.yaml         # Orquestación local
│       └── .env.example         # Variables de entorno de referencia
└── services/
    ├── Dockerfile.spring        # Build compartido para módulos Spring Boot
    ├── eureka-server/
    ├── gateway/
    ├── product-service/
    ├── order-service/
    ├── payment-service/
    ├── cart-service/
    ├── customer-service/
    ├── offer-service/
    ├── shipment-service/
    └── review-service/
```

## Servicios y enrutamiento

### Componentes del runtime local

| Componente | Imagen / módulo | Puerto host | Puerto interno | Rol |
|---|---|---:|---:|---|
| Frontend | `frontend/` (host) | `3000` | — | Interfaz de usuario y consumo de `/api/**`. |
| API Gateway | `services/gateway` | `8081` | `8081` | Enrutamiento, JWT, RBAC, CORS, rate limit, correlación. |
| Authorizer | `quay.io/authorizer/authorizer:2.4.4` | `8080` | `8080` | Emisión y gestión de identidad. |
| Eureka | `services/eureka-server` | `8761` | `8761` | Registro y descubrimiento de servicios. |
| PostgreSQL | `postgres:17.12-alpine3.24` | `5432` | `5432` | Persistencia relacional multi-base. |
| Kafka | `apache/kafka:4.3.2` | — | `9092` | Bus de eventos asincrónicos. |
| Azurite | `mcr.microsoft.com/azure-storage/azurite:3.38.0` | `10000` | `10000` | Blob storage local. |
| ngrok | `ngrok/ngrok:3.39.13-alpine` | `4040` | `4040` | UI/túneles públicos opcionales. |

### Rutas expuestas por el gateway

| Ruta pública | Destino | Observaciones |
|---|---|---|
| `/api/auth/login`, `/signup`, `/skip_mfa_setup`, `/forgot_password` | Authorizer `/v1/*` | Solo endpoints explícitos; no se expone el área admin de Authorizer. |
| `/api/products/**`, `/api/categories/**` | `lb://productService` | Catálogo público y operaciones administrativas según política. |
| `/api/orders/**` | `lb://orderService` | Gestión de pedidos. |
| `/api/payments/**` | `lb://paymentService` | Operaciones de pago. |
| `/api/webhooks/**` | `lb://paymentService` | Webhooks externos; excluidos del rate limit por ruta. |
| `/api/carts/**` | `lb://cartService` | Carrito de compra. |
| `/api/customers/**` | `lb://customerService` | Perfil y datos de cliente. |
| `/api/promotions/**`, `/api/benefits/**`, `/api/coupons/**`, `/api/admin/promotions/**` | `lb://offerService` | Promociones y beneficios. |
| `/api/shipments/**` | `lb://shipmentService` | Envíos y direcciones de entrega. |
| `/api/reviews/**`, `/api/admin/reviews/**` | `lb://reviewService` | Reseñas públicas y moderación administrativa. |

## Inicio rápido

### Prerrequisitos

- Docker Desktop o Docker Engine con Compose v2.
- Node.js 20+ y npm (para ejecutar el frontend en el host).
- Java 17; los módulos incluyen Maven wrapper (`mvnw.cmd`) para compilación fuera de Docker.

### 1. Clonar el repositorio

```bash
git clone https://github.com/Damianpiazz/LaTiendita.git
cd LaTiendita
```

### 2. Configurar variables de entorno

```powershell
Copy-Item runtime/docker/.env.example runtime/docker/.env
```

Complete, como mínimo, los valores obligatorios definidos en `runtime/docker/.env.example`: `POSTGRES_PASSWORD`, `AUTHORIZER_CLIENT_SECRET`, `AUTHORIZER_ADMIN_SECRET`, `AUTHORIZER_JWT_SECRET`, `AUTHORIZER_ENCRYPTION_KEY` y `AUTHORIZER_URL`.

### 3. Levantar la infraestructura y los servicios

```powershell
docker compose -f runtime/docker/compose.yaml up -d --build
docker compose -f runtime/docker/compose.yaml ps
```

La primera ejecución construye las imágenes Spring Boot; las siguientes pueden omitir `--build` si no hubo cambios en dependencias o código.

### 4. Levantar el frontend

```powershell
Set-Location frontend
npm install
$env:NEXT_PUBLIC_USE_MOCKS = "false"
$env:NEXT_PUBLIC_API_URL = "http://localhost:8081"
npm run dev
```

La aplicación queda disponible en `http://localhost:3000`.

### 5. Exposición pública automática con ngrok

El servicio `ngrok` arranca con el compose y crea un endpoint público HTTP con *path routing*:

- `/` y el resto de rutas → `host.docker.internal:3000` (el Next.js del host).
- `/api/*` y `/actuator/*` → `gateway:8081` (incluye `POST /api/webhooks/mercado-pago`).

El plan Free de ngrok incluye **un solo dev domain**, así que no hay dos URLs públicas distintas. Por eso `NGROK_FRONTEND_DOMAIN` y `NGROK_GATEWAY_DOMAIN` apuntan a la misma URL pública y el gateway se distingue por la ruta.

Configuración:

```powershell
# En runtime/docker/.env
NGROK_AUTHTOKEN=tu_token
NGROK_FRONTEND_DOMAIN=https://TU_DOMINIO.ngrok-free.dev
NGROK_GATEWAY_DOMAIN=https://TU_DOMINIO.ngrok-free.dev
```

Para una demo pública, reinicie el frontend con `$env:NEXT_PUBLIC_API_URL = 'https://TU_DOMINIO.ngrok-free.dev'` (o en `frontend/.env.local`). El navegador cliente no puede usar `localhost` porque resolvería su propia máquina.

Para ver las URLs asignadas:

```powershell
docker compose -f runtime/docker/compose.yaml logs -f ngrok
# o, en segundo plano: curl http://localhost:4040/api/tunnels
```

Sin `NGROK_AUTHTOKEN`, el contenedor queda inactivo (`sleep infinity`) y el resto del stack funciona igual. Sin dominio configurado, ngrok genera una URL nueva en cada reinicio: actualice `CORS_ALLOWED_ORIGINS`, `NEXT_PUBLIC_API_URL` y `MERCADO_PAGO_NOTIFICATION_URL` cuando eso ocurra. Con el dev domain esos valores quedan fijos. El webhook de Mercado Pago debe registrarse como `https://TU_DOMINIO.ngrok-free.dev/api/webhooks/mercado-pago`.

En el plan Free, ngrok muestra una página intersticial a las peticiones `GET` del navegador. Para saltarla en pruebas, envíe el header `ngrok-skip-browser-warning: 1`; `curl` y los webhooks no la ven.

### 6. Verificación básica

```powershell
curl http://localhost:8081/actuator/health
curl http://localhost:8761
curl http://localhost:8081/api/products
```

## Configuración

Las variables del runtime Docker se documentan en [`runtime/docker/.env.example`](runtime/docker/.env.example). Resumen de los grupos principales:

| Grupo | Variables | Propósito |
|---|---|---|
| PostgreSQL | `POSTGRES_USER`, `POSTGRES_PASSWORD` | Credenciales del clúster local. |
| Authorizer | `AUTHORIZER_URL`, `AUTHORIZER_CLIENT_ID`, `AUTHORIZER_CLIENT_SECRET`, `AUTHORIZER_ADMIN_SECRET`, `AUTHORIZER_JWT_SECRET`, `AUTHORIZER_ENCRYPTION_KEY` | Identidad, firma JWT y cifrado interno de Authorizer. |
| CORS / seed | `CORS_ALLOWED_ORIGINS`, `SEED_USER_PASSWORD`, `SEED_ORIGIN` | Orígenes permitidos y bootstrap de cuentas de desarrollo. |
| Storage | `AZURE_STORAGE_KEY` | Clave de Azurite/Azure Blob para `product-service`. |
| Mercado Pago | `MERCADO_PAGO_ACCESS_TOKEN`, `MERCADO_PAGO_WEBHOOK_SECRET`, `MERCADO_PAGO_NOTIFICATION_URL` | Integración de pagos y validación de webhooks. |
| ngrok | `NGROK_AUTHTOKEN`, `NGROK_FRONTEND_DOMAIN`, `NGROK_GATEWAY_DOMAIN` | Exposición pública opcional del frontend y gateway. |

> **Nota de seguridad:** no versionar archivos `.env`. El repositorio ignora `.env` y `.env.*`, con excepción de `.env.example`.

## Verificación

### Frontend

```powershell
Set-Location frontend
npm run lint
npm run test
npm run build
```

### Servicios Java

Cada módulo puede compilarse de forma aislada con su Maven wrapper:

```powershell
Set-Location services/<modulo>
.\mvnw.cmd -DskipTests=true -Dmaven.test.skip=true package
```

Para pruebas unitarias del módulo:

```powershell
.\mvnw.cmd test
```

> Las pruebas de integración basadas en Testcontainers requieren Docker en ejecución. En ausencia de daemon, la validación local puede limitarse a compilación, pruebas unitarias y verificación del frontend.

## Observabilidad y operación

- **Health checks:** los servicios Spring Boot exponen Actuator; el gateway publica `/actuator/health`.
- **Métricas:** la configuración del gateway incluye `health,info,prometheus,metrics`.
- **Trazas:** el gateway soporta exportación OTLP mediante `OTLP_TRACING_ENDPOINT` y muestreo configurable.
- **Logs:** salida estructurada en formato `logstash` en el gateway.
- **Correlación:** el gateway propaga `X-Correlation-Id` para facilitar el rastreo de solicitudes.

## Documentación

| Recurso | Ubicación | Descripción |
|---|---|---|
| Contratos de microservicios | [`docs/microservicios/`](docs/microservicios/) | Responsabilidad, endpoints, eventos y notas por servicio. |
| Plantilla de documentación | [`docs/microservicios/Template.md`](docs/microservicios/Template.md) | Estructura base para documentar servicios. |
| Diseño funcional | [`docs/OpenPencil/LaTiendita.fig`](docs/OpenPencil/LaTiendita.fig) | Wireframe del storefront y panel administrativo. |
| Configuración Docker | [`runtime/docker/compose.yaml`](runtime/docker/compose.yaml) | Definición operativa del entorno local. |

## Estado del proyecto

El repositorio contiene una implementación funcional del entorno local descrito en este documento: frontend, gateway, Eureka, Authorizer, infraestructura de soporte y servicios de negocio definidos en `services/`. La evolución del sistema se gestiona mediante tareas en `odd/tasks/` y documentación técnica en `docs/`.

Para cambios propuestos, se recomienda mantener la coherencia con los contratos existentes, actualizar la documentación del servicio afectado y ejecutar la verificación correspondiente antes de abrir un pull request.
