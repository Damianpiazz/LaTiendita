package com.latiendita.customerService;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.latiendita.customerService.wishlist.WishlistRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.MockMvc;

/**
 * Persistence and HTTP contract against a real Postgres. product-service points
 * at an unreachable port on purpose so the degraded path is exercised too.
 */
@Import(TestcontainersConfiguration.class)
@SpringBootTest(properties = "eureka.client.enabled=false")
@AutoConfigureMockMvc
@TestPropertySource(properties = {
        "outbox.relay.poll-interval-ms=600000",
        "product-service.base-url=http://127.0.0.1:1"
})
class WishlistApiIntegrationTest {

    private static final String SUB = "auth0|wishlist-1";
    private static final String OTHER_SUB = "auth0|wishlist-2";

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private WishlistRepository wishlistRepository;

    @BeforeEach
    void setup() {
        wishlistRepository.deleteAll();
    }

    @Test
    void shouldPersistListAndRemoveScopedByGatewayIdentity() throws Exception {
        mockMvc.perform(post("/api/customers/me/wishlist")
                        .header("X-User-Id", SUB)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"productId\":7}"))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.productId").value(7))
                .andExpect(jsonPath("$.availability").value("UNKNOWN"))
                .andExpect(jsonPath("$.name").value("Producto #7"));

        // Idempotent second save.
        mockMvc.perform(post("/api/customers/me/wishlist")
                        .header("X-User-Id", SUB)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"productId\":7}"))
                .andExpect(status().isOk());

        mockMvc.perform(get("/api/customers/me/wishlist").header("X-User-Id", SUB))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items.length()").value(1))
                .andExpect(jsonPath("$.items[0].productId").value(7));

        // Another customer does not see it.
        mockMvc.perform(get("/api/customers/me/wishlist").header("X-User-Id", OTHER_SUB))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items.length()").value(0));

        mockMvc.perform(delete("/api/customers/me/wishlist/{productId}", 7)
                        .header("X-User-Id", SUB))
                .andExpect(status().isNoContent());

        mockMvc.perform(get("/api/customers/me/wishlist").header("X-User-Id", SUB))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.items.length()").value(0));

        // DELETE is idempotent.
        mockMvc.perform(delete("/api/customers/me/wishlist/{productId}", 7)
                        .header("X-User-Id", SUB))
                .andExpect(status().isNoContent());
    }

    @Test
    void shouldRequireGatewayIdentityHeader() throws Exception {
        mockMvc.perform(get("/api/customers/me/wishlist"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.title").value("Unauthorized"));
    }

    @Test
    void shouldRejectInvalidProductId() throws Exception {
        mockMvc.perform(post("/api/customers/me/wishlist")
                        .header("X-User-Id", SUB)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"productId\":-1}"))
                .andExpect(status().isBadRequest());
    }
}
