package com.latiendita.productService.seeder;

import com.latiendita.productService.storage.ImageStorageService;
import java.io.ByteArrayInputStream;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

/**
 * Sincroniza las imágenes del catálogo con el blob storage.
 *
 * <p>Corre en cada arranque, con o sin seeder, y hace dos cosas:
 *
 * <ol>
 *   <li>Garantiza que los PNGs seed existan en Azurite/Azure (subida
 *       idempotente, sólo si faltan) cuando hay filas que los referencian o
 *       cuando el seeder va a correr en este arranque.</li>
 *   <li>Reescribe las URLs heredadas {@code https://images.example.test/...}
 *       —irresolubles, el browser falla con {@code ERR_NAME_NOT_RESOLVED}— por
 *       la URL relativa al gateway que el endpoint proxy sí sirve.</li>
 * </ol>
 *
 * <p>Best-effort como el resto del storage: si Azurite está caído no bloquea
 * el arranque ni el pod; sólo se loguea y se reintenta en el próximo arranque.
 * Con storage deshabilitado o sin filas que tocar no hace nada (no sube
 * blobs en un entorno que no usa el seeder).
 */
@Component
public class SeedImageSynchronizer implements ApplicationRunner {

    static final String LEGACY_HOST = "images.example.test";

    private static final Logger log = LoggerFactory.getLogger(SeedImageSynchronizer.class);

    private final JdbcTemplate jdbc;
    private final ImageStorageService images;
    private final SeederProperties properties;

    public SeedImageSynchronizer(JdbcTemplate jdbc, ImageStorageService images,
                                 SeederProperties properties) {
        this.jdbc = jdbc;
        this.images = images;
        this.properties = properties;
    }

    @Override
    public void run(ApplicationArguments args) {
        try {
            sync();
        } catch (RuntimeException e) {
            log.warn("No se pudieron sincronizar las imágenes seed "
                    + "(¿storage caído?): {}", e.getMessage());
        }
    }

    /** Sube los PNGs seed si hacen falta y reescribe las URLs heredadas. */
    void sync() {
        if (!images.isEnabled()) {
            return;
        }

        Map<Long, LegacyProduct> legacyProducts = findLegacyProducts();
        Map<Long, String> legacyCategories = findLegacyCategories();
        boolean seedRows = referencesSeedImages();

        if (legacyProducts.isEmpty() && legacyCategories.isEmpty()
                && !seedRows && !properties.isEnabled()) {
            return;
        }

        uploadSeedImages();
        legacyProducts.values().forEach(this::rewriteProduct);
        legacyCategories.forEach((id, legacyUrl) ->
                jdbc.update("UPDATE categories SET image_url = ? WHERE id = ?",
                        SeedImages.urlForRow(id), id));

        int fixed = legacyProducts.size() + legacyCategories.size();
        if (fixed > 0) {
            log.info("seed.images.rewritten rows={} host={}", fixed, LEGACY_HOST);
        }
    }

    private Map<Long, LegacyProduct> findLegacyProducts() {
        Map<Long, LegacyProduct> rows = new LinkedHashMap<>();
        jdbc.query("""
                SELECT id, image_url, images_json FROM products
                WHERE image_url LIKE ? OR images_json LIKE ?
                """,
                rs -> {
                    long id = rs.getLong("id");
                    String imageUrl = rs.getString("image_url");
                    String imagesJson = rs.getString("images_json");
                    if (containsLegacy(imageUrl) || containsLegacy(imagesJson)) {
                        rows.put(id, new LegacyProduct(id, imageUrl, imagesJson));
                    }
                },
                "%" + LEGACY_HOST + "%", "%" + LEGACY_HOST + "%");
        return rows;
    }

    private Map<Long, String> findLegacyCategories() {
        Map<Long, String> rows = new LinkedHashMap<>();
        jdbc.query("""
                SELECT id, image_url FROM categories WHERE image_url LIKE ?
                """,
                rs -> {
                    String imageUrl = rs.getString("image_url");
                    if (containsLegacy(imageUrl)) {
                        rows.put(rs.getLong("id"), imageUrl);
                    }
                },
                "%" + LEGACY_HOST + "%");
        return rows;
    }

    private boolean referencesSeedImages() {
        Long products = jdbc.queryForObject(
                "SELECT count(*) FROM products WHERE image_url LIKE ? OR images_json LIKE ?",
                Long.class, SeedImages.KEY_PREFIX + "%", SeedImages.KEY_PREFIX + "%");
        Long categories = jdbc.queryForObject(
                "SELECT count(*) FROM categories WHERE image_url LIKE ?",
                Long.class, SeedImages.KEY_PREFIX + "%");
        return (products != null && products > 0) || (categories != null && categories > 0);
    }

    /** Subida idempotente: sólo escribe el blob si todavía no existe. */
    private void uploadSeedImages() {
        for (int i = 0; i < SeedImages.COUNT; i++) {
            String key = SeedImages.key(i);
            if (images.exists(key)) {
                continue;
            }
            byte[] png = SeedImages.png(i);
            images.upload(key, new ByteArrayInputStream(png), "image/png");
            log.info("seed.images.uploaded key={} bytes={}", key, png.length);
        }
    }

    private void rewriteProduct(LegacyProduct row) {
        String newUrl = SeedImages.urlForRow(row.id());
        String imagesJson = row.imagesJson();
        if (containsLegacy(imagesJson)) {
            String legacyUrl = row.imageUrl();
            String rewritten = legacyUrl == null || legacyUrl.isBlank()
                    ? imagesJson
                    : imagesJson.replace(legacyUrl, newUrl);
            // Si la galería apunta a otra URL heredada distinta de image_url,
            // la lista completa se reconstruye con la URL ya corregida.
            imagesJson = containsLegacy(rewritten)
                    ? "[\"" + newUrl + "\"]"
                    : rewritten;
        }
        jdbc.update("UPDATE products SET image_url = ?, images_json = ? WHERE id = ?",
                newUrl, imagesJson, row.id());
    }

    private static boolean containsLegacy(String value) {
        return value != null && value.contains(LEGACY_HOST);
    }

    private record LegacyProduct(long id, String imageUrl, String imagesJson) {}
}
