package com.latiendita.customerService.wishlist;

import java.util.List;

/** Response of {@code GET /api/customers/me/wishlist}; no pagination by contract. */
public record WishlistResponse(List<WishlistItemDto> items) {
}
