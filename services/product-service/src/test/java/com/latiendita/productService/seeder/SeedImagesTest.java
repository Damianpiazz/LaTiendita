package com.latiendita.productService.seeder;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

class SeedImagesTest {

    @Test
    void shouldGenerateRealDeterministicPngBytes() {
        byte[] first = SeedImages.png(2);
        byte[] second = SeedImages.png(2);

        // Firma PNG + contenido byte a byte idéntico para la misma imagen.
        assertThat(first).startsWith((byte) 0x89, (byte) 0x50, (byte) 0x4E, (byte) 0x47);
        assertThat(first.length).isGreaterThan(1_000);
        assertThat(second).isEqualTo(first);
        assertThat(SeedImages.png(3)).isNotEqualTo(first);
    }

    @Test
    void shouldExposeGatewayRelativeUrlsUnderTheProxyPrefix() {
        assertThat(SeedImages.key(0)).isEqualTo("productos/seed/seed-0.png");
        assertThat(SeedImages.url(0)).isEqualTo("/api/products/images/productos/seed/seed-0.png");
        // El ciclo cubre el rango completo y es estable por ID (backfill).
        assertThat(SeedImages.url(SeedImages.COUNT)).isEqualTo(SeedImages.url(0));
        assertThat(SeedImages.urlForRow(7)).isEqualTo(SeedImages.url(7));
        assertThat(SeedImages.urlForRow(7)).isEqualTo(SeedImages.urlForRow(7));
        assertThat(SeedImages.url(-1)).isEqualTo(SeedImages.url(SeedImages.COUNT - 1));
    }
}
