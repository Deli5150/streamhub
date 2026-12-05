package com.connectsdk.service.airplay.ap2;

import java.io.IOException;
import java.math.BigInteger;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;

/**
 * StreamHub: HomeKit pairing with an Apple TV over AirPlay (what pyatv does): pair-setup with the
 * PIN the TV shows (SRP-6a, 3072-bit group, SHA-512), then pair-verify on each new connection, which
 * gives the keys that encrypt it.
 */
public final class HapPairing {
    private static final BigInteger N = new BigInteger("FFFFFFFFFFFFFFFFC90FDAA22168C234C4C6628B80DC1CD129024E088A67CC74020BBEA63B139B22514A08798E3404DDEF9519B3CD3A431B302B0A6DF25F14374FE1356D6D51C245E485B576625E7EC6F44C42E9A637ED6B0BFF5CB6F406B7EDEE386BFB5A899FA5AE9F24117C4B1FE649286651ECE45B3DC2007CB8A163BF0598DA48361C55D39A69163FA8FD24CF5F83655D23DCA3AD961C62F356208552BB9ED529077096966D670C354E4ABC9804F1746C08CA18217C32905E462E36CE3BE39E772C180E86039B2783A2EC07A28FB5C55DF06F4C52C9DE2BCBF6955817183995497CEA956AE515D2261898FA051015728E5A8AAAC42DAD33170D04507A33A85521ABDF1CBA64ECFB850458DBEF0A8AEA71575D060C7DB3970F85A6E1E4C7ABF5AE8CDB0933D71E8C94E04A25619DCEE3D2261AD2EE6BF12FFA06D98A0864D87602733EC86A64521F2B18177B200CBBE117577A615D6C770988C0BAD946E208E24FA074E5AB3143DB5BFCE0FD108E4B82D120A93AD2CAFFFFFFFFFFFFFFFF", 16);
    private static final BigInteger G = BigInteger.valueOf(5);

    static Map<String, String> headers() {
        Map<String, String> h = new LinkedHashMap<>();
        h.put("User-Agent", "AirPlay/870.14.1");
        h.put("Connection", "keep-alive");
        h.put("X-Apple-HKP", "3");
        h.put("Content-Type", "application/octet-stream");
        return h;
    }

    private static Map<Integer, byte[]> post(HapConnection c, String path, byte[] body) throws IOException {
        HapConnection.Message m = c.request("POST", path, "HTTP/1.1", headers(), body);
        if (m.code() != 200) throw new IOException(path + " failed: HTTP " + m.code());
        Map<Integer, byte[]> tlv = Tlv8.decode(m.body);
        if (tlv.containsKey(Tlv8.ERROR)) throw new IOException(path + " refused (error " + (tlv.get(Tlv8.ERROR)[0] & 0xFF) + ")");
        return tlv;
    }

    // ---------- Pair-setup ----------

    private final HapConnection conn;
    private final byte[] seed = Keys.random(32);
    private final byte[] pairingId = UUID.randomUUID().toString().getBytes(StandardCharsets.UTF_8);
    private byte[] atvSalt, atvPublic;

    private HapPairing(HapConnection conn) {
        this.conn = conn;
    }

    /** Asks the Apple TV to show a PIN. Finish with finish(pin) on the returned object. */
    public static HapPairing start(String host, int port) throws IOException {
        HapConnection c = new HapConnection(host, port, 8000);
        c.socket.setSoTimeout(15000);
        try {
            HapConnection.Message pin = c.request("POST", "/pair-pin-start", "HTTP/1.1", headers(), new byte[0]);
            if (pin.code() != 200) throw new IOException("the Apple TV didn't start pairing (HTTP " + pin.code() + ")");
            HapPairing p = new HapPairing(c);
            Map<Integer, byte[]> m2 = post(c, "/pair-setup", Tlv8.encode(Tlv8.METHOD, new byte[] {0}, Tlv8.SEQ_NO, new byte[] {1}));
            p.atvSalt = m2.get(Tlv8.SALT);
            p.atvPublic = m2.get(Tlv8.PUBLIC_KEY);
            if (p.atvSalt == null || p.atvPublic == null) throw new IOException("the Apple TV sent no pairing challenge");
            return p;
        } catch (IOException e) {
            c.close();
            throw e;
        }
    }

    private static byte[] sha512(byte[]... parts) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-512");
            for (byte[] p : parts) md.update(p);
            return md.digest();
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    /** A number as its shortest big-endian bytes (as srptools hashes them). */
    private static byte[] bytes(BigInteger v) {
        byte[] b = v.toByteArray();
        if (b.length > 1 && b[0] == 0) {
            byte[] t = new byte[b.length - 1];
            System.arraycopy(b, 1, t, 0, t.length);
            return t;
        }
        return b;
    }

    private static byte[] pad(BigInteger v) {
        byte[] b = bytes(v);
        int size = bytes(N).length;
        if (b.length >= size) return b;
        byte[] out = new byte[size];
        System.arraycopy(b, 0, out, size - b.length, b.length);
        return out;
    }

    private static BigInteger num(byte[] b) {
        return new BigInteger(1, b);
    }

    /** Finishes pairing with the PIN shown on the TV; returns the credentials to keep. */
    public HapCredentials finish(String pinCode) throws Exception {
        try {
            BigInteger a = num(Keys.random(32));
            BigInteger A = G.modPow(a, N);
            BigInteger B = num(atvPublic);
            BigInteger salt = num(atvSalt);
            BigInteger k = num(sha512(bytes(N), pad(G)));
            BigInteger u = num(sha512(pad(A), pad(B)));
            BigInteger x = num(sha512(bytes(salt), sha512(("Pair-Setup:" + pinCode).getBytes(StandardCharsets.UTF_8))));
            BigInteger S = B.subtract(k.multiply(G.modPow(x, N))).modPow(a.add(u.multiply(x)), N);
            byte[] K = sha512(bytes(S));
            BigInteger hnXorHg = num(sha512(bytes(N))).xor(num(sha512(bytes(G))));
            byte[] M1 = sha512(bytes(hnXorHg), sha512("Pair-Setup".getBytes(StandardCharsets.UTF_8)), bytes(salt), bytes(A), bytes(B), K);

            Map<Integer, byte[]> m4 = post(conn, "/pair-setup", Tlv8.encode(Tlv8.SEQ_NO, new byte[] {3}, Tlv8.PUBLIC_KEY, bytes(A), Tlv8.PROOF, M1));
            byte[] expected = sha512(bytes(A), M1, K);
            if (!MessageDigest.isEqual(expected, m4.get(Tlv8.PROOF))) throw new IOException("wrong PIN");

            byte[] deviceX = Hkdf.sha512("Pair-Setup-Controller-Sign-Salt", "Pair-Setup-Controller-Sign-Info", K);
            byte[] sessionKey = Hkdf.sha512("Pair-Setup-Encrypt-Salt", "Pair-Setup-Encrypt-Info", K);
            byte[] ltpk = Keys.edPublic(seed);
            byte[] signature = Keys.edSign(seed, Keys.concat(deviceX, pairingId, ltpk));
            byte[] sub = Tlv8.encode(Tlv8.IDENTIFIER, pairingId, Tlv8.PUBLIC_KEY, ltpk, Tlv8.SIGNATURE, signature);
            byte[] sealed = ChaChaPoly.encrypt(sessionKey, ChaChaPoly.nonce("PS-Msg05"), null, sub);
            Map<Integer, byte[]> m6 = post(conn, "/pair-setup", Tlv8.encode(Tlv8.SEQ_NO, new byte[] {5}, Tlv8.ENCRYPTED_DATA, sealed));
            Map<Integer, byte[]> atv = Tlv8.decode(ChaChaPoly.decrypt(sessionKey, ChaChaPoly.nonce("PS-Msg06"), null, m6.get(Tlv8.ENCRYPTED_DATA)));
            return new HapCredentials(atv.get(Tlv8.PUBLIC_KEY), seed, atv.get(Tlv8.IDENTIFIER), pairingId);
        } finally {
            conn.close();
        }
    }

    public void cancel() {
        conn.close();
    }

    // ---------- Pair-verify ----------

    /** Verifies the credentials on a new connection; returns the shared secret the session keys come from. */
    static byte[] verify(HapConnection c, HapCredentials creds) throws Exception {
        byte[][] pair = Keys.x25519Pair();
        Map<Integer, byte[]> m2 = post(c, "/pair-verify", Tlv8.encode(Tlv8.SEQ_NO, new byte[] {1}, Tlv8.PUBLIC_KEY, pair[1]));
        byte[] atvSession = m2.get(Tlv8.PUBLIC_KEY);
        byte[] shared = Keys.x25519(pair[0], atvSession);
        byte[] key = Hkdf.sha512("Pair-Verify-Encrypt-Salt", "Pair-Verify-Encrypt-Info", shared);
        Map<Integer, byte[]> inner = Tlv8.decode(ChaChaPoly.decrypt(key, ChaChaPoly.nonce("PV-Msg02"), null, m2.get(Tlv8.ENCRYPTED_DATA)));
        byte[] id = inner.get(Tlv8.IDENTIFIER);
        if (!MessageDigest.isEqual(id, creds.atvId)) throw new IOException("this isn't the Apple TV StreamHub paired with");
        if (!Keys.edVerify(creds.atvLtpk, Keys.concat(atvSession, id, pair[1]), inner.get(Tlv8.SIGNATURE))) throw new IOException("the Apple TV's signature didn't check out");
        byte[] signature = Keys.edSign(creds.ltsk, Keys.concat(pair[1], creds.clientId, atvSession));
        byte[] sealed = ChaChaPoly.encrypt(key, ChaChaPoly.nonce("PV-Msg03"), null, Tlv8.encode(Tlv8.IDENTIFIER, creds.clientId, Tlv8.SIGNATURE, signature));
        post(c, "/pair-verify", Tlv8.encode(Tlv8.SEQ_NO, new byte[] {3}, Tlv8.ENCRYPTED_DATA, sealed));
        return shared;
    }
}
