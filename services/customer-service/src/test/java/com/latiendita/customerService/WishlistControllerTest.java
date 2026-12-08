package com.latiendita.customerService;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.latiendita.customerService.exception.GlobalExceptionHandler;
import com.latiendita.customerService.exception.ProductNotFoundException;
import com.latiendita.customerService.wishlist.WishlistAvailability;
import com.latiendita.customerService.wishlist.WishlistController;
import com.latiendita.customerService.wishlist.WishlistCreation;
import com.latiendita.customerService.wishlist.WishlistItemDto;
import com.latiendita.customerService.wishlist.WishlistItemRequest;
import com.latiendita.customerService.wishlist.WishlistResponse;
import com.latiendita.customerService.wishlist.WishlistService;
import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

@ExtendWith(MockitoExtension.class)
class WishlistControllerTest {

    private static final Instant ADDED_AT = Instant.parse("2026-11-12T10:00:00Z");

    @Mock
    private WishlistService wishlistService;

    private MockMvc mvc;

    @BeforeEach
    void setUp() {
        mvc = MockMvcBuilders.standaloneSetup(new WishlistController(wishlistService))
                .setControllerAdvice(new GlobalExceptionHandler())
                .build();
    }

    @Test
    void shouldListTheFrozenShape() throws Exception {
        when(wishlistService.list()).thenReturn(new WishlistResponse(List.of(dto())));

        mvc.perform(get("/api/customers/me/wishlist"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items[0].productId").value(7))
                .andExpect(jsonPath("$.items[0].name").value("Auriculares inalámbricos"))
                .andExpect(jsonPath("$.items[0].sku").value("AU-204"))
                .andExpect(jsonPath("$.items[0].availability").value("AVAILABLE"))
                .andExpect(jsonPath("$.items[0].addedAt").value("2026-11-12T10:00:00Z"));
    }

    @Test
    void shouldReturn201WhenTheRowIsCreated() throws Exception {
        when(wishlistService.add(any(WishlistItemRequest.class)))
                .thenReturn(new WishlistCreation(dto(), true));

        mvc.perform(post("/api/customers/me/wishlist")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"productId\":7}"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.productId").value(7));
    }

    @Test
    void shouldReturn200WhenTheRowAlreadyExisted() throws Exception {
        when(wishlistService.add(any(WishlistItemRequest.class)))
                .thenReturn(new WishlistCreation(dto(), false));

        mvc.perform(post("/api/customers/me/wishlist")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"productId\":7}"))
                .andExpect(status().isOk());
    }

    @Test
    void shouldRejectInvalidBodyWith400() throws Exception {
        mvc.perform(post("/api/customers/me/wishlist")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"productId\":0}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.title").value("Bad Request"));
    }

    @Test
    void shouldReturn404WhenProductDoesNotExist() throws Exception {
        when(wishlistService.add(any(WishlistItemRequest.class)))
                .thenThrow(new ProductNotFoundException(7L));

        mvc.perform(post("/api/customers/me/wishlist")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"productId\":7}"))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.title").value("Product not found"));
    }

    @Test
    void shouldDeleteWith204() throws Exception {
        mvc.perform(delete("/api/customers/me/wishlist/{productId}", 7L))
                .andExpect(status().isNoContent());
    }

    private static WishlistItemDto dto() {
        return new WishlistItemDto(
                7L,
                "Auriculares inalámbricos",
                "auriculares-inalambricos",
                "AU-204",
                new BigDecimal("129900"),
                "/api/products/images/au.png",
                WishlistAvailability.AVAILABLE,
                ADDED_AT);
    }
}
