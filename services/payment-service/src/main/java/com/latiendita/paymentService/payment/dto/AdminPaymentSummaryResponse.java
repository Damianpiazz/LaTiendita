package com.latiendita.paymentService.payment.dto;

import java.math.BigDecimal;

/**
 * Payment-owned KPIs of the admin dashboard.
 *
 * <p>All KPIs are scoped to the requested {@code rangeDays} window, including
 * {@code paymentsToClear} and {@code paymentsInReview}: Admin Resumen and the
 * Pagos nav badge must agree with the /admin/pagos table for the same range.
 */
public record AdminPaymentSummaryResponse(
        BigDecimal paymentsToClear,
        long paymentsInReview,
        long totalPayments,
        long approvedCount,
        long pendingCount,
        long rejectedCount,
        BigDecimal approvedVolume,
        BigDecimal pendingVolume,
        BigDecimal rejectedVolume,
        int approvalRate,
        long approvalAttempts,
        int rangeDays
) {}
