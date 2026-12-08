package com.latiendita.customerService.wishlist;

import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Positive;

/** Body of {@code POST /api/customers/me/wishlist}. Identity never comes from here. */
public record WishlistItemRequest(
        @NotNull @Positive Long productId
) {
}
