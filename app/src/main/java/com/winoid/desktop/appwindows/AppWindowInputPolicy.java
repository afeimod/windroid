package com.winoid.desktop.appwindows;

/**
 * Target-verification cadence for a live pointer stream. A fresh task lookup on every MOVE can
 * block a gesture behind ActivityTaskManager Binder enumeration; verify on a new contact or
 * whenever no cached positive task exists, then keep routing on the already-owned display.
 */
public final class AppWindowInputPolicy {
    public static final int INJECT_ASYNC = 0;
    public static final int INJECT_WAIT_FOR_RESULT = 1;
    public static final long TARGET_VERIFICATION_MAX_AGE_MS = 10_000;

    private AppWindowInputPolicy() { }

    public static boolean requiresTargetRefresh(int actionMasked, int cachedTaskId) {
        // ACTION_DOWN=0 and ACTION_POINTER_DOWN=5 are the two boundaries where a contact
        // establishes a newly routed gesture. Never inject when there is no cached task ID.
        return actionMasked == 0 || actionMasked == 5 || cachedTaskId <= 0;
    }

    public static boolean targetVerificationFresh(long lastVerifiedMs, long nowMs) {
        return lastVerifiedMs > 0 && nowMs >= lastVerifiedMs
                && nowMs - lastVerifiedMs <= TARGET_VERIFICATION_MAX_AGE_MS;
    }

    /** Confirm gesture boundaries before returning to the caller; keep MOVE nonblocking. */
    public static int injectionMode(int actionMasked) {
        return actionMasked == 2 ? INJECT_ASYNC : INJECT_WAIT_FOR_RESULT; // ACTION_MOVE=2
    }
}
