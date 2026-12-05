package com.connectsdk.service.airplay.ap2;

import java.math.BigInteger;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;

/**
 * StreamHub: ChaCha20-Poly1305 (RFC 8439). Written out here because Android's own copy needs
 * Android 9, and StreamHub runs on Android 7. Only small control messages go through it.
 */
final class ChaChaPoly {
    private ChaChaPoly() {}

    private static int rotl(int v, int c) {
        return (v << c) | (v >>> (32 - c));
    }

    private static int le32(byte[] b, int off) {
        return (b[off] & 0xFF) | (b[off + 1] & 0xFF) << 8 | (b[off + 2] & 0xFF) << 16 | (b[off + 3] & 0xFF) << 24;
    }

    private static void quarter(int[] x, int a, int b, int c, int d) {
        x[a] += x[b]; x[d] = rotl(x[d] ^ x[a], 16);
        x[c] += x[d]; x[b] = rotl(x[b] ^ x[c], 12);
        x[a] += x[b]; x[d] = rotl(x[d] ^ x[a], 8);
        x[c] += x[d]; x[b] = rotl(x[b] ^ x[c], 7);
    }

    /** One 64-byte ChaCha20 block. */
    private static byte[] block(byte[] key, int counter, byte[] nonce) {
        int[] s = new int[16];
        s[0] = 0x61707865; s[1] = 0x3320646e; s[2] = 0x79622d32; s[3] = 0x6b206574;
        for (int i = 0; i < 8; i++) s[4 + i] = le32(key, i * 4);
        s[12] = counter;
        for (int i = 0; i < 3; i++) s[13 + i] = le32(nonce, i * 4);
        int[] x = s.clone();
        for (int i = 0; i < 10; i++) {
            quarter(x, 0, 4, 8, 12); quarter(x, 1, 5, 9, 13); quarter(x, 2, 6, 10, 14); quarter(x, 3, 7, 11, 15);
            quarter(x, 0, 5, 10, 15); quarter(x, 1, 6, 11, 12); quarter(x, 2, 7, 8, 13); quarter(x, 3, 4, 9, 14);
        }
        byte[] out = new byte[64];
        for (int i = 0; i < 16; i++) {
            int v = x[i] + s[i];
            out[i * 4] = (byte) v; out[i * 4 + 1] = (byte) (v >>> 8); out[i * 4 + 2] = (byte) (v >>> 16); out[i * 4 + 3] = (byte) (v >>> 24);
        }
        return out;
    }

    private static byte[] xor(byte[] key, byte[] nonce, int counter, byte[] in) {
        byte[] out = new byte[in.length];
        for (int pos = 0; pos < in.length; pos += 64, counter++) {
            byte[] ks = block(key, counter, nonce);
            for (int i = 0; i < 64 && pos + i < in.length; i++) out[pos + i] = (byte) (in[pos + i] ^ ks[i]);
        }
        return out;
    }

    private static final BigInteger P1305 = BigInteger.ONE.shiftLeft(130).subtract(BigInteger.valueOf(5));

    private static BigInteger leNum(byte[] b, int off, int len, boolean highBit) {
        byte[] be = new byte[len + 2];
        for (int i = 0; i < len; i++) be[be.length - 1 - i] = b[off + i];
        if (highBit) be[be.length - 1 - len] = 1;
        return new BigInteger(1, be);
    }

    private static byte[] poly1305(byte[] otk, byte[] msg) {
        byte[] rb = new byte[16];
        System.arraycopy(otk, 0, rb, 0, 16);
        rb[3] &= 15; rb[7] &= 15; rb[11] &= 15; rb[15] &= 15; rb[4] &= (byte) 252; rb[8] &= (byte) 252; rb[12] &= (byte) 252;
        BigInteger r = leNum(rb, 0, 16, false);
        BigInteger s = leNum(otk, 16, 16, false);
        BigInteger acc = BigInteger.ZERO;
        for (int pos = 0; pos < msg.length; pos += 16) {
            int len = Math.min(16, msg.length - pos);
            acc = acc.add(leNum(msg, pos, len, true)).multiply(r).mod(P1305);
        }
        acc = acc.add(s);
        byte[] be = acc.toByteArray();
        byte[] tag = new byte[16];
        for (int i = 0; i < 16 && i < be.length; i++) tag[i] = be[be.length - 1 - i];
        return tag;
    }

    private static byte[] macData(byte[] aad, byte[] ct) {
        int aadPad = (16 - aad.length % 16) % 16, ctPad = (16 - ct.length % 16) % 16;
        byte[] m = new byte[aad.length + aadPad + ct.length + ctPad + 16];
        System.arraycopy(aad, 0, m, 0, aad.length);
        System.arraycopy(ct, 0, m, aad.length + aadPad, ct.length);
        long a = aad.length, c = ct.length;
        int off = m.length - 16;
        for (int i = 0; i < 8; i++) { m[off + i] = (byte) (a >>> (8 * i)); m[off + 8 + i] = (byte) (c >>> (8 * i)); }
        return m;
    }

    static byte[] encrypt(byte[] key, byte[] nonce12, byte[] aad, byte[] plain) {
        byte[] otk = block(key, 0, nonce12);
        byte[] ct = xor(key, nonce12, 1, plain);
        byte[] tag = poly1305(otk, macData(aad == null ? new byte[0] : aad, ct));
        byte[] out = new byte[ct.length + 16];
        System.arraycopy(ct, 0, out, 0, ct.length);
        System.arraycopy(tag, 0, out, ct.length, 16);
        return out;
    }

    static byte[] decrypt(byte[] key, byte[] nonce12, byte[] aad, byte[] sealed) throws GeneralSecurityException {
        if (sealed.length < 16) throw new GeneralSecurityException("too short");
        byte[] ct = new byte[sealed.length - 16];
        System.arraycopy(sealed, 0, ct, 0, ct.length);
        byte[] tag = new byte[16];
        System.arraycopy(sealed, ct.length, tag, 0, 16);
        byte[] expected = poly1305(block(key, 0, nonce12), macData(aad == null ? new byte[0] : aad, ct));
        if (!MessageDigest.isEqual(tag, expected)) throw new GeneralSecurityException("bad tag");
        return xor(key, nonce12, 1, ct);
    }

    /** A 12-byte nonce from a counter or label: four zero bytes, then 8 bytes (little-endian counter, or the label). */
    static byte[] nonce(long counter) {
        byte[] n = new byte[12];
        for (int i = 0; i < 8; i++) n[4 + i] = (byte) (counter >>> (8 * i));
        return n;
    }

    static byte[] nonce(String label) {
        byte[] n = new byte[12];
        byte[] l = label.getBytes(java.nio.charset.StandardCharsets.US_ASCII);
        System.arraycopy(l, 0, n, 12 - l.length, l.length);
        return n;
    }
}
