/*
 * WinDroid app-window IPC, informed by OpalDesk's MIT-licensed compositor bridge.
 * Reference: https://github.com/lengsukq/OpalDesk
 * Copyright (c) 2026 ExtBridge Contributors
 * Copyright (c) 2026 OpalDesk Contributors (lengsukq)
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */
package com.winoid.desktop.appwindows;

import android.content.pm.ActivityInfo;
import android.os.Bundle;

/** Wire format: interface token, writeBundle(request); readException(), readBundle(result). */
public final class WindowProtocol {
    public static final String DESCRIPTOR = "com.winoid.appwindows.v1";
    public static final int VERSION = 1;
    public static final int CALL = 1;
    public static final String PROVIDER_SET_BINDER = "setBinder";
    public static final String EXTRA_NONCE = "nonce";
    public static final String EXTRA_BINDER = "binder";
    public static final String EXTRA_OWNER = "owner";

    /** Only a manifest's explicit landscape policy selects a landscape launch profile. */
    public static boolean declaresLandscape(int screenOrientation) {
        switch (screenOrientation) {
            case ActivityInfo.SCREEN_ORIENTATION_LANDSCAPE:
            case ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE:
            case ActivityInfo.SCREEN_ORIENTATION_REVERSE_LANDSCAPE:
            case ActivityInfo.SCREEN_ORIENTATION_USER_LANDSCAPE:
                return true;
            default:
                // FULL_SENSOR, SENSOR, USER and UNSPECIFIED may choose orientation dynamically;
                // without a stable manifest declaration keep the standard portrait profile.
                return false;
        }
    }

    /** Preserve the requested resolution and area while matching a declared initial orientation. */
    public static int[] initialDisplaySize(int screenOrientation, int width, int height) {
        if (!declaresLandscape(screenOrientation)) return new int[]{width, height};
        int longSide = Math.max(width, height);
        int shortSide = Math.min(width, height);
        return new int[]{longSide, shortSide};
    }

    private WindowProtocol() {}

    public static Bundle success(String id, int displayId, int taskId, int width, int height) {
        Bundle result = new Bundle();
        result.putInt("version", VERSION);
        result.putBoolean("ok", true);
        result.putString("id", id == null ? "" : id);
        result.putInt("displayId", displayId);
        result.putInt("taskId", taskId);
        result.putInt("width", width);
        result.putInt("height", height);
        return result;
    }

    public static Bundle failure(String id, String error, String message) {
        Bundle result = success(id, -1, -1, 0, 0);
        result.putBoolean("ok", false);
        result.putString("error", error);
        result.putString("message", message == null ? "" : message);
        result.putString("detail", message == null ? "" : message);
        return result;
    }

    /** Opaque string IDs also accept integer IDs from native callers. */
    @SuppressWarnings("deprecation")
    public static String windowId(Bundle request) {
        Object value = request.get("id");
        if (!(value instanceof String) && !(value instanceof Number)) return "";
        String id = String.valueOf(value);
        return id.matches("[A-Za-z0-9_.:-]{1,128}") ? id : "";
    }
}
