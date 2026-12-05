package com.connectsdk.service.airplay.ap2;

import java.io.ByteArrayOutputStream;
import java.util.LinkedHashMap;
import java.util.Map;

/** StreamHub: HomeKit's TLV8 encoding (type, length, value; values over 255 bytes are split). */
final class Tlv8 {
    static final int METHOD = 0x00, IDENTIFIER = 0x01, SALT = 0x02, PUBLIC_KEY = 0x03, PROOF = 0x04,
            ENCRYPTED_DATA = 0x05, SEQ_NO = 0x06, ERROR = 0x07, SIGNATURE = 0x0A;

    private Tlv8() {}

    static byte[] encode(Object... typeValuePairs) {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        for (int i = 0; i < typeValuePairs.length; i += 2) {
            int type = (Integer) typeValuePairs[i];
            byte[] value = (byte[]) typeValuePairs[i + 1];
            int pos = 0;
            do {
                int size = Math.min(255, value.length - pos);
                out.write(type);
                out.write(size);
                out.write(value, pos, size);
                pos += size;
            } while (pos < value.length);
        }
        return out.toByteArray();
    }

    static Map<Integer, byte[]> decode(byte[] data) {
        Map<Integer, byte[]> out = new LinkedHashMap<>();
        int pos = 0;
        while (pos + 2 <= data.length) {
            int type = data[pos] & 0xFF;
            int size = data[pos + 1] & 0xFF;
            byte[] value = new byte[size];
            System.arraycopy(data, pos + 2, value, 0, size);
            byte[] prev = out.get(type);
            if (prev != null) {
                byte[] joined = new byte[prev.length + size];
                System.arraycopy(prev, 0, joined, 0, prev.length);
                System.arraycopy(value, 0, joined, prev.length, size);
                value = joined;
            }
            out.put(type, value);
            pos += 2 + size;
        }
        return out;
    }
}
