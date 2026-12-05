package com.connectsdk.service.airplay.ap2;

import java.nio.charset.StandardCharsets;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;

/** StreamHub: HKDF-SHA512 for a 32-byte key, as HomeKit and AirPlay derive their keys. */
final class Hkdf {
    private Hkdf() {}

    static byte[] sha512(String salt, String info, byte[] secret) {
        try {
            Mac mac = Mac.getInstance("HmacSHA512");
            mac.init(new SecretKeySpec(salt.getBytes(StandardCharsets.UTF_8), "HmacSHA512"));
            byte[] prk = mac.doFinal(secret);
            mac.init(new SecretKeySpec(prk, "HmacSHA512"));
            mac.update(info.getBytes(StandardCharsets.UTF_8));
            mac.update((byte) 1);
            byte[] okm = mac.doFinal();
            byte[] out = new byte[32];
            System.arraycopy(okm, 0, out, 0, 32);
            return out;
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }
}
