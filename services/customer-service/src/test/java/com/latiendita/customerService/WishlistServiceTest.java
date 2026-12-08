package com.latiendita.customerService;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.latiendita.customerService.exception.ProductNotFoundException;
import com.latiendita.customerService.exception.ProductServiceUnavailableException;
import com.latiendita.customerService.wishlist.ProductSnapshot;
import com.latiendita.customerService.wishlist.WishlistAvailability;
import com.latiendita.customerService.wishlist.WishlistCreation;
import com.latiendita.customerService.wishlist.WishlistItemDto;
import com.latiendita.customerService.wishlist.WishlistItemEntity;
import com.latiendita.customerService.wishlist.WishlistItemRequest;
import com.latiendita.customerService.wishlist.WishlistProductClient;
import com.latiendita.customerService.wishlist.WishlistRepository;
import com.latiendita.customerService.wishlist.WishlistResponse;
import com.latiendita.customerService.wishlist.WishlistService;
import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;

@ExtendWith(MockitoExtension.class)
class WishlistServiceTest {

    private static final String SUB = "auth0|wishlist-user";
    private static final Instant ADDED_AT = Instant.parse("2026-11-12T10:00:00Z");

    @Mock
    private WishlistRepository wishlistRepository;

    @Mock
    private WishlistProductClient productClient;

    @InjectMocks
    private WishlistService wishlistService;

    @BeforeEach
    void setUp() {
        MockHttpServletRequest request = new MockHttpServletRequest();
        request.addHeader("X-User-Id", SUB);
        RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(request));
    }

    @AfterEach
    void tearDown() {
        RequestContextHolder.resetRequestAttributes();
    }

    @Test
    void shouldMapAvailableAndOutOfStockRowsUsingTheScopedCustomer() {
        WishlistItemEntity available = item(7L, Instant.parse("2026-11-12T10:00:00Z"));
        WishlistItemEntity outOfStock = item(8L, Instant.parse("2026-10-03T10:00:00Z"));
        when(wishlistRepository.findByCustomerSubOrderByCreatedAtDescProductIdDesc(SUB))
                .thenReturn(List.of(available, outOfStock));
        when(productClient.findById(7L)).thenReturn(snapshot(7L, "Auriculares", 12));
        when(productClient.findById(8L)).thenReturn(snapshot(8L, "Mouse", 0));

        WishlistResponse response = wishlistService.list();

        assertThat(response.items()).extracting(WishlistItemDto::availability)
                .containsExactly(WishlistAvailability.AVAILABLE, WishlistAvailability.OUT_OF_STOCK);
        assertThat(response.items()).extracting(WishlistItemDto::productId).containsExactly(7L, 8L);
    }

    @Test
    void shouldDegradeEveryRowToUnknownWhenProductServiceIsDown() {
        WishlistItemEntity saved = item(9L, ADDED_AT);
        when(wishlistRepository.findByCustomerSubOrderByCreatedAtDescProductIdDesc(SUB))
                .thenReturn(List.of(saved));
        when(productClient.findById(9L))
                .thenThrow(new ProductServiceUnavailableException(new RuntimeException("down")));

        WishlistItemDto dto = wishlistService.list().items().get(0);

        assertThat(dto.availability()).isEqualTo(WishlistAvailability.UNKNOWN);
        assertThat(dto.name()).isEqualTo("Producto #9");
        assertThat(dto.slug()).isNull();
        assertThat(dto.price()).isNull();
    }

    @Test
    void shouldCreateNewRowAndReturnProductData() {
        when(wishlistRepository.findByCustomerSubAndProductId(SUB, 7L)).thenReturn(Optional.empty());
        when(productClient.findById(7L)).thenReturn(snapshot(7L, "Auriculares", 12));
        when(wishlistRepository.save(any(WishlistItemEntity.class)))
                .thenAnswer(invocation -> invocation.getArgument(0));

        WishlistCreation result = wishlistService.add(new WishlistItemRequest(7L));

        assertThat(result.created()).isTrue();
        assertThat(result.item().name()).isEqualTo("Auriculares");
        assertThat(result.item().sku()).isEqualTo("AU-204");
        assertThat(result.item().availability()).isEqualTo(WishlistAvailability.AVAILABLE);
        assertThat(result.item().addedAt()).isNotNull();
    }

    @Test
    void shouldReturnExistingRowIdempotentlyWithoutCreatingAnother() {
        WishlistItemEntity existing = item(7L, ADDED_AT);
        when(wishlistRepository.findByCustomerSubAndProductId(SUB, 7L))
                .thenReturn(Optional.of(existing));
        when(productClient.findById(7L)).thenReturn(snapshot(7L, "Auriculares", 12));

        WishlistCreation result = wishlistService.add(new WishlistItemRequest(7L));

        assertThat(result.created()).isFalse();
        assertThat(result.item().addedAt()).isEqualTo(ADDED_AT);
        verify(wishlistRepository, never()).save(any());
    }

    @Test
    void shouldPropagateNotFoundWhenProductDoesNotExist() {
        when(wishlistRepository.findByCustomerSubAndProductId(SUB, 99L)).thenReturn(Optional.empty());
        when(productClient.findById(99L)).thenThrow(new ProductNotFoundException(99L));

        assertThatThrownBy(() -> wishlistService.add(new WishlistItemRequest(99L)))
                .isInstanceOf(ProductNotFoundException.class);
        verify(wishlistRepository, never()).save(any());
    }

    @Test
    void shouldStillSaveDegradedWhenProductServiceIsDown() {
        when(wishlistRepository.findByCustomerSubAndProductId(SUB, 7L)).thenReturn(Optional.empty());
        when(productClient.findById(7L))
                .thenThrow(new ProductServiceUnavailableException(new RuntimeException("down")));
        when(wishlistRepository.save(any(WishlistItemEntity.class)))
                .thenAnswer(invocation -> invocation.getArgument(0));

        WishlistCreation result = wishlistService.add(new WishlistItemRequest(7L));

        assertThat(result.created()).isTrue();
        assertThat(result.item().availability()).isEqualTo(WishlistAvailability.UNKNOWN);
        assertThat(result.item().name()).isEqualTo("Producto #7");
    }

    @Test
    void shouldRemoveUsingTheScopedCustomerIdentity() {
        wishlistService.remove(7L);

        verify(wishlistRepository).deleteByCustomerSubAndProductId(SUB, 7L);
    }

    private static WishlistItemEntity item(Long productId, Instant createdAt) {
        return WishlistItemEntity.builder()
                .id(UUID.randomUUID())
                .customerSub(SUB)
                .productId(productId)
                .createdAt(createdAt)
                .build();
    }

    private static ProductSnapshot snapshot(Long productId, String title, int quantity) {
        return new ProductSnapshot(
                productId,
                title,
                "AU-204",
                new BigDecimal("129900"),
                quantity,
                "/img.png",
                List.of("/img.png"),
                "auriculares",
                true);
    }
}
