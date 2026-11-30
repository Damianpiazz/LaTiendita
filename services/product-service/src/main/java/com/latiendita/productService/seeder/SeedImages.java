package com.latiendita.productService.seeder;

import java.awt.Color;
import java.awt.Graphics2D;
import java.awt.RenderingHints;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import javax.imageio.ImageIO;

/**
 * Imágenes de prueba del seeder.
 *
 * <p>Genera PNGs deterministas en memoria (sin fuentes ni recursos del sistema,
 * para que el resultado sea idéntico en local, en CI y en el contenedor Alpine)
 * y publica la convención de clave/URL que ya usa el upload del admin:
 * clave {@code productos/seed/seed-N.png} servida por el gateway en
 * {@code /api/products/images/<clave>}. Así el catálogo renderiza imágenes
 * reales desde Azurite en lugar de URLs externas irresolubles.
 */
public final class SeedImages {

    /** Prefijo de clave dentro del contenedor; lo valida el endpoint proxy. */
    static final String KEY_PREFIX = "productos/seed/";

    /** URL relativa servida por el gateway (misma convención que el upload del admin). */
    static final String URL_PREFIX = "/api/products/images/";

    /** Cuántas imágenes distintas reparte el seeder entre productos y categorías. */
    static final int COUNT = 6;

    private static final int WIDTH = 640;
    private static final int HEIGHT = 480;

    private static final Color[] PALETTE = {
        new Color(0x1D, 0x4E, 0xD8),
        new Color(0x0F, 0x76, 0x6E),
        new Color(0xB4, 0x53, 0x09),
        new Color(0x7C, 0x3A, 0xED),
        new Color(0xBE, 0x12, 0x3C),
        new Color(0x0E, 0x74, 0x90),
    };

    private SeedImages() {}

    /** Clave del blob para la imagen `index` (asignación cíclica). */
    static String key(int index) {
        return KEY_PREFIX + "seed-" + Math.floorMod(index, COUNT) + ".png";
    }

    /** URL relativa que guardan `image_url`/`images` para esa imagen. */
    static String url(int index) {
        return URL_PREFIX + key(index);
    }

    /** Misma imagen para cualquier fila: determinista por ID, para el backfill. */
    static String urlForRow(long id) {
        return url((int) Math.floorMod(id, (long) COUNT));
    }

    /** PNG de 640×480: degradado de color más la cantidad de puntos de la imagen. */
    static byte[] png(int index) {
        int i = Math.floorMod(index, COUNT);
        Color base = PALETTE[i];
        Color top = mix(base, Color.WHITE, 0.18f);
        Color bottom = mix(base, Color.BLACK, 0.35f);

        BufferedImage image = new BufferedImage(WIDTH, HEIGHT, BufferedImage.TYPE_INT_RGB);
        Graphics2D g = image.createGraphics();
        try {
            g.setRenderingHint(RenderingHints.KEY_ANTIALIASING,
                    RenderingHints.VALUE_ANTIALIAS_ON);
            for (int y = 0; y < HEIGHT; y++) {
                float t = y / (float) (HEIGHT - 1);
                g.setColor(mix(top, bottom, t));
                g.drawLine(0, y, WIDTH, y);
            }

            // Marco decorativo: círculo translúcido arriba a la derecha.
            g.setColor(mix(top, Color.WHITE, 0.30f));
            g.fillOval(WIDTH - 210, -70, 280, 280);

            // Número de imagen dibujado con puntos (sin depender de fuentes).
            g.setColor(Color.WHITE);
            int dot = 44;
            int gap = 20;
            int dots = i + 1;
            int rowWidth = dots * dot + (dots - 1) * gap;
            int startX = (WIDTH - rowWidth) / 2;
            int y = HEIGHT / 2 - dot / 2;
            for (int d = 0; d < dots; d++) {
                g.fillOval(startX + d * (dot + gap), y, dot, dot);
            }

            g.setColor(mix(bottom, Color.WHITE, 0.85f));
            g.fillRoundRect((WIDTH - 240) / 2, HEIGHT - 120, 240, 56, 28, 28);
        } finally {
            g.dispose();
        }

        try (ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            ImageIO.write(image, "png", out);
            return out.toByteArray();
        } catch (IOException ex) {
            throw new IllegalStateException("No se pudo generar la imagen seed " + i, ex);
        }
    }

    private static Color mix(Color from, Color to, float t) {
        return new Color(
                Math.round(from.getRed() + (to.getRed() - from.getRed()) * t),
                Math.round(from.getGreen() + (to.getGreen() - from.getGreen()) * t),
                Math.round(from.getBlue() + (to.getBlue() - from.getBlue()) * t));
    }
}
