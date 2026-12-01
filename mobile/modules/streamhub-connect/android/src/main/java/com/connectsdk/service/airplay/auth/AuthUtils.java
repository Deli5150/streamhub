package com.connectsdk.service.airplay.auth;

import android.content.Context;
import android.content.pm.PackageManager;
import android.util.Log;

import com.connectsdk.discovery.DiscoveryManager;
import com.dd.plist.NSDictionary;
import com.dd.plist.PropertyListParser;

import java.io.ByteArrayOutputStream;
import java.io.DataOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.Socket;
import java.util.Map;
import java.util.Random;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Created by Martin on 24.05.2017.
 */
public class AuthUtils {

    static byte[] concatByteArrays(byte[]... byteArrays) throws IOException {
        ByteArrayOutputStream byteArrayOutputStream = new ByteArrayOutputStream();
        for (byte[] bytes : byteArrays) {
            byteArrayOutputStream.write(bytes);
        }
        return byteArrayOutputStream.toByteArray();
    }

    static byte[] createPList(Map<String, ? extends Object> properties) throws IOException {
        ByteArrayOutputStream plistOutputStream = new ByteArrayOutputStream();
        NSDictionary root = new NSDictionary();
        for (Map.Entry<String, ? extends Object> property : properties.entrySet()) {
            root.put(property.getKey(), property.getValue());
        }
        PropertyListParser.saveAsBinary(root, plistOutputStream);
        return plistOutputStream.toByteArray();
    }

    /**
     * StreamHub: the session the next requests belong to (sent as X-Apple-Session-ID, which newer
     * Apple TVs want with /play and the playback commands). Set by AirPlayService on connect.
     */
    public static volatile String sessionId = null;

    private static final int PLAY_RETRIES = 3;

    public synchronized static String putData(Socket socket, String path, String contentType, byte[] data) throws IOException {
        return new String(request(socket, "PUT", path, contentType, data), "UTF-8");
    }

    public synchronized static String getData(Socket socket, String path) throws IOException {
        return new String(request(socket, "GET", path, null, null), "UTF-8");
    }

    public synchronized static byte[] postData(Socket socket, String path, String contentType, byte[] data) throws IOException {
        // Apple TVs sometimes answer /play with 500 Internal Server Error and then accept the same
        // request a moment later.
        for (int attempt = 1; ; attempt++) {
            try {
                return request(socket, "POST", path, contentType, data);
            } catch (StatusException e) {
                if (e.statusCode != 500 || !path.startsWith("/play") || attempt >= PLAY_RETRIES) throw e;
                try {
                    Thread.sleep(1000);
                } catch (InterruptedException interrupted) {
                    throw e;
                }
            }
        }
    }

    /** A response other than 200; its message ends with the status code (AirPlayServiceSocketClient parses it). */
    static class StatusException extends IOException {
        final int statusCode;

        StatusException(int statusCode) {
            super("Invalid status code " + statusCode);
            this.statusCode = statusCode;
        }
    }

    /**
     * StreamHub: one HTTP/1.0 request on the AirPlay connection. The whole response, body included, is
     * read before a bad status is reported, so the next request on the same socket starts clean (the
     * original read a 500's body as the start of the retried request's response).
     */
    private static byte[] request(Socket socket, String method, String path, String contentType, byte[] data) throws IOException {
        DataOutputStream wr = new DataOutputStream(socket.getOutputStream());
        wr.writeBytes(method + " " + path + " HTTP/1.0\r\n");
        wr.writeBytes("User-Agent: MediaControl/1.0\r\n");
        wr.writeBytes("Connection: keep-alive\r\n");
        String session = sessionId;
        if (session != null && !path.startsWith("/pair")) {
            wr.writeBytes("X-Apple-Session-ID: " + session + "\r\n");
        }
        wr.writeBytes("Content-Length: " + (data != null ? data.length : 0) + "\r\n");
        if (data != null && contentType != null) {
            wr.writeBytes("Content-Type: " + contentType + "\r\n");
        }
        wr.writeBytes("\r\n");
        if (data != null) {
            wr.write(data);
        }
        wr.flush();

        Pattern statusPattern = Pattern.compile("HTTP[^ ]+ (\\d{3})");
        Pattern contentLengthPattern = Pattern.compile("(?i)Content-Length: *(\\d+)");

        InputStream in = socket.getInputStream();
        int contentLength = 0;
        int statusCode = 0;
        String line;
        while ((line = AuthUtils.readLine(in)) != null) {
            Matcher statusMatcher = statusPattern.matcher(line);
            if (statusCode == 0 && statusMatcher.find()) {
                statusCode = Integer.parseInt(statusMatcher.group(1));
            }
            Matcher contentLengthMatcher = contentLengthPattern.matcher(line);
            if (contentLengthMatcher.find()) {
                contentLength = Integer.parseInt(contentLengthMatcher.group(1));
            }
            if (line.trim().isEmpty()) {
                break;
            }
        }

        ByteArrayOutputStream response = new ByteArrayOutputStream();
        byte[] buffer = new byte[0xFFFF];
        while (response.size() < contentLength) {
            int len = in.read(buffer, 0, Math.min(buffer.length, contentLength - response.size()));
            if (len == -1) break;
            response.write(buffer, 0, len);
        }

        if (statusCode != 200) {
            throw new StatusException(statusCode);
        }
        return response.toByteArray();
    }

    private static String readLine(InputStream inputStream) throws IOException {
        ByteArrayOutputStream byteArrayOutputStream = new ByteArrayOutputStream();
        int c;
        for (c = inputStream.read(); c != '\n' && c != -1; c = inputStream.read()) {
            byteArrayOutputStream.write(c);
        }
        if (c == -1 && byteArrayOutputStream.size() == 0) {
            return null;
        }
        String line = byteArrayOutputStream.toString("UTF-8");
        return line;
    }

    public static String randomString(final int length) {
        char[] chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789".toCharArray();
        Random rnd = new Random();
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < length; i++)
            sb.append(chars[rnd.nextInt(chars.length)]);

        return sb.toString();
    }

}
