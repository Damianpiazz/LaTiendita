package com.latiendita.customerService;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.springframework.test.web.client.ExpectedCount.once;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withResourceNotFound;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withServerError;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withSuccess;

import com.latiendita.customerService.exception.ProductNotFoundException;
import com.latiendita.customerService.exception.ProductServiceUnavailableException;
import com.latiendita.customerService.wishlist.ProductSnapshot;
import com.latiendita.customerService.wishlist.RestWishlistProductClient;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.test.web.client.RequestMatcher;
import org.springframework.web.client.RestClient;

class RestWishlistProductClientTest {

    private MockRestServiceServer server;
    private RestWishlistProductClient client;

    @BeforeEach
    void setUp() {
        RestClient.Builder builder = RestClient.builder().baseUrl("http://product-service");
        server = MockRestServiceServer.bindTo(builder).build();
        client = new RestWishlistProductClient(builder.build());
    }

    @AfterEach
    void tearDown() {
        server.reset();
    }

    @Test
    void shouldMapThePublicProductPayload() {
        server.expect(once(), path("/api/products/7"))
                .andRespond(withSuccess("""
                        {"productId":7,"title":"Auriculares","sku":"AU-204","price":129900,
                         "quantity":5,"imageUrl":null,"images":["/api/products/images/au.png"],
                         "slug":"auriculares","published":true}
                        """, MediaType.APPLICATION_JSON));

        ProductSnapshot snapshot = client.findById(7L);

        assertThat(snapshot.title()).isEqualTo("Auriculares");
        assertThat(snapshot.sku()).isEqualTo("AU-204");
        assertThat(snapshot.quantity()).isEqualTo(5);
        assertThat(snapshot.imageUrl()).isEqualTo("/api/products/images/au.png");
        assertThat(snapshot.slug()).isEqualTo("auriculares");
        server.verify();
    }

    @Test
    void shouldTranslate404ToProductNotFound() {
        server.expect(once(), path("/api/products/99"))
                .andRespond(withResourceNotFound());

        assertThatThrownBy(() -> client.findById(99L))
                .isInstanceOf(ProductNotFoundException.class);
        server.verify();
    }

    @Test
    void shouldTranslateServerErrorToUnavailable() {
        server.expect(once(), path("/api/products/7"))
                .andRespond(withServerError());

        assertThatThrownBy(() -> client.findById(7L))
                .isInstanceOf(ProductServiceUnavailableException.class);
        server.verify();
    }

    private RequestMatcher path(String path) {
        return request -> request.getURI().getPath().equals(path);
    }
}
