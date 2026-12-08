package com.latiendita.customerService.exception;

/** product-service could not be reached; the wishlist degrades instead of failing. */
public class ProductServiceUnavailableException extends RuntimeException {

    public ProductServiceUnavailableException(Throwable cause) {
        super("product-service is unavailable", cause);
    }
}
