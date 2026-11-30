package com.latiendita.paymentService.webhook;

import com.latiendita.paymentService.provider.mercadopago.MercadoPagoProperties;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;

@Component
@RequiredArgsConstructor
@Slf4j
public class WebhookSignatureValidator {

    private static final String HMAC_ALGORITHM = "HmacSHA256";

    private final MercadoPagoProperties properties;

    public boolean isValid(String signatureHeader, String requestId, String resourceId) {
        String secret = properties.webhookSecret();
        if (secret == null || secret.isBlank()) {
            log.warn("MERCADO_PAGO_WEBHOOK_SECRET no está configurado; se descarta la notificación");
            return false;
        }
        if (signatureHeader == null || signatureHeader.isBlank()) {
            log.warn("Webhook sin header x-signature");
            return false;
        }

        Map<String, String> parts = parse(signatureHeader);
        String ts = parts.get("ts");
        String v1 = parts.get("v1");
        if (ts == null || v1 == null) {
            log.warn("Header x-signature malformado");
            return false;
        }

        String canonicalTemplate = manifest(ts, requestId, resourceId, true);
        if (matches(secret, v1, canonicalTemplate)) {
            return true;
        }

        // Algunos documentos del panel publican el manifest sin corchetes. Como ambas
        // variantes exigen el mismo HMAC con la clave secreta, se acepta también esa
        // forma para no descartar notificaciones legítimas durante la transición.
        String legacyTemplate = manifest(ts, requestId, resourceId, false);
        if (!canonicalTemplate.equals(legacyTemplate) && matches(secret, v1, legacyTemplate)) {
            log.warn("Firma válida con manifest legacy sin corchetes; se acepta por compatibilidad");
            return true;
        }

        log.warn("Firma inválida; se evaluaron los formatos canónico y legacy");
        return false;
    }

    /**
     * Manifesto que firma Mercado Pago, en su orden exacto:
     * {@code id:[data.id];request-id:[x-request-id];ts:[ts];}
     *
     * <p>Cuando un valor no viene, la documentación de Mercado Pago exige remover
     * <b>el segmento entero</b> antes de calcular el HMAC (no dejarlo vacío), o el
     * hash no coincide con el que calculó Mercado Pago.</p>
     */
    private static String manifest(String ts, String requestId, String resourceId,
                                   boolean bracketed) {
        List<String> segments = new ArrayList<>(3);
        if (resourceId != null && !resourceId.isBlank()) {
            segments.add(valueSegment("id", resourceId, bracketed));
        }
        if (requestId != null && !requestId.isBlank()) {
            segments.add(valueSegment("request-id", requestId, bracketed));
        }
        segments.add(valueSegment("ts", ts, bracketed));
        return String.join(";", segments) + ";";
    }

    private static String valueSegment(String name, String value, boolean bracketed) {
        return bracketed ? name + ":[" + value + "]" : name + ":" + value;
    }

    private static boolean matches(String secret, String expectedHex, String template) {
        String computed = hmacSha256Hex(secret, template);
        return MessageDigest.isEqual(
                computed.getBytes(StandardCharsets.UTF_8),
                expectedHex.getBytes(StandardCharsets.UTF_8));
    }

    private static Map<String, String> parse(String header) {
        Map<String, String> parts = new LinkedHashMap<>();
        for (String segment : header.split(",")) {
            String[] pair = segment.split("=", 2);
            if (pair.length == 2) {
                parts.put(pair[0].trim(), pair[1].trim());
            }
        }
        return parts;
    }

    private static String hmacSha256Hex(String secret, String payload) {
        try {
            Mac mac = Mac.getInstance(HMAC_ALGORITHM);
            mac.init(new SecretKeySpec(secret.getBytes(StandardCharsets.UTF_8), HMAC_ALGORITHM));
            byte[] hash = mac.doFinal(payload.getBytes(StandardCharsets.UTF_8));
            StringBuilder hex = new StringBuilder(hash.length * 2);
            for (byte b : hash) {
                hex.append(String.format("%02x", b));
            }
            return hex.toString();
        } catch (Exception ex) {
            throw new IllegalStateException("No se pudo calcular la firma HMAC", ex);
        }
    }
}
