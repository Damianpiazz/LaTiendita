package com.latiendita.customerService.wishlist;

import com.latiendita.customerService.CurrentUser;
import com.latiendita.customerService.exception.ProductNotFoundException;
import com.latiendita.customerService.exception.ProductServiceUnavailableException;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import lombok.RequiredArgsConstructor;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
@RequiredArgsConstructor
public class WishlistService {

    private final WishlistRepository wishlistRepository;
    private final WishlistProductClient productClient;

    @Transactional(readOnly = true)
    public WishlistResponse list() {
        List<WishlistItemDto> items = wishlistRepository
                .findByCustomerSubOrderByCreatedAtDescProductIdDesc(CurrentUser.id())
                .stream()
                .map(this::toDtoDegrading)
                .toList();
        return new WishlistResponse(items);
    }

    /**
     * Idempotent save keyed by the gateway identity. A product-service outage does
     * not block the save (the row is stored as {@code UNKNOWN}), but an explicit
     * 404 from product-service is propagated so nonexistent ids are not stored.
     */
    public WishlistCreation add(WishlistItemRequest request) {
        String sub = CurrentUser.id();
        Long productId = request.productId();

        Optional<WishlistItemEntity> existing =
                wishlistRepository.findByCustomerSubAndProductId(sub, productId);
        if (existing.isPresent()) {
            return new WishlistCreation(toDtoDegrading(existing.get()), false);
        }

        ProductSnapshot snapshot = resolveForWrite(productId);

        WishlistItemEntity entity = WishlistItemEntity.builder()
                .customerSub(sub)
                .productId(productId)
                .createdAt(Instant.now())
                .build();

        try {
            WishlistItemEntity saved = wishlistRepository.save(entity);
            return new WishlistCreation(toDto(saved, snapshot), true);
        } catch (DataIntegrityViolationException ex) {
            // Concurrent duplicate: the unique constraint kept one row.
            return wishlistRepository.findByCustomerSubAndProductId(sub, productId)
                    .map(found -> new WishlistCreation(toDtoDegrading(found), false))
                    .orElseThrow(() -> ex);
        }
    }

    @Transactional
    public void remove(Long productId) {
        wishlistRepository.deleteByCustomerSubAndProductId(CurrentUser.id(), productId);
    }

    private ProductSnapshot resolveForWrite(Long productId) {
        try {
            return productClient.findById(productId);
        } catch (ProductNotFoundException ex) {
            throw ex;
        } catch (ProductServiceUnavailableException ex) {
            return null; // degraded save
        }
    }

    private WishlistItemDto toDtoDegrading(WishlistItemEntity entity) {
        try {
            return toDto(entity, productClient.findById(entity.getProductId()));
        } catch (ProductNotFoundException | ProductServiceUnavailableException ex) {
            return toDto(entity, null);
        }
    }

    private WishlistItemDto toDto(WishlistItemEntity entity, ProductSnapshot snapshot) {
        if (snapshot == null) {
            return new WishlistItemDto(
                    entity.getProductId(),
                    fallbackName(entity.getProductId()),
                    null,
                    null,
                    null,
                    null,
                    WishlistAvailability.UNKNOWN,
                    entity.getCreatedAt());
        }

        return new WishlistItemDto(
                entity.getProductId(),
                snapshot.title() == null || snapshot.title().isBlank()
                        ? fallbackName(entity.getProductId())
                        : snapshot.title(),
                snapshot.slug(),
                snapshot.sku(),
                snapshot.price(),
                snapshot.imageUrl(),
                availabilityOf(snapshot),
                entity.getCreatedAt());
    }

    private static WishlistAvailability availabilityOf(ProductSnapshot snapshot) {
        boolean published = !Boolean.FALSE.equals(snapshot.published());
        boolean inStock = snapshot.quantity() != null && snapshot.quantity() > 0;
        return published && inStock ? WishlistAvailability.AVAILABLE : WishlistAvailability.OUT_OF_STOCK;
    }

    private static String fallbackName(Long productId) {
        return "Producto #" + productId;
    }
}
