package com.latiendita.customerService.wishlist;

/**
 * Availability of a saved product, derived from product-service.
 *
 * <ul>
 *   <li>{@code AVAILABLE}: product resolved with {@code quantity > 0}.</li>
 *   <li>{@code OUT_OF_STOCK}: product resolved with no stock.</li>
 *   <li>{@code UNKNOWN}: product-service was down or the product is gone, so the
 *       wishlist still shows the row but the UI must not offer add-to-cart.</li>
 * </ul>
 */
public enum WishlistAvailability {
    AVAILABLE,
    OUT_OF_STOCK,
    UNKNOWN
}
