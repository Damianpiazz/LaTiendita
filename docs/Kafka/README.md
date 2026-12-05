# Kafka

Kafka es la infraestructura de mensajería. No es un servicio de negocio: no tiene API HTTP propia ni estado de dominio. Su función es desacoplar a los servicios que producen hechos (pedido creado, pago aprobado, envío despachado) de los que reaccionan a ellos, sin acoplar sus disponibilidades. Este documento describe cómo está implementado en este proyecto, el catálogo de tópicos y el contrato de los eventos.

---

## 1. Responsabilidad y contexto delimitado

**Pertenece a Kafka:**

- Transportar eventos de dominio entre servicios de forma asíncrona.
- Desacoplar productores y consumidores en el tiempo.
- Garantizar orden por clave dentro de una partición.
- Retener eventos en un *log* durable durante la ventana configurada.

**No pertenece a Kafka:**

- La decisión de negocio (qué evento emitir y cuándo): cada servicio la toma en su transacción.
- La consistencia entre la base de datos y el evento: la resuelve el **outbox** de cada servicio.
- El esquema y la validación del payload: los consumidores deserializan JSON con Jackson y descartan lo malformado.
- La autenticación entre servicios: no se usa en el entorno local (ver §9).

Los servicios **no** se comunican por Kafka para consultas síncronas: las lecturas que necesitan respuesta inmediata usan HTTP (por ejemplo, `shipment-service` valida el pedido contra `order-service`). Kafka se reserva para hechos ya consumados.

---

## 2. Arquitectura e implementación

El broker se define en `runtime/docker/compose.yaml` con la imagen `apache/kafka:4.3.2`, en modo **KRaft** (sin ZooKeeper).

| Aspecto | Valor |
|---|---|
| Nodo | `KAFKA_NODE_ID=1`, roles `broker,controller` (proceso combinado) |
| Listeners | `PLAINTEXT://:9092` (clientes), `CONTROLLER://:9093` (quórum) |
| Listener anunciado | `PLAINTEXT://kafka:9092` (nombre de servicio en la red Docker) |
| Quórum | `KAFKA_CONTROLLER_QUORUM_VOTERS=1@kafka:9093` |
| Replicación | `OFFSETS_TOPIC_REPLICATION_FACTOR=1`, `TRANSACTION_STATE_LOG_REPLICATION_FACTOR=1`, `MIN_ISR=1` |
| Persistencia | Volumen `kafka-data:/var/lib/kafka/data` |
| `CLUSTER_ID` | Fijo (`MkU3OEVBNTcwNTJENDM2Qk`): el volumen y el clúster quedan ligados |
| Healthcheck | `kafka-topics.sh --bootstrap-server localhost:9092 --list` |
| Exposición al host | **Ninguna**: no hay `ports:`; solo es alcanzable desde la red del compose |

### 2.1 Creación de tópicos

No hay `NewTopic`, `KafkaAdmin`, `TopicBuilder` ni script de inicialización en el repositorio. Los tópicos se crean por la **auto-creación del broker** (comportamiento por defecto de la imagen) en el primer `send` o `subscribe` que los referencia. Consecuencias:

- Las particiones y la retención son las de la configuración por defecto del broker (una sola instancia, factor de replicación 1).
- Un tópico mal escrito en una constante se crea igual, vacío, y el consumidor queda escuchando un canal sin productor. Es un riesgo operativo a controlar en revisión.

Para un entorno productivo se recomienda crear los tópicos de forma explícita (particiones, retención, `cleanup.policy`) y desactivar `auto.create.topics.enable`.

---

## 3. Catálogo de tópicos y eventos

Los eventos son hechos de dominio con un campo `type` que funciona como discriminador. La clave (`key`) del mensaje es el identificador del agregado, lo que preserva el orden por agregado.

| Tópico | Productor | Consumidores | Tipos de evento |
|---|---|---|---|
| `order-events` | `order-service` | `offer-service`, `shipment-service` | `ORDER_CREATED`, `ORDER_STATUS_CHANGED`, `ORDER_CANCELLED`, `REFUND_REQUESTED` |
| `payment-events` | `payment-service` | `order-service`, `shipment-service` | `PAYMENT_CREATED`, `PAYMENT_APPROVED`, `PAYMENT_REJECTED`, `PAYMENT_CANCELLED` |
| `shipment-events` | `shipment-service` | `order-service` | `SHIPMENT_DISPATCHED`, `SHIPMENT_DELIVERED`, `SHIPMENT_CANCELLED` |
| `review-events` | `review-service` | *(sin consumidor actual)* | `REVIEW_APPROVED`, `REVIEW_STATUS_CHANGED` |
| `promotion-events` | `offer-service` | *(sin consumidor actual)* | `PROMOTION_CHANGED` |
| `customer-events` | `customer-service` | *(sin consumidor actual)* | `CUSTOMER_CREATED` |
| `product-events` | *(sin productor actual)* | `cart-service`, `review-service` | `PRODUCT_PRICE_CHANGED`, `PRODUCT_DELETED` |
| `user-events` | *(sin productor actual)* | `customer-service` | `USER_REGISTERED` |

### 3.1 Flujos activos

| Flujo | Cadena |
|---|---|
| Pedido → oferta | `order-service` publica `ORDER_CREATED` → `offer-service` registra el uso de cupón |
| Pago → pedido | `payment-service` publica `PAYMENT_APPROVED` → `order-service` pasa el pedido a pagado |
| Pago → envío | `payment-service` publica `PAYMENT_APPROVED` → `shipment-service` pasa el envío a `PENDING_DISPATCH` |
| Pedido → envío (cancelación) | `order-service` publica `ORDER_CANCELLED` → `shipment-service` cancela el envío no despachado |
| Envío → pedido | `shipment-service` publica `SHIPMENT_DISPATCHED` → `order-service` pasa el pedido a enviado |

### 3.2 Integraciones previstas pero inactivas

En el estado actual del repositorio:

- **`product-events` no tiene productor.** `cart-service` y `review-service` ya tienen listeners preparados (`PRODUCT_PRICE_CHANGED`, `PRODUCT_DELETED`), pero ningún servicio emite esos eventos. Son consumidores latentes.
- **`user-events` no tiene productor.** `customer-service` escucha `USER_REGISTERED`, pero el alta en Authorizer no publica a Kafka; el perfil se crea por `POST /api/customers` al entrar a `/mi-cuenta`.
- **`review-events`, `promotion-events` y `customer-events` no tienen consumidor.** Se publican para una futura integración (por ejemplo, sincronizar el rating en `product-service`), pero hoy nadie los procesa. El agregado de rating vive en `review-service`.

Estas ausencias son deliberadas y deben tenerse en cuenta al razonar sobre el sistema: la existencia de un listener no implica que el flujo esté activo.

---

## 4. Patrón outbox transaccional

### 4.1 Problema que resuelve

Publicar a Kafka dentro de una operación de negocio plantea una **doble escritura**: si la base confirma pero Kafka falla (o al revés), el estado y el evento divergen. El proyecto evita ese problema con el **outbox transaccional**.

```mermaid
flowchart LR
    A["Servicio: operación de negocio"] -->|"misma transacción"| DB[("PostgreSQL: outbox_events")]
    A -->|"commit"| DB
    R["OutboxRelay @Scheduled"] -->|"findNextBatch"| DB
    R -->|"KafkaTemplate.send"| K[("Kafka")]
    K -->|"@KafkaListener"| C["Consumidores"]
```

El evento se escribe en la tabla `outbox_events` **en la misma transacción** que el cambio de negocio. Si la transacción confirma, el evento queda garantizado en la base; si falla, no queda nada. Un proceso aparte, el relay, lo publica a Kafka y marca el estado.

### 4.2 Implementación

La clase `OutboxEvent` se repite (misma forma) en los servicios que publican. Columnas:

| Columna | Tipo | Descripción |
|---|---|---|
| `id` | `bigint` (identity) | Identificador del registro de outbox. |
| `topic` | `varchar(50)` | Tópico destino. |
| `aggregate_id` | `varchar(64)` | Clave del mensaje (id del agregado). |
| `event_type` | `varchar(30)` | Tipo de evento (`ORDER_CREATED`, `PAYMENT_APPROVED`, …). |
| `payload` | `text` | JSON completo del evento. |
| `status` | `varchar(20)` | `PENDING`, `SENT`, `FAILED`. |
| `attempts` | `int` | Intentos de publicación. |
| `last_error` | `varchar(500)` | Último error (truncado a 500 caracteres). |
| `created_at` | `timestamp` | Alta del registro. |
| `sent_at` | `timestamp` | Momento de publicación exitosa. |

**Escritura (`OutboxWriter`):** serializa el payload con Jackson a JSON y persiste el evento con estado `PENDING` y `attempts=0`, dentro de la transacción del caso de uso.

**Relay (`OutboxRelay`):**

1. `@Scheduled(fixedDelayString = "${outbox.relay.poll-interval-ms:1000}")`, dentro de una transacción.
2. Toma un lote de eventos pendientes con `attempts < max-attempts`, tamaño `batch-size` (default 50).
3. Por cada evento: `kafkaTemplate.send(topic, aggregateId, payload).get(5, TimeUnit.SECONDS)`.
4. Éxito → `markSent()` (`SENT`, `sent_at`, limpia `last_error`).
5. Error → `markFailed(msg)` (`attempts++`, `FAILED`, guarda `last_error`). El próximo ciclo vuelve a intentar mientras no supere `max-attempts`.
6. Al alcanzar `max-attempts`, el evento **deja de reintentarse** y queda `FAILED` para inspección manual. No hay *dead-letter queue* automática.

### 4.3 Servicios que implementan outbox

| Servicio | Publica |
|---|---|
| `order-service` | `order-events` |
| `payment-service` | `payment-events` |
| `shipment-service` | `shipment-events` |
| `review-service` | `review-events` |
| `offer-service` | `promotion-events` |
| `customer-service` | `customer-events` |

`product-service`, `cart-service`, `gateway` y `eureka-server` no implementan outbox. `product-service` no usa Kafka en absoluto; `cart-service` solo consume.

---

## 5. Serialización y contrato de mensajes

| Aspecto | Definición |
|---|---|
| Serializadores | `StringSerializer` para clave y valor (todos los productores) |
| Deserializadores | `StringDeserializer` para clave y valor (todos los consumidores) |
| Formato del payload | JSON (UTF-8) serializado con Jackson (`tools.jackson`) |
| Discriminador | Campo `type` en el JSON; el consumidor lo lee antes de deserializar el tipo concreto |
| Clave | `aggregateId` (id del pedido, pago, envío, reseña, promoción o cliente) |
| Schema registry | No se usa; el contrato es por convención y evolución aditiva |
| Mensaje malformado | Se descarta con `log.warn` y se continúa; no se reintenta |

Patrón de consumo típico:

1. Recibir el `String` del payload.
2. Parsear a `Map` y leer `type`.
3. Si el `type` no interesa, ignorar.
4. Deserializar al record de evento correspondiente.
5. Si falla la deserialización, descartar y loguear.

Como los eventos se publican desde el outbox, el payload es el JSON del record de dominio, que **incluye** el campo `type` (los records lo declaran como primer componente).

---

## 6. Consumidores por servicio

| Servicio | Tópico | Grupo | Tipos procesados | Efecto |
|---|---|---|---|---|
| `offer-service` | `order-events` | `offer-service` | `ORDER_CREATED` | Registra el uso de cupón por `(promotion_id, order_id)` |
| `shipment-service` | `payment-events` | `shipment-service` | `PAYMENT_APPROVED` | Envío → `PENDING_DISPATCH` (o lo crea) |
| `shipment-service` | `order-events` | `shipment-service` | `ORDER_CANCELLED` | Cancela el envío si aún no se despachó |
| `order-service` | `payment-events` | `order-service` | `PAYMENT_APPROVED` | Pedido → pagado |
| `order-service` | `shipment-events` | `order-service` | `SHIPMENT_DISPATCHED` | Pedido → enviado |
| `customer-service` | `user-events` | `customer-service` | `USER_REGISTERED` | Crea el perfil si no existe |
| `cart-service` | `product-events` | `cart-service` | `PRODUCT_PRICE_CHANGED`, `PRODUCT_DELETED` | Ajusta o invalida ítems del carrito |
| `review-service` | `product-events` | `review-service` | `PRODUCT_DELETED` | Limpia reseñas del producto eliminado |

**Idempotencia:** los consumidores están diseñados para *at-least-once*. `customer-service` verifica la existencia por `sub`; `offer-service` usa una restricción única `(promotion_id, order_id)`; `shipment-service` y `order-service` validan la transición de estado antes de aplicarla. Un evento duplicado no debe producir un segundo efecto.

---

## 7. Configuración

Variables comunes (inyectadas por `x-app-env` en el compose):

| Variable | Default | Uso |
|---|---|---|
| `KAFKA_BOOTSTRAP_SERVERS` | `localhost:9092` (local) / `kafka:9092` (Docker) | Brokers. |
| `KAFKA_CONSUMER_GROUP_ID` | `<servicio>` en `cart`, `review` y `shipment` | Grupo consumidor; `customer`, `offer` y `order` lo fijan directo en `application.properties`. |
| `OUTBOX_RELAY_POLL_INTERVAL_MS` | `1000` | Frecuencia del relay. |
| `OUTBOX_RELAY_BATCH_SIZE` | `50` | Eventos por ciclo. |
| `OUTBOX_RELAY_MAX_ATTEMPTS` | `10` | Intentos antes de dejar el evento `FAILED`. |

Configuración por servicio:

| Servicio | Productor | Consumidor | `auto-offset-reset` |
|---|---|---|---|
| `order-service` | Sí | Sí (`payment-events`, `shipment-events`) | `earliest` |
| `payment-service` | Sí | No | — |
| `shipment-service` | Sí | Sí (`payment-events`, `order-events`) | `earliest` |
| `offer-service` | Sí | Sí (`order-events`) | `earliest` |
| `review-service` | Sí | Sí (`product-events`) | default del cliente (`latest`) |
| `customer-service` | Sí | Sí (`user-events`) | `earliest` |
| `cart-service` | No | Sí (`product-events`) | default del cliente (`latest`) |
| `product-service` | No | No | — |

Todos los servicios usan `StringSerializer`/`StringDeserializer`; ninguno depende de un serializador Avro/Protobuf.

---

## 8. Confiabilidad y entrega

| Propiedad | Comportamiento |
|---|---|
| Garantía de entrega | **At-least-once**: el relay puede reenviar un evento tras un fallo ambiguo; los consumidores deben ser idempotentes. |
| Orden | Por clave dentro de una partición. Con una sola partición por tópico, el orden es total por tópico. |
| Kafka caído | El outbox retiene los eventos en `PENDING`/`FAILED` y el relay los publica al volver. La operación de negocio no se bloquea. |
| Consumidor caído | El offset no avanza; al reiniciar reprocesa desde el último offset confirmado (o desde `earliest` si el grupo es nuevo). |
| Mensaje malformado | Se descarta con log; no bloquea el resto del tópico. |
| Error de negocio en el consumidor | La excepción puede provocar reintento según la configuración de Spring Kafka; el diseño de los consumidores evita efectos parciales. |
| DLQ | **No configurada.** Un evento que supera `max-attempts` queda `FAILED` en la tabla de outbox y requiere intervención. |
| Duplicados | Absorbidos por idempotencia (claves únicas, chequeos de estado). |

**Punto de atención:** el relay usa `send(...).get(5s)` por evento. Un broker lento puede alargar el ciclo; el `fixedDelay` evita solapamientos entre ejecuciones.

---

## 9. Seguridad

| Control | Estado actual |
|---|---|
| Protocolo | `PLAINTEXT` (sin TLS). |
| Autenticación | Ninguna (sin SASL). |
| Exposición | Sin `ports:` en el compose: solo accesible desde la red Docker interna. |
| Autorización por tópico | No aplica (sin ACLs). |
| Secretos | No hay credenciales de Kafka que gestionar en local. |

Es aceptable para desarrollo local, **no** para producción. Un despliegue real requiere `SASL_SSL`, ACLs por tópico y credenciales inyectadas por secretos. El contrato de los servicios (variables `KAFKA_BOOTSTRAP_SERVERS`) permite cambiar el *bootstrap* sin tocar código, pero la seguridad del canal es una decisión de infraestructura.

---

## 10. Operación local

```powershell
# Levantar el broker (y sus dependencias)
docker compose -f runtime/docker/compose.yaml up -d kafka

# Estado
docker compose -f runtime/docker/compose.yaml ps kafka
docker compose -f runtime/docker/compose.yaml logs -f kafka

# Listar tópicos
docker compose -f runtime/docker/compose.yaml exec kafka \
  /opt/kafka/bin/kafka-topics.sh --bootstrap-server localhost:9092 --list

# Consumir un tópico desde el inicio
docker compose -f runtime/docker/compose.yaml exec kafka \
  /opt/kafka/bin/kafka-console-consumer.sh --bootstrap-server localhost:9092 \
  --topic order-events --from-beginning
```

| Operación | Acción |
|---|---|
| Reiniciar el broker | `docker compose ... restart kafka` |
| Borrar todo el estado | `docker compose ... down` y eliminar el volumen `kafka-data` |
| Resetear un grupo | Usar `kafka-consumer-groups.sh --reset-offsets` sobre el grupo correspondiente |
| Inspeccionar el outbox | Consultar `outbox_events` en la base del servicio (`status`, `attempts`, `last_error`) |

Como el `CLUSTER_ID` es fijo y el volumen persiste, recrear el contenedor conserva los datos. Borrar el volumen exige que el clúster se reformatee con el mismo `CLUSTER_ID`.

---

## 11. Observabilidad

| Señal | Dónde |
|---|---|
| Publicaciones exitosas | Log `Outbox publicado: <tipo> id=<id> topic=<topic>` |
| Fallos de publicación | Log `Outbox fallo: <tipo> id=<id> intento=<n>/<max>: <error>` |
| Estado del outbox | Tabla `outbox_events` (`PENDING`, `SENT`, `FAILED`, `attempts`, `last_error`) |
| Logs del broker | `docker compose ... logs kafka` |
| Healthcheck | Listado de tópicos exitoso |
| Métricas de seeder | Los servicios exponen métricas de seeder por Actuator, no de Kafka |

No hay exportador JMX/Prometheus de Kafka en este stack. La salud operativa se deriva del healthcheck del broker, de los logs del relay y del estado de la tabla de outbox.

---

## 12. Pruebas

| Nivel | Cobertura |
|---|---|
| Unitarias de outbox | `OutboxRelayTest` en `offer-service`, `review-service`, `shipment-service` y `customer-service`: publicación exitosa y marcado de fallo con `KafkaTemplate` mockeado. `order-service` cubre el relay en su prueba de integración. |
| Integración con broker embebido | `OrderMessagingIntegrationTest` (`order-service`) verifica publicación y el ciclo de reintento hasta agotar `max-attempts`; `PaymentMessagingIntegrationTest` (`payment-service`) verifica la publicación de `PAYMENT_CREATED` y `PAYMENT_APPROVED`. Ambas usan `@EmbeddedKafka`. |
| Dependencias | `spring-boot-starter-kafka` y `spring-boot-starter-kafka-test` en `cart`, `customer`, `offer`, `order`, `payment`, `review` y `shipment`. |

```powershell
# Pruebas de un servicio (incluye outbox y mensajería)
Set-Location services/order-service
.\mvnw.cmd test
```

Las pruebas de integración que requieren contenedores pueden necesitar Docker (Testcontainers); las de `@EmbeddedKafka` corren sin broker externo.

---

## 13. Referencias

- [`runtime/docker/compose.yaml`](../../runtime/docker/compose.yaml): servicio `kafka`.
- [`runtime/docker/.env.example`](../../runtime/docker/.env.example): variables compartidas.
- [`services/order-service/src/main/java/com/latiendita/orderService/outbox/OutboxEvent.java`](../../services/order-service/src/main/java/com/latiendita/orderService/outbox/OutboxEvent.java): modelo del outbox.
- [`services/order-service/src/main/java/com/latiendita/orderService/outbox/OutboxWriter.java`](../../services/order-service/src/main/java/com/latiendita/orderService/outbox/OutboxWriter.java): escritura transaccional.
- [`services/order-service/src/main/java/com/latiendita/orderService/outbox/OutboxRelay.java`](../../services/order-service/src/main/java/com/latiendita/orderService/outbox/OutboxRelay.java): publicación programada.
- [`services/order-service/src/main/java/com/latiendita/orderService/order/OrderService.java`](../../services/order-service/src/main/java/com/latiendita/orderService/order/OrderService.java): eventos de `order-events`.
- [`services/payment-service/src/main/java/com/latiendita/paymentService/payment/PaymentService.java`](../../services/payment-service/src/main/java/com/latiendita/paymentService/payment/PaymentService.java): eventos de `payment-events`.
- [`docs/microservicios/`](../microservicios/): contrato de cada servicio y sus eventos.
