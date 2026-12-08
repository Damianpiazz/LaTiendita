package com.latiendita.customerService.wishlist;

import java.math.BigDecimal;
import java.time.Instant;

/**
 * Frozen wishlist row contract shared by the backend, the frontend mapper and
 * {@code docs/microservicios/customer-service.md}.
 */
public record WishlistItemDto(
        Long productId,
        String name,
        String slug,
        String sku,
        BigDecimal price,
        String imageUrl,
        WishlistAvailability availability,
        Instant addedAt
) {
}
