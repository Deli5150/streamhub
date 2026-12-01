/*
 * DefaultPlatform
 * Connect SDK
 *
 * Copyright (c) 2014 LG Electronics.
 * Licensed under the Apache License, Version 2.0 (see CONNECT-SDK-LICENSE).
 *
 * StreamHub: Chromecast is left to react-native-google-cast, and Fire TV's Amazon Fling library is
 * not included, so neither is registered here.
 */

package com.connectsdk;

import java.util.HashMap;

public class DefaultPlatform {

    public DefaultPlatform() {
    }

    public static HashMap<String, String> getDeviceServiceMap() {
        HashMap<String, String> devicesList = new HashMap<String, String>();
        devicesList.put("com.connectsdk.service.WebOSTVService", "com.connectsdk.discovery.provider.SSDPDiscoveryProvider");
        devicesList.put("com.connectsdk.service.NetcastTVService", "com.connectsdk.discovery.provider.SSDPDiscoveryProvider");
        devicesList.put("com.connectsdk.service.DLNAService", "com.connectsdk.discovery.provider.SSDPDiscoveryProvider");
        devicesList.put("com.connectsdk.service.DIALService", "com.connectsdk.discovery.provider.SSDPDiscoveryProvider");
        devicesList.put("com.connectsdk.service.RokuService", "com.connectsdk.discovery.provider.SSDPDiscoveryProvider");
        devicesList.put("com.connectsdk.service.AirPlayService", "com.connectsdk.discovery.provider.ZeroconfDiscoveryProvider");
        return devicesList;
    }

}
