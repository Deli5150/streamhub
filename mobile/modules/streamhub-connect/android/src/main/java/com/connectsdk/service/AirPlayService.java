/*
 * AirPlayService
 * Connect SDK
 * 
 * Copyright (c) 2020 LG Electronics.
 * Created by Seokhee Lee on 28 Aug 2020
 * 
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

package com.connectsdk.service;

import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.util.Log;

import com.connectsdk.core.ImageInfo;
import com.connectsdk.core.MediaInfo;
import com.connectsdk.core.Util;
import com.connectsdk.discovery.DiscoveryFilter;
import com.connectsdk.discovery.DiscoveryManager;
import com.connectsdk.etc.helper.DeviceServiceReachability;
import com.connectsdk.service.airplay.AirPlayServiceSocketClient;
import com.connectsdk.service.airplay.PListParser;
import com.connectsdk.service.airplay.ap2.Ap2Session;
import com.connectsdk.service.airplay.ap2.HapCredentials;
import com.connectsdk.service.airplay.ap2.HapPairing;
import com.dd.plist.NSNumber;
import com.connectsdk.service.capability.CapabilityMethods;
import com.connectsdk.service.capability.MediaControl;
import com.connectsdk.service.capability.MediaPlayer;
import com.connectsdk.service.capability.listeners.ResponseListener;
import com.connectsdk.service.command.ServiceCommand;
import com.connectsdk.service.command.ServiceCommandError;
import com.connectsdk.service.command.ServiceSubscription;
import com.connectsdk.service.config.AirPlayServiceConfig;
import com.connectsdk.service.config.ServiceConfig;
import com.connectsdk.service.config.ServiceDescription;
import com.connectsdk.service.sessions.LaunchSession;
import com.connectsdk.service.sessions.LaunchSession.LaunchSessionType;
import com.dd.plist.BinaryPropertyListWriter;
import com.dd.plist.NSDictionary;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.MalformedURLException;
import java.net.URL;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.StringTokenizer;
import java.util.Timer;
import java.util.TimerTask;
import java.util.UUID;

public class AirPlayService extends DeviceService implements MediaPlayer, MediaControl {
    public static final String X_APPLE_SESSION_ID = "X-Apple-Session-ID";
    public static final String ID = "AirPlay";
    private static final long KEEP_ALIVE_PERIOD = 15000;
    private final static String CHARSET = "UTF-8";
    private String mSessionId;
    private Timer timer;
    private AirPlayServiceSocketClient socketClient;

    // StreamHub: Apple TVs on tvOS 26 and later take a /play'd link but stay on a black loading
    // screen, so videos go through an AirPlay 2 session instead (service/airplay/ap2, after pyatv's
    // fix, postlund/pyatv#2846), with HomeKit pairing in place of the old PIN pairing.
    private static final int AIRPLAY_PORT = 7000;
    private volatile Ap2Session ap2;
    private volatile HapPairing hapPairing;
    private volatile boolean hapReady;

    private static void background(Runnable r) {
        Thread t = new Thread(r, "airplay");
        t.setDaemon(true);
        t.start();
    }

    private HapCredentials hapCredentials() {
        return HapCredentials.parse(getAirPlayServiceConfig().getHapCredentials());
    }

    private void connectionFailed(final String message) {
        hapReady = false;
        Util.runOnUI(new Runnable() {
            @Override
            public void run() {
                if (listener != null) listener.onConnectionFailure(AirPlayService.this, new ServiceCommandError(message));
            }
        });
    }

    /** Asks the TV to show a code; the user types it in (sendPairingKey). */
    private void startHapPairing() {
        try {
            final HapPairing pairing = HapPairing.start(getServiceDescription().getIpAddress(), AIRPLAY_PORT);
            hapPairing = pairing;
            if (DiscoveryManager.getInstance().getPairingLevel().compareTo(DiscoveryManager.PairingLevel.ON) >= 0) {
                Util.runOnUI(new Runnable() {
                    @Override
                    public void run() {
                        if (listener != null) listener.onPairingRequired(AirPlayService.this, PairingType.PIN_CODE, null);
                    }
                });
            }
            // A minute to read the code off the TV and type it in.
            Util.runOnUI(new Runnable() {
                @Override
                public void run() {
                    new android.os.Handler(android.os.Looper.getMainLooper()).postDelayed(new Runnable() {
                        @Override
                        public void run() {
                            if (hapPairing == pairing && !hapReady) {
                                hapPairing = null;
                                pairing.cancel();
                                connectionFailed("Pairing Timeout");
                            }
                        }
                    }, 60000);
                }
            });
        } catch (Exception e) {
            Log.w(Util.T, "AirPlay pairing didn't start", e);
            connectionFailed(String.valueOf(e.getMessage()));
        }
    }

    private void postState(String state) {
        Log.d(Util.T, "AirPlay playback: " + state);
    }

    /** Seconds from AirPlay's CMTime dictionary ({value, timescale}). */
    private static long cmTimeMillis(Object o) {
        if (!(o instanceof NSDictionary)) return 0;
        NSDictionary d = (NSDictionary) o;
        Object v = d.objectForKey("value"), t = d.objectForKey("timescale");
        if (!(v instanceof NSNumber) || !(t instanceof NSNumber) || ((NSNumber) t).longValue() == 0) return 0;
        return ((NSNumber) v).longValue() * 1000 / ((NSNumber) t).longValue();
    }

    @Override
    public CapabilityPriorityLevel getPriorityLevel(Class<? extends CapabilityMethods> clazz) {
        if (clazz.equals(MediaPlayer.class)) {
            return getMediaPlayerCapabilityLevel();
        }
        else if (clazz.equals(MediaControl.class)) {
            return getMediaControlCapabilityLevel();
        }
        return CapabilityPriorityLevel.NOT_SUPPORTED;
    }

    interface PlaybackPositionListener {
        void onGetPlaybackPositionSuccess(long duration, long position);
        void onGetPlaybackPositionFailed(ServiceCommandError error);
    }

    public AirPlayService(ServiceDescription serviceDescription, ServiceConfig serviceConf) {
        super(serviceDescription, serviceConf);
        serviceConfig = new AirPlayServiceConfig(serviceConf.toJSONObject());
        pairingType = PairingType.PIN_CODE;
    }

    public static DiscoveryFilter discoveryFilter() {
        return new DiscoveryFilter(ID, "_airplay._tcp.local.");
    }

    @Override
    public MediaControl getMediaControl() {
        return this;
    }

    @Override
    public CapabilityPriorityLevel getMediaControlCapabilityLevel() {
        return CapabilityPriorityLevel.HIGH;
    }

    @Override
    public void play(ResponseListener<Object> listener) {
        setRate(1.0, listener);
    }

    private void setRate(final double rate, final ResponseListener<Object> listener) {
        final Ap2Session session = ap2;
        if (session == null) {
            Util.postError(listener, new ServiceCommandError("Nothing is playing"));
            return;
        }
        background(new Runnable() {
            @Override
            public void run() {
                try {
                    session.setRate(rate);
                    Util.postSuccess(listener, null);
                } catch (Exception e) {
                    Util.postError(listener, new ServiceCommandError(String.valueOf(e.getMessage())));
                }
            }
        });
    }

    @Override
    public void pause(ResponseListener<Object> listener) {
        setRate(0.0, listener);
    }

    @Override
    public void stop(ResponseListener<Object> listener) {
        // The session ending is what stops the video on the TV.
        final Ap2Session session = ap2;
        ap2 = null;
        if (session != null) background(new Runnable() {
            @Override
            public void run() {
                session.close();
            }
        });
        Util.postSuccess(listener, null);
    }

    @Override
    public void rewind(ResponseListener<Object> listener) {
        Map <String,String> params = new HashMap<String,String>();
        params.put("value", "-2.000000");

        String uri = getRequestURL("rate", params);

        ServiceCommand<ResponseListener<Object>> request = new ServiceCommand<ResponseListener<Object>>(this, uri, null, listener);
        request.send();
    }

    @Override
    public void fastForward(ResponseListener<Object> listener) {
        Map <String,String> params = new HashMap<String,String>();
        params.put("value", "2.000000");

        String uri = getRequestURL("rate", params);

        ServiceCommand<ResponseListener<Object>> request = new ServiceCommand<ResponseListener<Object>>(this, uri, null, listener);
        request.send();
    }

    @Override
    public void previous(ResponseListener<Object> listener) {
        Util.postError(listener, ServiceCommandError.notSupported());
    }

    @Override
    public void next(ResponseListener<Object> listener) {
        Util.postError(listener, ServiceCommandError.notSupported());
    }

    @Override
    public void seek(long position, ResponseListener<Object> listener) {
        // No seek command is known for AirPlay 2's play queue (videos start from the beginning).
        Util.postError(listener, ServiceCommandError.notSupported());
    }

    @Override
    public void getPosition(final PositionListener listener) {
        getPlaybackPosition(new PlaybackPositionListener() {

            @Override
            public void onGetPlaybackPositionSuccess(long duration, long position) {
                Util.postSuccess(listener, position);
            }

            @Override
            public void onGetPlaybackPositionFailed(ServiceCommandError error) {
                Util.postError(listener, new ServiceCommandError(0, "Unable to get position", null));
            }
        });
    }

    /**
     * AirPlay has the same response for Buffering and Finished states that's why this method
     * always returns Finished state for video which is not ready to play.
     * @param listener
     */
    @Override
    public void getPlayState(final PlayStateListener listener) {
        Ap2Session session = ap2;
        String state = session == null ? null : session.state();
        PlayStateStatus status = state == null ? PlayStateStatus.Unknown
                : state.equals("playing") ? PlayStateStatus.Playing
                : state.equals("paused") ? PlayStateStatus.Paused
                : state.equals("loading") ? PlayStateStatus.Buffering
                : state.equals("stopped") ? PlayStateStatus.Finished : PlayStateStatus.Unknown;
        Util.postSuccess(listener, status);
    }

    @SuppressWarnings("unused")
    private void getLegacyPlayState(final PlayStateListener listener) {
        getPlaybackInfo(new ResponseListener<Object>() {

            @Override
            public void onSuccess(Object object) {
                PlayStateStatus playState = PlayStateStatus.Unknown;
                try {
                    JSONObject response = new PListParser().parse(object.toString());
                    if (!response.has("rate")) {
                        playState = PlayStateStatus.Finished;
                    } else {
                        int rate = response.getInt("rate");
                        if (rate == 0) {
                            playState = PlayStateStatus.Paused;
                        } else if (rate == 1) {
                            playState = PlayStateStatus.Playing;
                        }
                    }
                    Util.postSuccess(listener, playState);
                } catch (Exception e) {
                    Util.postError(listener, new ServiceCommandError(500, e.getMessage(), null));
                }
            }

            @Override
            public void onError(ServiceCommandError error) {
                Util.postError(listener, error);
            }
        });
    }

    @Override
    public void getDuration(final DurationListener listener) {
        getPlaybackPosition(new PlaybackPositionListener() {

            @Override
            public void onGetPlaybackPositionSuccess(long duration, long position) {
                Util.postSuccess(listener, duration);
            }

            @Override
            public void onGetPlaybackPositionFailed(ServiceCommandError error) {
                Util.postError(listener, new ServiceCommandError(0, "Unable to get duration", null));
            }
        });
    }

    private void getPlaybackPosition(final PlaybackPositionListener listener) {
        final Ap2Session session = ap2;
        if (session == null) {
            listener.onGetPlaybackPositionFailed(new ServiceCommandError("Nothing is playing"));
            return;
        }
        background(new Runnable() {
            @Override
            public void run() {
                try {
                    NSDictionary reply = session.playbackInfo();
                    Object info = reply == null ? null : reply.objectForKey("info");
                    if (!(info instanceof NSDictionary)) throw new IOException("no playback info");
                    long duration = cmTimeMillis(((NSDictionary) info).objectForKey("duration"));
                    long position = cmTimeMillis(((NSDictionary) info).objectForKey("position"));
                    listener.onGetPlaybackPositionSuccess(duration, position);
                } catch (Exception e) {
                    listener.onGetPlaybackPositionFailed(new ServiceCommandError(String.valueOf(e.getMessage())));
                }
            }
        });
    }

    @SuppressWarnings("unused")
    private void getLegacyPlaybackPosition(final PlaybackPositionListener listener) {
        ResponseListener<Object> responseListener = new ResponseListener<Object>() {

            @Override
            public void onSuccess(Object response) {
                String strResponse = (String) response;

                long duration = 0;
                long position = 0;

                StringTokenizer st = new StringTokenizer(strResponse);
                while (st.hasMoreTokens()) {
                    String str = st.nextToken();
                    if (str.contains("duration")) {
                        duration = parseTimeValueFromString(st.nextToken());
                    }
                    else if (str.contains("position")) {
                        position = parseTimeValueFromString(st.nextToken());
                    }
                }

                if (listener != null) {
                    listener.onGetPlaybackPositionSuccess(duration, position);
                }
            }

            @Override
            public void onError(ServiceCommandError error) {
                if (listener != null)
                    listener.onGetPlaybackPositionFailed(error);
            }
        };

        String uri = getRequestURL("scrub");

        ServiceCommand<ResponseListener<Object>> request = new ServiceCommand<ResponseListener<Object>>(this, uri, null, responseListener);
        request.setHttpMethod(ServiceCommand.TYPE_GET);
        request.send();
    }

    private long parseTimeValueFromString(String value) {
        long duration = 0L;
        try {
            float f = Float.valueOf(value);
            duration = (long) f * 1000;
        } catch (RuntimeException e) {
            e.printStackTrace();
        }
        return duration;
    }

    private void getPlaybackInfo(ResponseListener<Object> listener) {
        String uri = getRequestURL("playback-info");

        ServiceCommand<ResponseListener<Object>> request = new ServiceCommand<ResponseListener<Object>>(this, uri, null, listener);
        request.setHttpMethod(ServiceCommand.TYPE_GET);
        request.send();
    }

    @Override
    public ServiceSubscription<PlayStateListener> subscribePlayState(
            PlayStateListener listener) {
        Util.postError(listener, ServiceCommandError.notSupported());
        return null;
    }

    @Override
    public MediaPlayer getMediaPlayer() {
        return this;
    }

    @Override
    public CapabilityPriorityLevel getMediaPlayerCapabilityLevel() {
        return CapabilityPriorityLevel.HIGH;
    }

    @Override
    public void getMediaInfo(MediaInfoListener listener) {
        Util.postError(listener, ServiceCommandError.notSupported());
    }

    @Override
    public ServiceSubscription<MediaInfoListener> subscribeMediaInfo(
            MediaInfoListener listener) {
        listener.onError(ServiceCommandError.notSupported());
        return null;
    }

    // This function does not work properly now because photo protocol is changed.
    // 501 Not Implemented error returns with the previous photo protocol.
    @Override
    public void displayImage(final String url, String mimeType, String title,
            String description, String iconSrc, final LaunchListener listener) {
        Util.runInBackground(new Runnable() {

            @Override
            public void run() {
                ResponseListener<Object> responseListener = new ResponseListener<Object>() {

                    @Override
                    public void onSuccess(Object response) {
                        LaunchSession launchSession = new LaunchSession();
                        launchSession.setService(AirPlayService.this);
                        launchSession.setSessionType(LaunchSessionType.Media);

                        Util.postSuccess(listener, new MediaLaunchObject(launchSession, AirPlayService.this));
                    }

                    @Override
                    public void onError(ServiceCommandError error) {
                        Util.postError(listener, error);
                    }
                };

                String uri = getRequestURL("photo");
                byte[] payload = null;

                try {
                    URL imagePath = new URL(url);
                    HttpURLConnection connection = (HttpURLConnection) imagePath.openConnection();
                    connection.setInstanceFollowRedirects(true);
                    connection.setDoInput(true);
                    connection.connect();

                    int responseCode = connection.getResponseCode();
                    boolean redirect = (responseCode == HttpURLConnection.HTTP_MOVED_TEMP
                            || responseCode == HttpURLConnection.HTTP_MOVED_PERM
                            || responseCode == HttpURLConnection.HTTP_SEE_OTHER);

                    if(redirect) {
                        String newPath = connection.getHeaderField("Location");
                        URL newImagePath = new URL(newPath);
                        connection = (HttpURLConnection) newImagePath.openConnection();
                        connection.setInstanceFollowRedirects(true);
                        connection.setDoInput(true);
                        connection.connect();
                    }

                    InputStream input = connection.getInputStream();
                    Bitmap myBitmap = BitmapFactory.decodeStream(input);

                    ByteArrayOutputStream stream = new ByteArrayOutputStream();
                    myBitmap.compress(Bitmap.CompressFormat.JPEG, 100, stream);
                    payload = stream.toByteArray();
                } catch (MalformedURLException e) {
                    e.printStackTrace();
                } catch (IOException e) {
                    e.printStackTrace();
                } catch (Exception e) {
                    e.printStackTrace();
                }

                ServiceCommand<ResponseListener<Object>> request = new ServiceCommand<ResponseListener<Object>>(AirPlayService.this, uri, payload, responseListener);
                request.setHttpMethod(ServiceCommand.TYPE_PUT);
                request.send();
            }
        });
    }

    @Override
    public void displayImage(MediaInfo mediaInfo, LaunchListener listener) {
        String mediaUrl = null;
        String mimeType = null;
        String title = null;
        String desc = null;
        String iconSrc = null;

        if (mediaInfo != null) {
            mediaUrl = mediaInfo.getUrl();
            mimeType = mediaInfo.getMimeType();
            title = mediaInfo.getTitle();
            desc = mediaInfo.getDescription();

            if (mediaInfo.getImages() != null && mediaInfo.getImages().size() > 0) {
                ImageInfo imageInfo = mediaInfo.getImages().get(0);
                iconSrc = imageInfo.getUrl();
            }
        }

        displayImage(mediaUrl, mimeType, title, desc, iconSrc, listener);
    }

    public void playVideo(final String url, String mimeType, String title,
            String description, String iconSrc, boolean shouldLoop,
            final LaunchListener listener) {
        final HapCredentials creds = hapCredentials();
        if (creds == null) {
            Util.postError(listener, new ServiceCommandError("Pair with the Apple TV first"));
            return;
        }
        final Ap2Session previous = ap2;
        final Ap2Session session = new Ap2Session(getServiceDescription().getIpAddress(), AIRPLAY_PORT, creds, new Ap2Session.Listener() {
            @Override
            public void onState(String state) {
                postState(state);
            }

            @Override
            public void onClosed(Exception error) {
                Log.d(Util.T, "AirPlay session ended" + (error != null ? ": " + error.getMessage() : ""));
            }
        });
        ap2 = session;
        background(new Runnable() {
            @Override
            public void run() {
                // One video per session: the last one ends when the next starts.
                if (previous != null) previous.close();
                try {
                    session.play(url, 0);
                    LaunchSession launchSession = new LaunchSession();
                    launchSession.setService(AirPlayService.this);
                    launchSession.setSessionType(LaunchSessionType.Media);
                    Util.postSuccess(listener, new MediaLaunchObject(launchSession, AirPlayService.this));
                } catch (Exception e) {
                    if (ap2 == session) ap2 = null;
                    Log.w(Util.T, "AirPlay play failed", e);
                    Util.postError(listener, new ServiceCommandError(String.valueOf(e.getMessage())));
                }
            }
        });
    }

    @Override
    public void playMedia(String url, String mimeType, String title,
            String description, String iconSrc, boolean shouldLoop,
            LaunchListener listener) {
        if (mimeType.contains("image")) {
            displayImage(url, mimeType, title, description, iconSrc, listener);
        }
        else {
            playVideo(url, mimeType, title, description, iconSrc, shouldLoop, listener);
        }
    }

    @Override
    public void playMedia(MediaInfo mediaInfo, boolean shouldLoop, LaunchListener listener) {
        String mediaUrl = null;
        String mimeType = null;
        String title = null;
        String desc = null;
        String iconSrc = null;

        if (mediaInfo != null) {
            mediaUrl = mediaInfo.getUrl();
            mimeType = mediaInfo.getMimeType();
            title = mediaInfo.getTitle();
            desc = mediaInfo.getDescription();

            if (mediaInfo.getImages() != null && mediaInfo.getImages().size() > 0) {
                ImageInfo imageInfo = mediaInfo.getImages().get(0);
                iconSrc = imageInfo.getUrl();
            }
        }

        playMedia(mediaUrl, mimeType, title, desc, iconSrc, shouldLoop, listener);
    }

    @Override
    public void closeMedia(LaunchSession launchSession,
            ResponseListener<Object> listener) {
        stop(listener);
    }

    @Override
    public void sendCommand(final ServiceCommand<?> serviceCommand) {
        if (socketClient != null)
            socketClient.sendCommand(serviceCommand);
    }

    @Override
    public void sendPairingKey(final String pairingKey) {
        final HapPairing pairing = hapPairing;
        if (pairing == null) {
            connectionFailed("Pick the TV again to get a new code");
            return;
        }
        background(new Runnable() {
            @Override
            public void run() {
                try {
                    HapCredentials creds = pairing.finish(pairingKey.trim());
                    hapPairing = null;
                    getAirPlayServiceConfig().setHapCredentials(creds.toString());
                    hapReady = true;
                    reportConnected(true);
                } catch (Exception e) {
                    hapPairing = null;
                    Log.w(Util.T, "AirPlay pairing failed", e);
                    connectionFailed(String.valueOf(e.getMessage()));
                }
            }
        });
    }

    @Override
    protected void updateCapabilities() {
        List<String> capabilities = new ArrayList<String>();
        capabilities.add(Display_Image);
        capabilities.add(Play_Video);
        capabilities.add(Play_Audio);
        capabilities.add(Close);

        capabilities.add(Play);
        capabilities.add(Pause);
        capabilities.add(Stop);
        capabilities.add(Position);
        capabilities.add(Duration);
        capabilities.add(PlayState);
        capabilities.add(Seek);
        capabilities.add(Rewind);
        capabilities.add(FastForward);

        setCapabilities(capabilities);
    }

    private String getRequestURL(String command) {
        return getRequestURL(command, null);
    }

    private String getRequestURL(String command, Map<String, String> params) {
        StringBuilder sb = new StringBuilder();
        sb.append("/").append(command);

        if (params != null) {
            for (Map.Entry<String, String> entry : params.entrySet()) {
                String param = String.format("?%s=%s", entry.getKey(), entry.getValue());
                sb.append(param); 
            }
        }

        return sb.toString();
    }

    @Override
    public boolean isConnectable() {
        return true;
    }

    @Override
    public boolean isConnected() {
        return hapReady;
    }

    private AirPlayServiceSocketClient.AirPlayServiceSocketClientListener mSocketListener
            = new AirPlayServiceSocketClient.AirPlayServiceSocketClientListener() {

        @Override
        public void onRegistrationFailed(final ServiceCommandError error) {
            disconnect();

            Util.runOnUI(new Runnable() {

                @Override
                public void run() {
                if (listener != null)
                    listener.onConnectionFailure(AirPlayService.this, error);
                }
            });
        }

        @Override
        public Boolean onReceiveMessage(JSONObject message) { return true; }

        @Override
        public void onFailWithError(final ServiceCommandError error) {
            socketClient.setListener(null);
            socketClient.disconnect();
            socketClient = null;

            Util.runOnUI(new Runnable() {

                @Override
                public void run() {
                    if (listener != null)
                        listener.onConnectionFailure(AirPlayService.this, error);
                }
            });
        }

        @Override
        public void onConnect() {
            reportConnected(true);
        }

        @Override
        public void onCloseWithError(final ServiceCommandError error) {
            socketClient.setListener(null);
            socketClient.disconnect();
            socketClient = null;

            Util.runOnUI(new Runnable() {

                @Override
                public void run() {
                    if (listener != null)
                        listener.onDisconnect(AirPlayService.this, error);
                }
            });
        }

        @Override
        public void onBeforeRegister(final PairingType pairingType) {
            if (DiscoveryManager.getInstance().getPairingLevel().compareTo(DiscoveryManager.PairingLevel.ON) >= 0) {
                Util.runOnUI(new Runnable() {

                    @Override
                    public void run() {
                        if (listener != null)
                            listener.onPairingRequired(AirPlayService.this, pairingType, null);
                    }
                });
            }
        }
    };

    public AirPlayServiceConfig getAirPlayServiceConfig() {
        return (AirPlayServiceConfig) serviceConfig;
    }

    @Override
    public void connect() {
        mSessionId = UUID.randomUUID().toString();
        background(new Runnable() {
            @Override
            public void run() {
                HapCredentials creds = hapCredentials();
                if (creds != null) {
                    // Paired before: check the TV still knows this phone (it forgets it when the
                    // pairing is removed in its settings), else pair again.
                    try {
                        if (Ap2Session.check(getServiceDescription().getIpAddress(), AIRPLAY_PORT, creds)) {
                            hapReady = true;
                            reportConnected(true);
                            return;
                        }
                    } catch (Exception e) {
                        Log.w(Util.T, "AirPlay: couldn't reach the TV", e);
                        connectionFailed(String.valueOf(e.getMessage()));
                        return;
                    }
                }
                startHapPairing();
            }
        });
    }

    @Override
    public void disconnect() {
        stopTimer();
        connected=false;
        hapReady = false;
        final Ap2Session session = ap2;
        ap2 = null;
        final HapPairing pairing = hapPairing;
        hapPairing = null;
        if (session != null || pairing != null) background(new Runnable() {
            @Override
            public void run() {
                if (session != null) session.close();
                if (pairing != null) pairing.cancel();
            }
        });

        if (mServiceReachability != null)
            mServiceReachability.stop();

        Util.runOnUI(new Runnable() {
            @Override
            public void run() {
                if (listener != null)
                    listener.onDisconnect(AirPlayService.this, null);
            }
        });

        if (socketClient != null) {
            socketClient.setListener(null);
            socketClient.disconnect();
            socketClient = null;
        }
    }

    @Override
    public void onLoseReachability(DeviceServiceReachability reachability) {
        if (connected) {
            disconnect();
        } else {
            mServiceReachability.stop();
        }
    }

    /**
     * We send periodically a command to keep connection alive and for avoiding 
     * stopping media session
     * 
     * Fix for https://github.com/ConnectSDK/Connect-SDK-Cordova-Plugin/issues/5
     */
    private void startTimer() {
        stopTimer();
        timer = new Timer();
        timer.scheduleAtFixedRate(new TimerTask() {

            @Override
            public void run() {
                // StreamHub: /playback-info (what Apple's senders and pyatv poll) keeps the
                // connection, and so the video, alive; newer Apple TVs answer /scrub with 500.
                getPlaybackInfo(new ResponseListener<Object>() {
                    @Override
                    public void onSuccess(Object response) {
                    }

                    @Override
                    public void onError(ServiceCommandError error) {
                    }
                });
            }
        }, KEEP_ALIVE_PERIOD, KEEP_ALIVE_PERIOD);
    }

    private void stopTimer() {
        if (timer != null) {
            timer.cancel();
        }
        timer = null;
    }


}
