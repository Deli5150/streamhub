package com.connectsdk.service.airplay.ap2;

import com.dd.plist.BinaryPropertyListWriter;
import com.dd.plist.NSArray;
import com.dd.plist.NSData;
import com.dd.plist.NSDictionary;
import com.dd.plist.NSNumber;
import com.dd.plist.NSObject;
import com.dd.plist.PropertyListParser;
import java.io.IOException;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.Random;
import java.util.UUID;

/**
 * StreamHub: plays a video link on an Apple TV the way current tvOS expects (the AirPlay 2 "play
 * queue", as in pyatv's fix for tvOS 26 and later, postlund/pyatv#2846). The old `/play` request is
 * accepted there but leaves the TV on a black loading screen.
 *
 * One session per video: a pair-verified, encrypted control connection; an NTP timing service the
 * TV queries; the event channel it reports playback on; a status ping every 2 seconds; then the
 * video goes into the play queue and the rate is set to 1. The TV plays as long as the session stays
 * open, so close() is what stops it.
 */
public final class Ap2Session {
    /** Playback state changes ("loading", "playing", "paused", "stopped"…), and the session ending. */
    public interface Listener {
        void onState(String state);

        void onClosed(Exception error);
    }

    private static final String USER_AGENT = "AirPlay/550.10";
    private final String host;
    private final int port;
    private final HapCredentials creds;
    private final Listener listener;
    private final String sessionId = UUID.randomUUID().toString().toUpperCase(Locale.ROOT);
    private final long rtspSession = new Random().nextInt() & 0xFFFFFFFFL;
    private final String dacpId = Long.toHexString(new Random().nextLong()).toUpperCase(Locale.ROOT);
    private final String activeRemote = String.valueOf(new Random().nextInt() & 0x7FFFFFFF);
    private int cseq = 0;
    private String streamId = "1";
    private HapConnection control, events;
    private DatagramSocket timing;
    private volatile boolean closed;
    private volatile String state;

    public Ap2Session(String host, int port, HapCredentials creds, Listener listener) {
        this.host = host;
        this.port = port;
        this.creds = creds;
        this.listener = listener;
    }

    /**
     * Whether the TV still accepts these credentials (it forgets them when the pairing is removed in
     * its settings). Throws when the TV can't be reached at all.
     */
    public static boolean check(String host, int port, HapCredentials creds) throws IOException {
        HapConnection c = new HapConnection(host, port, 8000);
        try {
            c.socket.setSoTimeout(10000);
            HapPairing.verify(c, creds);
            return true;
        } catch (java.net.SocketTimeoutException e) {
            throw e;
        } catch (Exception e) {
            return false;
        } finally {
            c.close();
        }
    }

    public String state() {
        return state;
    }

    // ---------- Requests ----------

    private static byte[] plist(NSObject o) throws IOException {
        return BinaryPropertyListWriter.writeToArray(o);
    }

    private static NSDictionary parse(byte[] body) {
        try {
            NSObject o = body == null || body.length == 0 ? null : PropertyListParser.parse(body);
            return o instanceof NSDictionary ? (NSDictionary) o : null;
        } catch (Exception e) {
            return null;
        }
    }

    private HapConnection.Message rtsp(String method, String uri, byte[] body) throws IOException {
        Map<String, String> h = new LinkedHashMap<>();
        h.put("User-Agent", USER_AGENT);
        synchronized (this) {
            h.put("CSeq", String.valueOf(cseq++));
        }
        h.put("DACP-ID", dacpId);
        h.put("Active-Remote", activeRemote);
        h.put("Client-Instance", dacpId);
        if (body != null) h.put("Content-Type", "application/x-apple-binary-plist");
        HapConnection.Message m = control.request(method, uri, "RTSP/1.0", h, body);
        if (m.code() != 200) throw new IOException(method + " " + uri + " failed: " + m.code());
        return m;
    }

    private String uri() {
        return "rtsp://" + control.socket.getLocalAddress().getHostAddress() + "/" + rtspSession;
    }

    void command(NSDictionary data) throws IOException {
        NSDictionary params = new NSDictionary();
        params.put("data", new NSData(plist(data)));
        NSDictionary body = new NSDictionary();
        body.put("params", params);
        Map<String, String> h = new LinkedHashMap<>();
        h.put("User-Agent", "AirPlay/870.14.1");
        h.put("Content-Type", "application/x-apple-binary-plist");
        h.put("X-Apple-ProtocolVersion", "1");
        h.put("X-Apple-Session-ID", sessionId);
        h.put("X-Apple-StreamID", streamId);
        h.put("CSeq", "1");
        HapConnection.Message m = control.request("POST", "/command", "HTTP/1.1", h, plist(body));
        if (m.code() != 200) throw new IOException("the Apple TV refused " + data.objectForKey("type") + " (" + m.code() + ")");
    }

    // ---------- Session ----------

    /** Sets up the session and starts the video. Blocks until the TV has the video (a few seconds). */
    public void play(String url, double startSeconds) throws Exception {
        try {
            control = new HapConnection(host, port, 8000);
            control.socket.setSoTimeout(15000);
            byte[] shared = HapPairing.verify(control, creds);
            control.enableEncryption(Hkdf.sha512("Control-Salt", "Control-Write-Encryption-Key", shared), Hkdf.sha512("Control-Salt", "Control-Read-Encryption-Key", shared));

            startTiming();

            NSDictionary setup = new NSDictionary();
            setup.put("deviceID", "AA:BB:CC:DD:EE:FF");
            setup.put("sessionUUID", sessionId);
            setup.put("sessionCorrelationUUID", UUID.randomUUID().toString().toUpperCase(Locale.ROOT));
            setup.put("timingPort", timing.getLocalPort());
            setup.put("timingProtocol", "NTP");
            setup.put("isMultiSelectAirPlay", true);
            setup.put("groupContainsGroupLeader", false);
            setup.put("macAddress", "AA:BB:CC:DD:EE:FF");
            setup.put("model", "iPhone14,3");
            setup.put("name", "StreamHub");
            setup.put("osBuildVersion", "20F66");
            setup.put("osName", "iPhone OS");
            setup.put("osVersion", "16.5");
            setup.put("senderSupportsRelay", false);
            setup.put("sourceVersion", "690.7.1");
            setup.put("statsCollectionEnabled", false);
            NSDictionary setupReply = parse(rtsp("SETUP", uri(), plist(setup)).body);
            int eventPort = setupReply != null && setupReply.objectForKey("eventPort") instanceof NSNumber ? ((NSNumber) setupReply.objectForKey("eventPort")).intValue() : 0;
            if (eventPort == 0) throw new IOException("the Apple TV gave no event channel");
            startEvents(eventPort, shared);
            startFeedback();

            rtsp("GET", "/info", null);
            rtsp("RECORD", uri(), null);

            NSDictionary stream = new NSDictionary();
            stream.put("clientUUID", "2E0A9FBA-182D-4E04-8A5D-EC018BD8C408");
            stream.put("clientTypeUUID", "A6B27562-B43A-4F2D-B75F-82391E250194");
            stream.put("channelID", "36:CB:3F:E1:93:B0-RCS-1");
            stream.put("controlType", 1);
            stream.put("type", 130);
            NSDictionary streams = new NSDictionary();
            streams.put("streams", new NSArray(stream));
            NSDictionary streamReply = parse(rtsp("SETUP", uri(), plist(streams)).body);
            try {
                NSObject id = ((NSDictionary) ((NSArray) streamReply.objectForKey("streams")).objectAtIndex(0)).objectForKey("streamID");
                if (id != null) streamId = id.toString();
            } catch (Exception ignored) {
                // Keep the default stream id.
            }

            String itemUuid = UUID.randomUUID().toString().toUpperCase(Locale.ROOT);
            NSDictionary item = new NSDictionary();
            item.put("uuid", itemUuid);
            item.put("mediaType", "file");
            item.put("Content-Location", url);
            if (startSeconds > 0) item.put("Start-Position-Seconds", startSeconds);
            NSDictionary insert = new NSDictionary();
            insert.put("type", "insertPlayQueueItem");
            insert.put("item", item);
            command(insert);

            NSDictionary itemRef = new NSDictionary();
            itemRef.put("uuid", itemUuid);
            NSDictionary dateRange = new NSDictionary();
            dateRange.put("type", "setProperty");
            dateRange.put("value", true);
            dateRange.put("property", "isInterestedInDateRange");
            dateRange.put("item", itemRef);
            command(dateRange);

            NSDictionary atEnd = new NSDictionary();
            atEnd.put("type", "setProperty");
            atEnd.put("value", 1);
            atEnd.put("property", "actionAtItemEnd");
            command(atEnd);

            setRate(1.0);
        } catch (Exception e) {
            close();
            throw e;
        }
    }

    private int messageId = 1;
    private final Map<String, NSDictionary> replies = new java.util.HashMap<>();

    /** The TV's playback info (position, duration, rate…), or null if it doesn't answer within 3 seconds. */
    public NSDictionary playbackInfo() throws IOException, InterruptedException {
        String id;
        synchronized (replies) {
            id = String.valueOf(messageId++);
        }
        NSDictionary q = new NSDictionary();
        q.put("type", "playbackInfo");
        q.put("kind", "request");
        q.put("messageID", Integer.parseInt(id));
        command(q);
        long until = System.currentTimeMillis() + 3000;
        synchronized (replies) {
            while (!replies.containsKey(id) && System.currentTimeMillis() < until) replies.wait(200);
            return replies.remove(id);
        }
    }

    public void setRate(double rate) throws IOException {
        NSDictionary r = new NSDictionary();
        r.put("type", "setRate");
        r.put("rate", rate);
        command(r);
    }

    /** Answers the TV's clock queries (it won't play without them). */
    private void startTiming() throws IOException {
        timing = new DatagramSocket(0);
        Thread t = new Thread(() -> {
            byte[] buf = new byte[128];
            while (!closed) {
                try {
                    DatagramPacket p = new DatagramPacket(buf, buf.length);
                    timing.receive(p);
                    if (p.getLength() < 32) continue;
                    long now = System.currentTimeMillis();
                    long sec = now / 1000 + 0x83AA7E80L;
                    long frac = ((now % 1000) * 1000L << 32) / 1000000L;
                    byte[] r = new byte[32];
                    r[0] = buf[0];
                    r[1] = (byte) 0xD3;
                    r[2] = 0;
                    r[3] = 7;
                    System.arraycopy(buf, 24, r, 8, 8); // their send time, as the reference
                    put32(r, 16, sec);
                    put32(r, 20, frac);
                    put32(r, 24, sec);
                    put32(r, 28, frac);
                    timing.send(new DatagramPacket(r, r.length, p.getAddress(), p.getPort()));
                } catch (IOException e) {
                    if (closed) return;
                }
            }
        }, "airplay-timing");
        t.setDaemon(true);
        t.start();
    }

    private static void put32(byte[] b, int off, long v) {
        b[off] = (byte) (v >>> 24);
        b[off + 1] = (byte) (v >>> 16);
        b[off + 2] = (byte) (v >>> 8);
        b[off + 3] = (byte) v;
    }

    /** The TV reports playback on the event channel; each message is answered with 200. */
    private void startEvents(int eventPort, byte[] shared) throws Exception {
        IOException last = null;
        for (int attempt = 0; attempt < 5 && events == null; attempt++) {
            try {
                events = new HapConnection(host, eventPort, 5000);
            } catch (IOException e) {
                last = e;
                Thread.sleep(1000);
            }
        }
        if (events == null) throw last;
        events.enableEncryption(Hkdf.sha512("Events-Salt", "Events-Read-Encryption-Key", shared), Hkdf.sha512("Events-Salt", "Events-Write-Encryption-Key", shared));
        Thread t = new Thread(() -> {
            Exception error = null;
            try {
                while (!closed) {
                    HapConnection.Message m = events.read();
                    NSDictionary body = parse(m.body);
                    NSDictionary data = null;
                    if (body != null && body.objectForKey("params") instanceof NSDictionary) {
                        NSObject d = ((NSDictionary) body.objectForKey("params")).objectForKey("data");
                        if (d instanceof NSData) data = parse(((NSData) d).bytes());
                    }
                    if (data != null && "response".equals(String.valueOf(data.objectForKey("kind"))) && data.objectForKey("messageID") != null) {
                        synchronized (replies) {
                            replies.put(data.objectForKey("messageID").toString(), data);
                            replies.notifyAll();
                        }
                    } else if (data != null && "playbackState".equals(String.valueOf(data.objectForKey("type")))) {
                        NSObject params = data.objectForKey("params");
                        NSObject s = params instanceof NSDictionary ? ((NSDictionary) params).objectForKey("playbackState") : data.objectForKey("name");
                        if (s != null) {
                            state = s.toString();
                            listener.onState(state);
                        }
                    }
                    Map<String, String> h = new LinkedHashMap<>();
                    h.put("Content-Length", "0");
                    h.put("Audio-Latency", "0");
                    String server = m.header("Server");
                    if (server != null) h.put("Server", server);
                    String seq = m.header("CSeq");
                    if (seq != null) h.put("CSeq", seq);
                    String protocol = m.startLine.endsWith("HTTP/1.1") ? "HTTP/1.1" : "RTSP/1.0";
                    events.write(HapConnection.format(protocol + " 200 OK", h, null));
                }
            } catch (Exception e) {
                error = e;
            }
            boolean wasOpen = !closed;
            close();
            if (wasOpen) listener.onClosed(error);
        }, "airplay-events");
        t.setDaemon(true);
        t.start();
    }

    private void startFeedback() {
        Thread t = new Thread(() -> {
            while (!closed) {
                try {
                    Thread.sleep(2000);
                    if (!closed) rtsp("POST", "/feedback", null);
                } catch (InterruptedException e) {
                    return;
                } catch (IOException e) {
                    // Best effort, as in pyatv; a dead connection shows up on the event channel.
                }
            }
        }, "airplay-feedback");
        t.setDaemon(true);
        t.start();
    }

    /** Stops the video (the TV goes back to what it showed before) and ends the session. */
    public void close() {
        closed = true;
        if (control != null) control.close();
        if (events != null) events.close();
        if (timing != null) timing.close();
    }

    public boolean isOpen() {
        return !closed;
    }
}
