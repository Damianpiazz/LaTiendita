package com.latiendita.gateway;

import static org.assertj.core.api.Assertions.assertThat;

import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.resttestclient.TestRestTemplate;
import org.springframework.boot.resttestclient.autoconfigure.AutoConfigureTestRestTemplate;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = {
        "eureka.client.enabled=false",
        "jwt.secret=" + TestJwtFactory.TEST_SECRET,
        "jwt.issuer=" + TestJwtFactory.TEST_ISSUER,

        "gateway.ratelimit.default-capacity=1000",
        "gateway.ratelimit.default-refill-tokens=1000",
        "gateway.ratelimit.routes.auth.capacity=1000",
        "gateway.ratelimit.routes.auth.refill-tokens=1000",

        "gateway.cors.allowed-origins=http://localhost:3000"
})
@AutoConfigureTestRestTemplate
class GatewayRoutingIntegrationTest {

    private static HttpServer stub;
    private static int stubPort;

    private static volatile String lastRequestPath;
    private static volatile String lastUserHeader;
    private static volatile String lastRolesHeader;
    private static volatile String lastCorrelationHeader;

    @BeforeAll
    static void startStub() throws IOException {
        stub = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        stubPort = stub.getAddress().getPort();
        stub.createContext("/", exchange -> {
            lastRequestPath = exchange.getRequestURI().getPath();
            lastUserHeader = exchange.getRequestHeaders().getFirst("X-User-Id");
            lastRolesHeader = exchange.getRequestHeaders().getFirst("X-User-Roles");
            lastCorrelationHeader = exchange.getRequestHeaders().getFirst("X-Correlation-Id");
            byte[] body = "{\"stub\":true}".getBytes(StandardCharsets.UTF_8);
            exchange.getResponseHeaders().set("Content-Type", "application/json");
            exchange.sendResponseHeaders(200, body.length);
            try (OutputStream os = exchange.getResponseBody()) {
                os.write(body);
            }
        });
        stub.start();
    }

    @AfterAll
    static void stopStub() {
        if (stub != null) {
            stub.stop(0);
        }
    }

    @DynamicPropertySource
    static void routes(DynamicPropertyRegistry registry) {
        String base = "http://127.0.0.1:" + stubPort;
        registry.add("AUTHORIZER_BASE_URL", () -> base);
        registry.add("PRODUCT_SERVICE_BASE_URL", () -> base);
        registry.add("ORDER_SERVICE_BASE_URL", () -> base);
        registry.add("PAYMENT_SERVICE_BASE_URL", () -> base);
        registry.add("REVIEW_SERVICE_BASE_URL", () -> base);
        registry.add("CUSTOMER_SERVICE_BASE_URL", () -> base);
        registry.add("OFFER_SERVICE_BASE_URL", () -> base);
    }

    @Autowired
    private TestRestTemplate rest;

    @Test
    void rechazaSinTokenEnRutaProtegida() {
        ResponseEntity<String> response = rest.getForEntity("/api/orders", String.class);
        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.UNAUTHORIZED);
    }

    @Test
    void rechazaSinTokenLasResenasPropias() {
        ResponseEntity<String> response = rest.getForEntity("/api/reviews/me", String.class);
        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.UNAUTHORIZED);
    }

    @Test
    void enrutaConTokenLasResenasPropias() {
        String token = TestJwtFactory.token(42);
        ResponseEntity<String> response = rest.exchange("/api/reviews/me", HttpMethod.GET,
                new HttpEntity<>(authHeaders(token)), String.class);

        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(lastUserHeader).isEqualTo("42");
        assertThat(lastRequestPath).isEqualTo("/api/reviews/me");
    }

    @Test
    void enrutaConTokenEInyectaXUserId() {
        String token = TestJwtFactory.token(42);
        ResponseEntity<String> response = rest.exchange("/api/orders", HttpMethod.GET,
                new HttpEntity<>(authHeaders(token)), String.class);

        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(response.getBody()).contains("\"stub\":true");

        assertThat(lastUserHeader).isEqualTo("42");
    }

    @Test
    void sanitizaElXUserIdSpoofeado() {
        String token = TestJwtFactory.token(42);
        HttpHeaders headers = authHeaders(token);
        headers.set("X-User-Id", "999");

        rest.exchange("/api/orders", HttpMethod.GET, new HttpEntity<>(headers), String.class);

        assertThat(lastUserHeader).isEqualTo("42");
    }

    @Test
    void permiteSinTokenEnRutaPublicaAuth() {
        ResponseEntity<String> response = rest.postForEntity("/api/auth/login",
                new HttpEntity<>(new HttpHeaders()), String.class);
        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.OK);
        // El gateway reescribe al endpoint REST de Authorizer (/v1/*).
        assertThat(lastRequestPath).isEqualTo("/v1/login");
    }

    @Test
    void permiteSinTokenElCatalogoDeLectura() {
        ResponseEntity<String> response = rest.getForEntity("/api/products", String.class);
        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(response.getBody()).contains("\"stub\":true");
    }

    @Test
    void rechazaSinTokenLaEscrituraDelCatalogo() {
        ResponseEntity<String> response = rest.postForEntity("/api/products",
                new HttpEntity<>(new HttpHeaders()), String.class);
        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.UNAUTHORIZED);
    }

    @Test
    void rechazaConTokenSinRolAdminLaEscrituraDelCatalogo() {
        String token = TestJwtFactory.token(42, "cliente");
        ResponseEntity<String> response = rest.postForEntity("/api/products",
                new HttpEntity<>(authHeaders(token)), String.class);
        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN);
    }

    @Test
    void permiteLaEscrituraDelCatalogoConRolAdmin() {
        String token = TestJwtFactory.token(42, "admin");
        ResponseEntity<String> response = rest.postForEntity("/api/products",
                new HttpEntity<>(authHeaders(token)), String.class);

        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(response.getBody()).contains("\"stub\":true");
    }

    @Test
    void permiteSinTokenLaLecturaDeResenas() {
        ResponseEntity<String> response = rest.getForEntity(
                "/api/reviews?productId=42", String.class);

        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(response.getBody()).contains("\"stub\":true");
        assertThat(lastRequestPath).isEqualTo("/api/reviews");
    }

    @Test
    void rechazaSinTokenLaEscrituraDeResenas() {
        ResponseEntity<String> response = rest.postForEntity("/api/reviews",
                new HttpEntity<>(new HttpHeaders()), String.class);

        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.UNAUTHORIZED);
    }

    @Test
    void rechazaConTokenSinRolAdminLaModeracionDeResenas() {
        String token = TestJwtFactory.token(42, "cliente");
        ResponseEntity<String> response = rest.exchange("/api/admin/reviews", HttpMethod.GET,
                new HttpEntity<>(authHeaders(token)), String.class);

        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN);
    }

    @Test
    void permiteConRolAdminLaModeracionDeResenas() {
        String token = TestJwtFactory.token(42, "admin");
        rest.exchange("/api/admin/reviews", HttpMethod.GET,
                new HttpEntity<>(authHeaders(token)), String.class);

        assertThat(lastRequestPath).isEqualTo("/api/admin/reviews");
    }

    @Test
    void rechazaConTokenSinRolAdminElListadoAdminDePedidos() {
        String token = TestJwtFactory.token(42, "cliente");
        ResponseEntity<String> response = rest.exchange("/api/orders/admin", HttpMethod.GET,
                new HttpEntity<>(authHeaders(token)), String.class);

        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN);
    }

    @Test
    void permiteConRolAdminElListadoAdminDePedidos() {
        String token = TestJwtFactory.token(42, "admin");
        ResponseEntity<String> response = rest.exchange("/api/orders/admin", HttpMethod.GET,
                new HttpEntity<>(authHeaders(token)), String.class);

        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(lastRequestPath).isEqualTo("/api/orders/admin");
    }

    @Test
    void rechazaConTokenSinRolAdminElResumenAdminDePagos() {
        String token = TestJwtFactory.token(42, "cliente");
        ResponseEntity<String> response = rest.exchange("/api/payments/admin/summary", HttpMethod.GET,
                new HttpEntity<>(authHeaders(token)), String.class);

        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN);
    }

    @Test
    void permiteConRolAdminElResumenAdminDePagos() {
        String token = TestJwtFactory.token(42, "admin");
        ResponseEntity<String> response = rest.exchange("/api/payments/admin/summary", HttpMethod.GET,
                new HttpEntity<>(authHeaders(token)), String.class);

        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(lastRequestPath).isEqualTo("/api/payments/admin/summary");
    }

    @Test
    void rechazaConTokenSinRolAdminElStockBajoAdminDeProductos() {
        String token = TestJwtFactory.token(42, "cliente");
        ResponseEntity<String> response = rest.exchange("/api/products/admin/low-stock", HttpMethod.GET,
                new HttpEntity<>(authHeaders(token)), String.class);

        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN);
    }

    @Test
    void permiteConRolAdminElStockBajoAdminDeProductos() {
        String token = TestJwtFactory.token(42, "admin");
        ResponseEntity<String> response = rest.exchange("/api/products/admin/low-stock", HttpMethod.GET,
                new HttpEntity<>(authHeaders(token)), String.class);

        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(lastRequestPath).isEqualTo("/api/products/admin/low-stock");
    }

    @Test
    void rechazaAlClienteElListadoAdminDeCustomers() {
        String token = TestJwtFactory.token(42, "cliente");
        ResponseEntity<String> response = rest.exchange("/api/customers", HttpMethod.GET,
                new HttpEntity<>(authHeaders(token)), String.class);

        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN);
    }

    @Test
    void permiteAlAdminElListadoDeCustomers() {
        String token = TestJwtFactory.token(42, "admin");
        ResponseEntity<String> response = rest.exchange("/api/customers", HttpMethod.GET,
                new HttpEntity<>(authHeaders(token)), String.class);

        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(lastRequestPath).isEqualTo("/api/customers");
    }

    @Test
    void rechazaAlClienteElResumenAdminDeCustomers() {
        String token = TestJwtFactory.token(42, "cliente");
        ResponseEntity<String> response = rest.exchange("/api/customers/admin/summary",
                HttpMethod.GET, new HttpEntity<>(authHeaders(token)), String.class);

        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN);
    }

    @Test
    void rechazaAlClienteLaConsultaDeCustomerPorId() {
        String token = TestJwtFactory.token(42, "cliente");
        ResponseEntity<String> response = rest.exchange("/api/customers/11111111-1111-1111-1111-111111111111",
                HttpMethod.GET, new HttpEntity<>(authHeaders(token)), String.class);

        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN);
    }

    @Test
    void permiteAlClienteSuPropioPerfilAunqueExisteLaReglaAdmin() {
        String token = TestJwtFactory.token(42, "cliente");
        ResponseEntity<String> response = rest.exchange("/api/customers/me", HttpMethod.GET,
                new HttpEntity<>(authHeaders(token)), String.class);

        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(lastRequestPath).isEqualTo("/api/customers/me");
    }

    @Test
    void rechazaSinTokenLaWishlistPropia() {
        ResponseEntity<String> response = rest.getForEntity(
                "/api/customers/me/wishlist", String.class);

        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.UNAUTHORIZED);
    }

    @Test
    void permiteAlClienteLeerSuWishlistSinCaerEnLasReglasAdmin() {
        String token = TestJwtFactory.token(42, "cliente");
        ResponseEntity<String> response = rest.exchange("/api/customers/me/wishlist",
                HttpMethod.GET, new HttpEntity<>(authHeaders(token)), String.class);

        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(lastRequestPath).isEqualTo("/api/customers/me/wishlist");
        assertThat(lastUserHeader).isEqualTo("42");
    }

    @Test
    void permiteAlClienteGuardarEnSuWishlist() {
        String token = TestJwtFactory.token(42, "cliente");
        ResponseEntity<String> response = rest.exchange("/api/customers/me/wishlist",
                HttpMethod.POST, new HttpEntity<>(authHeaders(token)), String.class);

        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(lastRequestPath).isEqualTo("/api/customers/me/wishlist");
    }

    @Test
    void permiteAlClienteQuitarDeSuWishlist() {
        String token = TestJwtFactory.token(42, "cliente");
        ResponseEntity<String> response = rest.exchange("/api/customers/me/wishlist/7",
                HttpMethod.DELETE, new HttpEntity<>(authHeaders(token)), String.class);

        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(lastRequestPath).isEqualTo("/api/customers/me/wishlist/7");
    }

    @Test
    void rechazaAlClienteLaAdministracionDePromociones() {
        String token = TestJwtFactory.token(42, "cliente");
        ResponseEntity<String> response = rest.exchange("/api/admin/promotions", HttpMethod.GET,
                new HttpEntity<>(authHeaders(token)), String.class);

        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN);
    }

    @Test
    void permiteAlAdminLaAdministracionDePromociones() {
        String token = TestJwtFactory.token(42, "admin");
        ResponseEntity<String> response = rest.exchange("/api/admin/promotions", HttpMethod.GET,
                new HttpEntity<>(authHeaders(token)), String.class);

        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(lastRequestPath).isEqualTo("/api/admin/promotions");
    }

    @Test
    void noExponeElAdminDeAuthorizerDetrasDeLaRutaDeAuth() {
        lastRequestPath = null;
        lastUserHeader = null;

        ResponseEntity<String> response = rest.postForEntity("/api/auth/admin/user",
                new HttpEntity<>(new HttpHeaders()), String.class);

        // Sin ruta de gateway: no se reescribe a /v1/admin/user ni llega al stub.
        // El forward al /error protegido puede terminar en 401 o en 404; en
        // cualquier caso no es una respuesta 2xx del API admin de Authorizer.
        assertThat(response.getStatusCode().is4xxClientError()).isTrue();
        assertThat(lastRequestPath).isNull();
    }

    @Test
    void propagaLosRolesDelTokenComoXRolsHeader() {
        String token = TestJwtFactory.token(42, "admin", "cliente");
        rest.exchange("/api/orders", HttpMethod.GET,
                new HttpEntity<>(authHeaders(token)), String.class);

        assertThat(lastRolesHeader).isEqualTo("admin,cliente");
    }

    @Test
    void sanitizaElXRolsSpoofeado() {
        String token = TestJwtFactory.token(42, "cliente");
        HttpHeaders headers = authHeaders(token);
        headers.set("X-User-Roles", "admin");

        rest.exchange("/api/orders", HttpMethod.GET, new HttpEntity<>(headers), String.class);

        assertThat(lastRolesHeader).isEqualTo("cliente");
    }

    @Test
    void sinRolesEnElTokenNoPropagaElHeader() {
        String token = TestJwtFactory.token(42);
        HttpHeaders headers = authHeaders(token);
        headers.set("X-User-Roles", "admin");

        rest.exchange("/api/orders", HttpMethod.GET, new HttpEntity<>(headers), String.class);

        assertThat(lastRolesHeader).isNull();
    }

    @Test
    void propagaElCorrelationId() {
        String token = TestJwtFactory.token(7);
        HttpHeaders headers = authHeaders(token);
        headers.set("X-Correlation-Id", "corr-int-test");

        ResponseEntity<String> response = rest.exchange("/api/orders", HttpMethod.GET,
                new HttpEntity<>(headers), String.class);

        assertThat(response.getHeaders().getFirst("X-Correlation-Id")).isEqualTo("corr-int-test");
        assertThat(lastCorrelationHeader).isEqualTo("corr-int-test");
    }

    @Test
    void respondeElPreflightCorsSinToken() {
        HttpHeaders headers = new HttpHeaders();
        headers.set(HttpHeaders.ORIGIN, "http://localhost:3000");
        headers.set(HttpHeaders.ACCESS_CONTROL_REQUEST_METHOD, "GET");
        headers.setBearerAuth(TestJwtFactory.token(1));

        ResponseEntity<Void> response = rest.exchange("/api/orders", HttpMethod.OPTIONS,
                new HttpEntity<>(headers), Void.class);

        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(response.getHeaders().getAccessControlAllowOrigin())
                .isEqualTo("http://localhost:3000");
        assertThat(response.getHeaders().getAccessControlAllowCredentials()).isTrue();
    }

    @Test
    void rechazaElPreflightDesdeOrigenNoPermitido() {
        HttpHeaders headers = new HttpHeaders();
        headers.set(HttpHeaders.ORIGIN, "http://evil.example");
        headers.set(HttpHeaders.ACCESS_CONTROL_REQUEST_METHOD, "GET");

        ResponseEntity<Void> response = rest.exchange("/api/orders", HttpMethod.OPTIONS,
                new HttpEntity<>(headers), Void.class);

        assertThat(response.getHeaders().getAccessControlAllowOrigin()).isNull();
    }

    private static HttpHeaders authHeaders(String token) {
        HttpHeaders headers = new HttpHeaders();
        headers.setBearerAuth(token);
        return headers;
    }
}
