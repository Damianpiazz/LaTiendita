package com.latiendita.productService.category;

import com.latiendita.productService.storage.ImageStorageService;
import com.latiendita.productService.storage.ImageStorageService.StoredImage;
import java.util.Locale;
import java.util.Optional;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestPart;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

/**
 * Imágenes de categoría, con el mismo contrato que las de producto.
 *
 * <p>El upload vive bajo {@code /api/categories/admin/**} (el gateway exige
 * rol admin) y devuelve la URL relativa que se guarda en {@code image_url}.
 * El serving es público, igual que el catálogo.
 */
@RestController
@RequiredArgsConstructor
public class CategoryImageController {

    /** Respuesta del upload: clave en storage y URL relativa servida por el gateway. */
    public record AdminImageUpload(String key, String url) {}

    private static final long MAX_IMAGE_BYTES = 5L * 1024 * 1024;
    private static final String KEY_PREFIX = "categorias/";
    private static final String URL_PREFIX = "/api/categories/images/";

    private final ImageStorageService images;

    /**
     * Sube una imagen de categoría y devuelve la clave y la URL relativa que el
     * formulario guarda en {@code image_url}.
     */
    @PostMapping(value = "/api/categories/admin/images", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public AdminImageUpload upload(@RequestPart("file") MultipartFile file) {
        if (file.isEmpty()) {
            throw new IllegalArgumentException("El archivo de imagen está vacío");
        }
        String contentType = file.getContentType();
        if (contentType == null || !contentType.toLowerCase(Locale.ROOT).startsWith("image/")) {
            throw new IllegalArgumentException("El archivo debe ser una imagen");
        }
        if (file.getSize() > MAX_IMAGE_BYTES) {
            throw new IllegalArgumentException("La imagen no puede superar los 5 MB");
        }

        String key = images.newKey(KEY_PREFIX, file.getOriginalFilename());
        try (var input = file.getInputStream()) {
            images.upload(key, input, contentType);
        } catch (java.io.IOException ex) {
            throw new IllegalStateException("No se pudo leer la imagen subida", ex);
        }

        return new AdminImageUpload(key, URL_PREFIX + key);
    }

    /**
     * Sirve las imágenes de categoría por su clave. El prefijo y la ausencia de
     * {@code ..} evitan escapar del contenedor de blobs.
     */
    @GetMapping("/api/categories/images/{*key}")
    public ResponseEntity<byte[]> imageByKey(@PathVariable String key) {
        String normalized = key.startsWith("/") ? key.substring(1) : key;
        if (!normalized.startsWith(KEY_PREFIX) || normalized.contains("..")) {
            return ResponseEntity.badRequest().build();
        }
        Optional<StoredImage> stored = images.download(normalized);
        return stored
                .map(s -> ResponseEntity.ok()
                        .header(HttpHeaders.CACHE_CONTROL, "public, max-age=3600")
                        .header(HttpHeaders.CONTENT_TYPE, s.contentType() != null
                                ? s.contentType()
                                : MediaType.APPLICATION_OCTET_STREAM_VALUE)
                        .body(s.content()))
                .orElseGet(() -> ResponseEntity.notFound().build());
    }
}
