package com.connectsdk.service.airplay.ap2;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;

/**
 * StreamHub: an HTTP/RTSP connection to an Apple TV, plain until pair-verify, then encrypted with
 * HomeKit's framing (each frame: 2-byte little-endian length, ChaCha20-Poly1305 sealed data with the
 * length as associated data, nonces counting up per direction).
 */
final class HapConnection {
    static final class Message {
        final String startLine;
        final Map<String, String> headers;
        final byte[] body;

        Message(String startLine, Map<String, String> headers, byte[] body) {
            this.startLine = startLine;
            this.headers = headers;
            this.body = body;
        }

        int code() {
            String[] p = startLine.split(" ");
            try {
                return p.length > 1 ? Integer.parseInt(p[1]) : -1;
            } catch (NumberFormatException e) {
                return -1;
            }
        }

        String header(String name) {
            for (Map.Entry<String, String> e : headers.entrySet()) if (e.getKey().equalsIgnoreCase(name)) return e.getValue();
            return null;
        }
    }

    final Socket socket;
    private final InputStream in;
    private final OutputStream out;
    private byte[] writeKey, readKey;
    private long writeCounter, readCounter;
    private final ByteArrayOutputStream plain = new ByteArrayOutputStream();
    private byte[] pending = new byte[0];

    HapConnection(String host, int port, int timeoutMs) throws IOException {
        socket = new Socket();
        socket.connect(new InetSocketAddress(host, port), timeoutMs);
        socket.setTcpNoDelay(true);
        socket.setKeepAlive(true);
        in = socket.getInputStream();
        out = socket.getOutputStream();
    }

    void enableEncryption(byte[] writeKey, byte[] readKey) {
        this.writeKey = writeKey;
        this.readKey = readKey;
    }

    synchronized void write(byte[] data) throws IOException {
        if (writeKey == null) {
            out.write(data);
            out.flush();
            return;
        }
        ByteArrayOutputStream buf = new ByteArrayOutputStream();
        for (int pos = 0; pos < data.length; pos += 1024) {
            int len = Math.min(1024, data.length - pos);
            byte[] frame = new byte[len];
            System.arraycopy(data, pos, frame, 0, len);
            byte[] aad = {(byte) len, (byte) (len >>> 8)};
            buf.write(aad);
            buf.write(ChaChaPoly.encrypt(writeKey, ChaChaPoly.nonce(writeCounter++), aad, frame));
        }
        out.write(buf.toByteArray());
        out.flush();
    }

    /** Reads more plaintext into `pending`. */
    private void fill() throws IOException {
        if (readKey == null) {
            byte[] chunk = new byte[4096];
            int n = in.read(chunk);
            if (n < 0) throw new IOException("connection closed");
            append(chunk, n);
            return;
        }
        byte[] lenBytes = readFully(2);
        int len = (lenBytes[0] & 0xFF) | (lenBytes[1] & 0xFF) << 8;
        byte[] sealed = readFully(len + 16);
        try {
            byte[] frame = ChaChaPoly.decrypt(readKey, ChaChaPoly.nonce(readCounter++), lenBytes, sealed);
            append(frame, frame.length);
        } catch (GeneralSecurityException e) {
            throw new IOException("couldn't decrypt the Apple TV's reply", e);
        }
    }

    private byte[] readFully(int n) throws IOException {
        byte[] b = new byte[n];
        int pos = 0;
        while (pos < n) {
            int r = in.read(b, pos, n - pos);
            if (r < 0) throw new IOException("connection closed");
            pos += r;
        }
        return b;
    }

    private void append(byte[] chunk, int n) {
        byte[] next = new byte[pending.length + n];
        System.arraycopy(pending, 0, next, 0, pending.length);
        System.arraycopy(chunk, 0, next, pending.length, n);
        pending = next;
    }

    private static int indexOf(byte[] b, byte[] needle) {
        outer:
        for (int i = 0; i + needle.length <= b.length; i++) {
            for (int j = 0; j < needle.length; j++) if (b[i + j] != needle[j]) continue outer;
            return i;
        }
        return -1;
    }

    private static final byte[] HEADER_END = {'\r', '\n', '\r', '\n'};

    /** Reads one HTTP/RTSP message (a reply, or a request the Apple TV sends on the event channel). */
    Message read() throws IOException {
        int end;
        while ((end = indexOf(pending, HEADER_END)) < 0) fill();
        String head = new String(pending, 0, end, StandardCharsets.UTF_8);
        String[] lines = head.split("\r\n");
        Map<String, String> headers = new LinkedHashMap<>();
        for (int i = 1; i < lines.length; i++) {
            int c = lines[i].indexOf(':');
            if (c > 0) headers.put(lines[i].substring(0, c).trim(), lines[i].substring(c + 1).trim());
        }
        int length = 0;
        for (Map.Entry<String, String> e : headers.entrySet()) if (e.getKey().equalsIgnoreCase("Content-Length")) length = Integer.parseInt(e.getValue());
        int bodyStart = end + 4;
        while (pending.length < bodyStart + length) fill();
        byte[] body = new byte[length];
        System.arraycopy(pending, bodyStart, body, 0, length);
        byte[] rest = new byte[pending.length - bodyStart - length];
        System.arraycopy(pending, bodyStart + length, rest, 0, rest.length);
        pending = rest;
        return new Message(lines[0], headers, body);
    }

    static byte[] format(String startLine, Map<String, String> headers, byte[] body) {
        StringBuilder sb = new StringBuilder(startLine).append("\r\n");
        for (Map.Entry<String, String> e : headers.entrySet()) sb.append(e.getKey()).append(": ").append(e.getValue()).append("\r\n");
        if (body != null && body.length > 0) sb.append("Content-Length: ").append(body.length).append("\r\n");
        sb.append("\r\n");
        byte[] head = sb.toString().getBytes(StandardCharsets.UTF_8);
        return body == null || body.length == 0 ? head : Keys.concat(head, body);
    }

    /** Sends a request and waits for its reply. */
    synchronized Message request(String method, String path, String protocol, Map<String, String> headers, byte[] body) throws IOException {
        write(format(method + " " + path + " " + protocol, headers, body));
        return read();
    }

    void close() {
        try {
            socket.close();
        } catch (IOException ignored) {
        }
    }

    static String lower(String s) {
        return s.toLowerCase(Locale.ROOT);
    }
}
