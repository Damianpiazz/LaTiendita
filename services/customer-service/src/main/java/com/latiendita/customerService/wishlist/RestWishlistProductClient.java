package com.latiendita.customerService.wishlist;

import com.latiendita.customerService.exception.ProductNotFoundException;
import com.latiendita.customerService.exception.ProductServiceUnavailableException;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;
import org.springframework.web.client.RestClientResponseException;

/** Reads product data without adding a batch endpoint to product-service. */
@Component
@Slf4j
public class RestWishlistProductClient implements WishlistProductClient {

    private final RestClient restClient;

    public RestWishlistProductClient(@Qualifier("productRestClient") RestClient restClient) {
        this.restClient = restClient;
    }

    @Override
    public ProductSnapshot findById(Long productId) {
        try {
            ProductPayload body = restClient.get()
                    .uri("/api/products/{productId}", productId)
                    .retrieve()
                    .body(ProductPayload.class);
            if (body == null) {
                throw new ProductNotFoundException(productId);
            }
            return body.toSnapshot(productId);
        } catch (RestClientResponseException ex) {
            if (ex.getStatusCode().value() == 404) {
                throw new ProductNotFoundException(productId);
            }
            log.warn("product-service returned {} for product {}", ex.getStatusCode().value(), productId);
            throw new ProductServiceUnavailableException(ex);
        } catch (RestClientException ex) {
            log.warn("product-service unavailable: {}", ex.getMessage());
            throw new ProductServiceUnavailableException(ex);
        }
    }

    /** Subset of the public {@code ProductDto} JSON. */
    record ProductPayload(
            Long productId,
            String title,
            String sku,
            java.math.BigDecimal price,
            Integer quantity,
            String imageUrl,
            java.util.List<String> images,
            String slug,
            Boolean published
    ) {
        ProductSnapshot toSnapshot(Long fallbackId) {
            Long id = productId != null ? productId : fallbackId;
            String mainImage = imageUrl;
            if ((mainImage == null || mainImage.isBlank()) && images != null && !images.isEmpty()) {
                mainImage = images.get(0);
            }
            return new ProductSnapshot(id, title, sku, price, quantity, mainImage, images, slug, published);
        }
    }
}
