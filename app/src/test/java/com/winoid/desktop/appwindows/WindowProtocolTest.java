package com.winoid.desktop.appwindows;

import android.content.pm.ActivityInfo;

import org.junit.Test;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

public final class WindowProtocolTest {
    private static final int REQUESTED_WIDTH = 720;
    private static final int REQUESTED_HEIGHT = 1280;

    @Test
    public void explicitLandscapeOrientationsUseLongSideFirst() {
        int[] orientations = {
                ActivityInfo.SCREEN_ORIENTATION_LANDSCAPE,
                ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE,
                ActivityInfo.SCREEN_ORIENTATION_REVERSE_LANDSCAPE,
                ActivityInfo.SCREEN_ORIENTATION_USER_LANDSCAPE
        };

        for (int orientation : orientations) {
            assertTrue("expected declared landscape orientation " + orientation,
                    WindowProtocol.declaresLandscape(orientation));
            assertArrayEquals(new int[]{1280, 720}, WindowProtocol.initialDisplaySize(
                    orientation, REQUESTED_WIDTH, REQUESTED_HEIGHT));
            // Already-landscape requested dimensions retain their existing geometry.
            assertArrayEquals(new int[]{1280, 720}, WindowProtocol.initialDisplaySize(
                    orientation, 1280, 720));
        }
    }

    @Test
    public void portraitAndDynamicOrientationsKeepRequestedDimensions() {
        int[] orientations = {
                ActivityInfo.SCREEN_ORIENTATION_PORTRAIT,
                ActivityInfo.SCREEN_ORIENTATION_SENSOR_PORTRAIT,
                ActivityInfo.SCREEN_ORIENTATION_REVERSE_PORTRAIT,
                ActivityInfo.SCREEN_ORIENTATION_USER_PORTRAIT,
                ActivityInfo.SCREEN_ORIENTATION_FULL_SENSOR,
                ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED,
                Integer.MIN_VALUE
        };

        for (int orientation : orientations) {
            assertFalse("must not force landscape for orientation " + orientation,
                    WindowProtocol.declaresLandscape(orientation));
            assertArrayEquals(new int[]{REQUESTED_WIDTH, REQUESTED_HEIGHT},
                    WindowProtocol.initialDisplaySize(orientation,
                            REQUESTED_WIDTH, REQUESTED_HEIGHT));
        }
    }
}
