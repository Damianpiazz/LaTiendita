package com.latiendita.customerService.wishlist;

/** Result of a save: {@code created} is false when the row already existed. */
public record WishlistCreation(WishlistItemDto item, boolean created) {
}
