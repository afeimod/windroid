package com.winoid.desktop.appwindows;

import org.junit.Test;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

public final class AppWindowInputPolicyTest {
    @Test public void identityIsRefreshedAtContactBoundaries() {
        assertTrue(AppWindowInputPolicy.requiresTargetRefresh(0, 18)); // ACTION_DOWN
        assertTrue(AppWindowInputPolicy.requiresTargetRefresh(5, 18)); // ACTION_POINTER_DOWN
        assertTrue(AppWindowInputPolicy.requiresTargetRefresh(2, -1)); // no verified task
    }

    @Test public void activeGestureMoveAndReleaseDoNotEnumerateTasks() {
        assertFalse(AppWindowInputPolicy.requiresTargetRefresh(2, 18)); // ACTION_MOVE
        assertFalse(AppWindowInputPolicy.requiresTargetRefresh(6, 18)); // ACTION_POINTER_UP
        assertFalse(AppWindowInputPolicy.requiresTargetRefresh(1, 18)); // ACTION_UP
        assertFalse(AppWindowInputPolicy.requiresTargetRefresh(3, 18)); // ACTION_CANCEL
    }

    @Test public void cachedTaskVerificationCoversNormalTouchIntervals() {
        assertTrue(AppWindowInputPolicy.targetVerificationFresh(1000, 10_000));
        assertFalse(AppWindowInputPolicy.targetVerificationFresh(1000, 11_001));
        assertFalse(AppWindowInputPolicy.targetVerificationFresh(0, 100));
        assertFalse(AppWindowInputPolicy.targetVerificationFresh(1000, 999));
    }

    @Test public void touchBoundariesWaitForDispatchResultButMovesStayAsync() {
        assertEquals(AppWindowInputPolicy.INJECT_WAIT_FOR_RESULT, AppWindowInputPolicy.injectionMode(0)); // DOWN
        assertEquals(AppWindowInputPolicy.INJECT_WAIT_FOR_RESULT, AppWindowInputPolicy.injectionMode(1)); // UP
        assertEquals(AppWindowInputPolicy.INJECT_WAIT_FOR_RESULT, AppWindowInputPolicy.injectionMode(5)); // POINTER_DOWN
        assertEquals(AppWindowInputPolicy.INJECT_WAIT_FOR_RESULT, AppWindowInputPolicy.injectionMode(6)); // POINTER_UP
        assertEquals(AppWindowInputPolicy.INJECT_WAIT_FOR_RESULT, AppWindowInputPolicy.injectionMode(3)); // CANCEL
        assertEquals(AppWindowInputPolicy.INJECT_ASYNC, AppWindowInputPolicy.injectionMode(2)); // MOVE
    }

    @Test public void unverifiedTaskAlwaysRequiresRefresh() {
        for (int action = 0; action <= 7; action++) {
            assertTrue(AppWindowInputPolicy.requiresTargetRefresh(action, 0));
        }
    }
}
