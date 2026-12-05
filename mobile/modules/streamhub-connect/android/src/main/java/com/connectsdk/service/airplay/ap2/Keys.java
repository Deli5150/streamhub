package com.connectsdk.service.airplay.ap2;

import com.connectsdk.service.airplay.auth.crypt.Curve25519;
import java.security.MessageDigest;
import java.security.SecureRandom;
import net.i2p.crypto.eddsa.EdDSAEngine;
import net.i2p.crypto.eddsa.EdDSAPrivateKey;
import net.i2p.crypto.eddsa.EdDSAPublicKey;
import net.i2p.crypto.eddsa.spec.EdDSANamedCurveTable;
import net.i2p.crypto.eddsa.spec.EdDSAParameterSpec;
import net.i2p.crypto.eddsa.spec.EdDSAPrivateKeySpec;
import net.i2p.crypto.eddsa.spec.EdDSAPublicKeySpec;

/** StreamHub: Ed25519 signatures and X25519 key agreement for HomeKit pairing. */
final class Keys {
    private Keys() {}

    static final SecureRandom RANDOM = new SecureRandom();
    private static final EdDSAParameterSpec ED25519 = EdDSANamedCurveTable.getByName("Ed25519");

    static byte[] random(int n) {
        byte[] b = new byte[n];
        RANDOM.nextBytes(b);
        return b;
    }

    static byte[] edPublic(byte[] seed) {
        return new EdDSAPrivateKeySpec(seed, ED25519).getA().toByteArray();
    }

    static byte[] edSign(byte[] seed, byte[] data) throws Exception {
        EdDSAEngine engine = new EdDSAEngine(MessageDigest.getInstance(ED25519.getHashAlgorithm()));
        engine.initSign(new EdDSAPrivateKey(new EdDSAPrivateKeySpec(seed, ED25519)));
        engine.update(data);
        return engine.sign();
    }

    static boolean edVerify(byte[] publicKey, byte[] data, byte[] signature) {
        try {
            EdDSAEngine engine = new EdDSAEngine(MessageDigest.getInstance(ED25519.getHashAlgorithm()));
            engine.initVerify(new EdDSAPublicKey(new EdDSAPublicKeySpec(publicKey, ED25519)));
            engine.update(data);
            return engine.verify(signature);
        } catch (Exception e) {
            return false;
        }
    }

    /** A new X25519 key pair: [private, public]. */
    static byte[][] x25519Pair() {
        byte[] priv = random(32);
        byte[] pub = new byte[32];
        Curve25519.keygen(pub, null, priv);
        return new byte[][] {priv, pub};
    }

    static byte[] x25519(byte[] priv, byte[] peerPublic) {
        byte[] shared = new byte[32];
        Curve25519.curve(shared, priv, peerPublic);
        return shared;
    }

    static byte[] concat(byte[]... parts) {
        int n = 0;
        for (byte[] p : parts) n += p.length;
        byte[] out = new byte[n];
        int pos = 0;
        for (byte[] p : parts) {
            System.arraycopy(p, 0, out, pos, p.length);
            pos += p.length;
        }
        return out;
    }
}
