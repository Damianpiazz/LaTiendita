package com.latiendita.paymentService.payment;

import com.latiendita.paymentService.CurrentUser;
import com.latiendita.paymentService.exception.DuplicatePaymentException;
import com.latiendita.paymentService.exception.InvalidPaymentException;
import com.latiendita.paymentService.exception.OrderNotFoundException;
import com.latiendita.paymentService.exception.PaymentAccessDeniedException;
import com.latiendita.paymentService.exception.PaymentNotFoundException;
import com.latiendita.paymentService.order.OrderClient;
import com.latiendita.paymentService.order.OrderDto;
import com.latiendita.paymentService.outbox.OutboxWriter;
import com.latiendita.paymentService.payment.dto.AdminPaymentResponse;
import com.latiendita.paymentService.payment.dto.AdminPaymentSummaryResponse;
import com.latiendita.paymentService.payment.dto.CreatePaymentRequest;
import com.latiendita.paymentService.payment.dto.PaymentMapper;
import com.latiendita.paymentService.payment.dto.PaymentResponse;
import com.latiendita.paymentService.payment.dto.event.PaymentApprovedEvent;
import com.latiendita.paymentService.payment.dto.event.PaymentCancelledEvent;
import com.latiendita.paymentService.payment.dto.event.PaymentCreatedEvent;
import com.latiendita.paymentService.payment.dto.event.PaymentRejectedEvent;
import com.latiendita.paymentService.provider.PaymentGateway;
import com.latiendita.paymentService.provider.PaymentGatewayFactory;
import com.latiendita.paymentService.provider.ProviderType;
import io.micrometer.core.instrument.MeterRegistry;
import jakarta.persistence.criteria.Predicate;
import java.math.BigDecimal;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Optional;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Sort;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@RequiredArgsConstructor
@Transactional
@Slf4j
public class PaymentService {

    public static final String PAYMENT_EVENTS_TOPIC = "payment-events";
    public static final int DEFAULT_ADMIN_RANGE_DAYS = 30;

    private final PaymentRepository paymentRepository;
    private final OutboxWriter outboxWriter;
    private final OrderClient orderClient;
    private final PaymentGatewayFactory gatewayFactory;
    private final MeterRegistry meterRegistry;

    @Value("${payment.provider}")
    private ProviderType provider;

    @Value("${payment.default-currency}")
    private String defaultCurrency;

    @Value("${mercado-pago.notification-url}")
    private String notificationUrl;

    @Value("${mercado-pago.back-url-success}")
    private String backUrlSuccess;

    @Value("${mercado-pago.back-url-failure}")
    private String backUrlFailure;

    @Value("${mercado-pago.back-url-pending}")
    private String backUrlPending;

    @Value("${mercado-pago.statement-descriptor:}")
    private String statementDescriptor;

    public PaymentResponse create(CreatePaymentRequest request) {
        String customerId = CurrentUser.id();
        OrderDto order = findOwnedOrder(request.orderId(), customerId);
        validateOrderIsPayable(order);

        PaymentGateway gateway = gatewayFactory.forProvider(provider);

        PaymentEntity payment = PaymentEntity.builder()
                .orderId(order.id())
                .customerId(customerId)
                .provider(provider)
                .status(PaymentStatus.PENDING)
                .amount(order.total())
                .currency(defaultCurrency)
                .externalReference(order.orderNumber())
                .idempotencyKey(order.orderNumber())
                .createdAt(Instant.now())
                .updatedAt(Instant.now())
                .build();

        String successUrl = hasText(request.backUrlSuccess()) ? request.backUrlSuccess() : backUrlSuccess;
        String failureUrl = hasText(request.backUrlFailure()) ? request.backUrlFailure() : backUrlFailure;
        String pendingUrl = hasText(request.backUrlPending()) ? request.backUrlPending() : backUrlPending;

        PaymentGateway.GatewayPreference preference = gateway.createPreference(
                new PaymentGateway.GatewayPreferenceRequest(
                        order.orderNumber(),
                        order.total(),
                        defaultCurrency,
                        request.payerEmail(),
                        itemsFromOrder(order),
                        notificationUrl,
                        successUrl,
                        failureUrl,
                        pendingUrl,
                        statementDescriptor));

        payment.setPreferenceId(preference.preferenceId());
        payment.setCheckoutUrl(preference.checkoutUrl());

        PaymentEntity saved = paymentRepository.save(payment);

        outboxWriter.append(PAYMENT_EVENTS_TOPIC, saved.getOrderId(), "PAYMENT_CREATED",
                new PaymentCreatedEvent("PAYMENT_CREATED", saved.getId(), saved.getOrderId(),
                        saved.getExternalReference(), saved.getCustomerId(),
                        saved.getAmount(), saved.getCurrency(), Instant.now()));

        meterRegistry.counter("latiendita.payments.created",
                "provider", provider.name()).increment();

        return PaymentMapper.toResponse(saved);
    }

    @Transactional(readOnly = true)
    public PaymentResponse findById(Long paymentId) {
        return PaymentMapper.toResponse(findOwnedEntity(paymentId));
    }

    @Transactional(readOnly = true)
    public Page<PaymentResponse> findByCustomer(Pageable pageable) {
        return paymentRepository.findByCustomerId(CurrentUser.id(), pageable)
                .map(PaymentMapper::toResponse);
    }

    @Transactional(readOnly = true)
    public PaymentResponse findByOrderId(Long orderId) {
        PaymentEntity payment = paymentRepository.findByOrderId(orderId)
                .orElseThrow(() -> new PaymentNotFoundException(
                        "No existe un pago registrado para el pedido " + orderId));
        if (!payment.getCustomerId().equals(CurrentUser.id()) && !CurrentUser.isAdmin()) {
            throw new PaymentAccessDeniedException(payment.getId());
        }
        return PaymentMapper.toResponse(payment);
    }

    /**
     * Resuelve el pago por su {@code external_reference} (= orderNumber), que es
     * el Ãºnico identificador propio que Mercado Pago devuelve en las back_urls.
     * Sin esto, la pÃ¡gina de retorno del checkout no tendrÃ­a cÃ³mo saber de quÃ©
     * orden se trata (el {@code payment_id} del query es el de Mercado Pago, no
     * el nuestro).
     */
    @Transactional(readOnly = true)
    public PaymentResponse findByExternalReference(String externalReference) {
        PaymentEntity payment = paymentRepository.findByExternalReference(externalReference)
                .orElseThrow(() -> new PaymentNotFoundException(
                        "No existe un pago registrado para la referencia " + externalReference));
        if (!payment.getCustomerId().equals(CurrentUser.id()) && !CurrentUser.isAdmin()) {
            throw new PaymentAccessDeniedException(payment.getId());
        }
        return PaymentMapper.toResponse(payment);
    }

    @Transactional(readOnly = true)
    public AdminPaymentSummaryResponse summaryForAdmin(Integer days) {
        CurrentUser.requireAdmin();
        int rangeDays = normalizeRangeDays(days);
        Instant from = Instant.now().minus(Duration.ofDays(rangeDays));

        // Mismo rango que findAdminPayments: el KPI de Resumen y el badge de la
        // navegaciÃ³n coinciden con la tabla /admin/pagos para la ventana pedida.
        BigDecimal paymentsToClear = paymentRepository.sumAmountByStatusSince(
                PaymentStatus.APPROVED, from);
        long paymentsInReview = paymentRepository.countByStatusSince(PaymentStatus.PENDING, from);

        long approvedCount = paymentRepository.countByStatusSince(PaymentStatus.APPROVED, from);
        long pendingCount = paymentRepository.countByStatusSince(PaymentStatus.PENDING, from);
        long rejectedCount = paymentRepository.countByStatusSince(PaymentStatus.REJECTED, from);
        long totalPayments = paymentRepository.countSince(from);

        BigDecimal approvedVolume =
                paymentRepository.sumAmountByStatusSince(PaymentStatus.APPROVED, from);
        BigDecimal pendingVolume =
                paymentRepository.sumAmountByStatusSince(PaymentStatus.PENDING, from);
        BigDecimal rejectedVolume =
                paymentRepository.sumAmountByStatusSince(PaymentStatus.REJECTED, from);

        long approvalAttempts = approvedCount + rejectedCount;
        int approvalRate = approvalAttempts == 0
                ? 0
                : (int) Math.round(approvedCount * 100.0 / approvalAttempts);

        return new AdminPaymentSummaryResponse(
                paymentsToClear, paymentsInReview, totalPayments,
                approvedCount, pendingCount, rejectedCount,
                approvedVolume, pendingVolume, rejectedVolume,
                approvalRate, approvalAttempts, rangeDays);
    }

    @Transactional(readOnly = true)
    public Page<AdminPaymentResponse> findAdminPayments(String query, PaymentStatus status,
                                                        Integer days, Pageable pageable) {
        CurrentUser.requireAdmin();
        int rangeDays = normalizeRangeDays(days);
        Instant from = Instant.now().minus(Duration.ofDays(rangeDays));
        String textPattern = query == null || query.isBlank()
                ? null
                : "%" + query.trim().toLowerCase(Locale.ROOT) + "%";

        Specification<PaymentEntity> filters = (root, criteriaQuery, builder) -> {
            List<Predicate> predicates = new ArrayList<>();
            if (textPattern != null) {
                predicates.add(builder.or(
                        builder.like(builder.lower(root.get("externalReference")), textPattern),
                        builder.like(builder.lower(root.get("customerId")), textPattern)));
            }
            if (status != null) {
                predicates.add(builder.equal(root.get("status"), status));
            }
            predicates.add(builder.greaterThanOrEqualTo(root.get("createdAt"), from));
            return builder.and(predicates.toArray(Predicate[]::new));
        };

        return paymentRepository.findAll(filters, withSortAlias(pageable))
                .map(PaymentMapper::toAdminResponse);
    }

    private static int normalizeRangeDays(Integer days) {
        return days != null && days > 0 ? days : DEFAULT_ADMIN_RANGE_DAYS;
    }

    /**
     * The DTO exposes the entity's {@code externalReference} as {@code orderNumber},
     * so accept that public name in {@code sort} as well as the entity property.
     */
    private static Pageable withSortAlias(Pageable pageable) {
        if (pageable == null || !pageable.isPaged() || pageable.getSort().isUnsorted()) {
            return pageable;
        }
        Sort sort = Sort.by(pageable.getSort().stream()
                .map(order -> "orderNumber".equals(order.getProperty())
                        ? new Sort.Order(order.getDirection(), "externalReference",
                                order.getNullHandling())
                        : order)
                .toList());
        return PageRequest.of(pageable.getPageNumber(), pageable.getPageSize(), sort);
    }

    @Transactional
    public void applyFromProvider(ProviderType providerType, String providerPaymentId) {
        PaymentGateway gateway = gatewayFactory.forProvider(providerType);
        PaymentGateway.GatewayPayment gatewayPayment = gateway.getPayment(providerPaymentId);

        PaymentEntity payment = findPayment(providerType, providerPaymentId,
                gatewayPayment.externalReference());

        PaymentStatus target = gatewayPayment.status();

        if (!payment.getStatus().canTransitionTo(target)) {
            log.info("NotificaciÃ³n obsoleta ignorada: pago {} en {} y el proveedor informa {}",
                    payment.getId(), payment.getStatus(), target);
            return;
        }

        if (gatewayPayment.transactionAmount() != null
                && gatewayPayment.transactionAmount().compareTo(payment.getAmount()) != 0) {
            throw new InvalidPaymentException(
                    "El monto informado por el proveedor (" + gatewayPayment.transactionAmount()
                            + ") no coincide con el monto registrado (" + payment.getAmount() + ")");
        }

        PaymentStatus from = payment.getStatus();
        payment.setStatus(target);
        payment.setStatusDetail(gatewayPayment.statusDetail());
        payment.setPaymentMethodId(gatewayPayment.paymentMethodId());
        payment.setPaymentType(gatewayPayment.paymentType());
        payment.setProviderPaymentId(providerPaymentId);
        payment.setUpdatedAt(Instant.now());

        if (target == PaymentStatus.APPROVED && payment.getPaidAt() == null) {
            payment.setPaidAt(Instant.now());
        }

        PaymentEntity saved = paymentRepository.save(payment);

        meterRegistry.counter("latiendita.payments.status.changed",
                "provider", payment.getProvider().name(),
                "status", target.name()).increment();

        publishStatusEvent(saved, from);
    }

    private PaymentEntity findPayment(ProviderType providerType, String providerPaymentId,
                                      String externalReference) {
        Optional<PaymentEntity> byProviderPaymentId = paymentRepository
                .findByProviderAndProviderPaymentId(providerType, providerPaymentId);
        if (byProviderPaymentId.isPresent()) {
            return byProviderPaymentId.get();
        }

        if (externalReference != null && !externalReference.isBlank()) {
            Optional<PaymentEntity> byExternalReference =
                    paymentRepository.findByExternalReference(externalReference);
            if (byExternalReference.isPresent()) {
                return byExternalReference.get();
            }
        }

        throw new PaymentNotFoundException(
                "No se encontrÃ³ un pago registrado para el recurso " + providerPaymentId);
    }

    private void publishStatusEvent(PaymentEntity payment, PaymentStatus from) {
        Instant occurredAt = Instant.now();
        Long key = payment.getOrderId();
        switch (payment.getStatus()) {
            case APPROVED -> outboxWriter.append(PAYMENT_EVENTS_TOPIC, key,
                    "PAYMENT_APPROVED",
                    new PaymentApprovedEvent("PAYMENT_APPROVED", payment.getId(),
                            payment.getOrderId(), payment.getExternalReference(),
                            payment.getCustomerId(), payment.getAmount(), payment.getCurrency(),
                            payment.getProvider().name(), payment.getProviderPaymentId(),
                            occurredAt));
            case REJECTED -> outboxWriter.append(PAYMENT_EVENTS_TOPIC, key,
                    "PAYMENT_REJECTED",
                    new PaymentRejectedEvent("PAYMENT_REJECTED", payment.getId(),
                            payment.getOrderId(), payment.getCustomerId(),
                            payment.getStatusDetail(), occurredAt));
            case CANCELLED -> outboxWriter.append(PAYMENT_EVENTS_TOPIC, key,
                    "PAYMENT_CANCELLED",
                    new PaymentCancelledEvent("PAYMENT_CANCELLED", payment.getId(),
                            payment.getOrderId(), payment.getCustomerId(), occurredAt));
            default -> log.info("Pago {} pasÃ³ de {} a {} sin evento asociado",
                    payment.getId(), from, payment.getStatus());
        }
    }

    private void validateOrderIsPayable(OrderDto order) {
        if ("PAID".equals(order.status())) {
            throw new DuplicatePaymentException(order.id());
        }
        if (!"PENDING".equals(order.status())) {
            throw new InvalidPaymentException(
                    "El pedido " + order.id() + " no estÃ¡ pendiente de pago (estado actual: "
                            + order.status() + ")");
        }
    }

    private OrderDto findOwnedOrder(Long orderId, String customerId) {
        OrderDto order = orderClient.findById(orderId);
        if (order.customerId() != null && !order.customerId().equals(customerId)) {
            throw new OrderNotFoundException(orderId);
        }
        return order;
    }

    private PaymentEntity findOwnedEntity(Long paymentId) {
        PaymentEntity payment = paymentRepository.findById(paymentId)
                .orElseThrow(() -> new PaymentNotFoundException(paymentId));
        if (!payment.getCustomerId().equals(CurrentUser.id()) && !CurrentUser.isAdmin()) {
            throw new PaymentAccessDeniedException(paymentId);
        }
        return payment;
    }

    /**
     * Mapea los Ã­tems del pedido a lo que espera el proveedor. `id` va con el
     * `productId` para poder conciliar contra nuestro catÃ¡logo; `description` es
     * el tÃ­tulo, porque order-service no expone descripciones largas.
     */
    private static boolean hasTextValue(String value) {
        return value != null && !value.isBlank();
    }

    private List<PaymentGateway.GatewayPreferenceItem> itemsFromOrder(OrderDto order) {
        return order.items().stream()
                .map(item -> new PaymentGateway.GatewayPreferenceItem(
                        String.valueOf(item.productId()),
                        item.productTitle(),
                        item.productTitle(),
                        item.quantity(),
                        item.unitPrice()))
                .toList();
    }
}



