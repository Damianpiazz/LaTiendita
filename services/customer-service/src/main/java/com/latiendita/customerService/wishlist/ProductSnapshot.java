package com.latiendita.customerService.wishlist;

import java.math.BigDecimal;
import java.util.List;

/** Product data this service needs; mirrors the public product-service payload. */
public record ProductSnapshot(
        Long productId,
        String title,
        String sku,
        BigDecimal price,
        Integer quantity,
        String imageUrl,
        List<String> images,
        String slug,
        Boolean published
) {
}
