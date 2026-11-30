package com.latiendita.productService.seeder;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.latiendita.productService.TestcontainersConfiguration;
import com.latiendita.productService.storage.ImageStorageService;
import java.io.InputStream;
import java.math.BigDecimal;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.bean.override.mockito.MockitoBean;

/**
 * Comprueba que las URLs heredadas de {@code images.example.test} se reescriben
 * a la URL relativa del gateway y que los PNGs seed se suben al storage.
 */
@Import(TestcontainersConfiguration.class)
@SpringBootTest(properties = {
        "eureka.client.enabled=false",
        "seeder.enabled=false"
})
@ActiveProfiles("test")
class SeedImageSynchronizerTest {

    private static final String LEGACY_PRODUCT_URL =
            "https://images.example.test/seed/productos/SEED-SKU-000100.jpg";
    private static final String LEGACY_CATEGORY_URL =
            "https://images.example.test/seed/categorias/000001.jpg";

    @Autowired
    private JdbcTemplate jdbc;

    @Autowired
    private SeedImageSynchronizer synchronizer;

    @MockitoBean
    private ImageStorageService images;

    @BeforeEach
    void cleanDatabase() {
        jdbc.update("DELETE FROM products");
        jdbc.update("DELETE FROM categories");
    }

    @Test
    void shouldUploadSeedImagesAndRewriteLegacyUrls() {
        when(images.isEnabled()).thenReturn(true);
        when(images.exists(anyString())).thenReturn(false);
        insertLegacyRows();

        synchronizer.sync();

        assertThat(imageUrlOfProduct(10L)).isEqualTo(SeedImages.urlForRow(10));
        assertThat(imagesJsonOfProduct(10L)).isEqualTo("[\"" + SeedImages.urlForRow(10) + "\"]");
        assertThat(imageUrlOfCategory(10L)).isEqualTo(SeedImages.urlForRow(10));
        // Todos los PNGs seed quedan en el contenedor, con la clave esperada.
        verify(images, times(SeedImages.COUNT))
                .upload(anyString(), any(InputStream.class), eq("image/png"));
        verify(images).upload(eq("productos/seed/seed-4.png"),
                any(InputStream.class), eq("image/png"));
    }

    @Test
    void shouldNotTouchAnythingWhenStorageIsDisabled() {
        when(images.isEnabled()).thenReturn(false);
        insertLegacyRows();

        synchronizer.sync();

        verify(images, never()).upload(anyString(), any(InputStream.class), anyString());
        assertThat(imageUrlOfProduct(10L)).isEqualTo(LEGACY_PRODUCT_URL);
        assertThat(imageUrlOfCategory(10L)).isEqualTo(LEGACY_CATEGORY_URL);
    }

    @Test
    void shouldSkipWhenThereIsNothingToFixAndNoSeedIsComing() {
        when(images.isEnabled()).thenReturn(true);

        synchronizer.sync();

        // Ni filas heredadas, ni filas seed, ni seeder habilitado: no sube nada.
        verify(images, never()).upload(anyString(), any(InputStream.class), anyString());
    }

    private void insertLegacyRows() {
        jdbc.update("""
                INSERT INTO categories (id, name, slug, active, featured, image_url, version)
                VALUES (10, 'Legacy Cat', 'legacy-cat', true, false, ?, 0)
                """, LEGACY_CATEGORY_URL);
        jdbc.update("""
                INSERT INTO products (id, title, image_url, sku, price, quantity, category_id,
                                      slug, subcategory, featured, published, images_json, version)
                VALUES (10, 'Producto legacy', ?, 'LEGACY-SKU-1', ?, 5, 10,
                        'producto-legacy-1', 'Premium', false, true, ?, 0)
                """,
                LEGACY_PRODUCT_URL, new BigDecimal("10.00"), "[\"" + LEGACY_PRODUCT_URL + "\"]");
    }

    private String imageUrlOfProduct(long id) {
        return jdbc.queryForObject("SELECT image_url FROM products WHERE id = ?",
                String.class, id);
    }

    private String imagesJsonOfProduct(long id) {
        return jdbc.queryForObject("SELECT images_json FROM products WHERE id = ?",
                String.class, id);
    }

    private String imageUrlOfCategory(long id) {
        return jdbc.queryForObject("SELECT image_url FROM categories WHERE id = ?",
                String.class, id);
    }
}
