package com.connectsdk.service.airplay.ap2;

/**
 * StreamHub: what pairing with an Apple TV leaves: its long-term public key and identifier, and
 * this phone's long-term key and identifier. Stored as four hex strings joined by ':' (the format
 * pyatv uses).
 */
public final class HapCredentials {
    final byte[] atvLtpk, ltsk, atvId, clientId;

    HapCredentials(byte[] atvLtpk, byte[] ltsk, byte[] atvId, byte[] clientId) {
        this.atvLtpk = atvLtpk;
        this.ltsk = ltsk;
        this.atvId = atvId;
        this.clientId = clientId;
    }

    public static HapCredentials parse(String s) {
        if (s == null) return null;
        String[] p = s.trim().split(":");
        if (p.length != 4) return null;
        try {
            return new HapCredentials(hex(p[0]), hex(p[1]), hex(p[2]), hex(p[3]));
        } catch (IllegalArgumentException e) {
            return null;
        }
    }

    @Override
    public String toString() {
        return hex(atvLtpk) + ":" + hex(ltsk) + ":" + hex(atvId) + ":" + hex(clientId);
    }

    static byte[] hex(String s) {
        if (s.length() % 2 != 0) throw new IllegalArgumentException("odd hex");
        byte[] out = new byte[s.length() / 2];
        for (int i = 0; i < out.length; i++) out[i] = (byte) Integer.parseInt(s.substring(i * 2, i * 2 + 2), 16);
        return out;
    }

    static String hex(byte[] b) {
        StringBuilder sb = new StringBuilder();
        for (byte x : b) sb.append(String.format("%02x", x));
        return sb.toString();
    }
}
