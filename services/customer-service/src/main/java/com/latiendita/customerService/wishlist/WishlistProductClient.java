package com.latiendita.customerService.wishlist;

/**
 * Boundary to product-service. Implementations must distinguish "not found"
 * from "service unavailable" so the wishlist can degrade correctly.
 */
public interface WishlistProductClient {

    /**
     * @throws com.latiendita.customerService.exception.ProductNotFoundException
     *         when product-service answered 404.
     * @throws com.latiendita.customerService.exception.ProductServiceUnavailableException
     *         when product-service could not be reached or answered 5xx.
     */
    ProductSnapshot findById(Long productId);
}
