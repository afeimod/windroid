/*
 * Isolated Android app-window daemon, informed by OpalDesk's MIT-licensed
 * VirtualDisplay + fullscreen-task + Binder Surface architecture.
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

import android.content.ComponentName;
import android.hardware.display.VirtualDisplay;
import android.os.Binder;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.Parcel;
import android.os.RemoteException;
import android.os.SystemClock;
import android.view.KeyEvent;
import android.view.MotionEvent;
import android.view.Surface;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Entry: CLASSPATH=<installed APK> app_process / com.winoid.desktop.appwindows.WindowDaemon
 *        <providerAuthority> <oneTimeNonce> <expectedAppUid>
 *
 * ADB is bootstrap only. Once the provider has delivered this Binder, display buffers and all
 * control traffic stay on local Surface/Binder paths; losing Wi-Fi does not lose live windows.
 */
public final class WindowDaemon extends Binder {
    private static final int MAX_WINDOWS = 6;
    private static final long CALL_TIMEOUT_MS = 12_000;
    private final ShellPlatform platform;
    private final int expectedAppUid;
    private final Handler mainHandler;
    private final AtomicBoolean stopping = new AtomicBoolean();
    private final Map<String, Window> windows = new LinkedHashMap<>();
    private final TaskLocalStatusInset taskInsets = new TaskLocalStatusInset();
    private final ExecutorService commands = Executors.newSingleThreadExecutor(r -> {
        Thread thread = new Thread(r, "WinDroidAppWindow");
        thread.setDaemon(true);
        return thread;
    });
    private IBinder owner;

    private WindowDaemon(ShellPlatform platform, int expectedAppUid) {
        this.platform = platform;
        this.expectedAppUid = expectedAppUid;
        this.mainHandler = new Handler(Looper.getMainLooper());
        attachInterface(null, WindowProtocol.DESCRIPTOR);
    }

    public static void main(String[] args) {
        ScheduledExecutorService startupTimer = Executors.newSingleThreadScheduledExecutor(r -> {
            Thread thread = new Thread(r, "AppWindowStartupTimeout");
            thread.setDaemon(true);
            return thread;
        });
        ScheduledFuture<?> startupDeadline = startupTimer.schedule(() -> {
            System.err.println("WINDROID_APPWINDOW_FATAL bootstrap_timeout");
            System.exit(2);
        }, 20, TimeUnit.SECONDS);
        try {
            if (android.os.Process.myUid() != 2000 || android.system.Os.getuid() != 2000
                    || android.system.Os.geteuid() != 2000) {
                throw new SecurityException("Shell uid 2000 required; root is not accepted");
            }
            if (Build.VERSION.SDK_INT < 30) throw new IllegalStateException("Android 11 or newer required");
            if (args == null || args.length != 3 || !args[0].matches("[A-Za-z0-9_.]{3,200}")
                    || !args[1].matches("[A-Za-z0-9_-]{16,256}")) {
                throw new IllegalArgumentException("Expected authority, nonce and app UID");
            }
            int appUid = Integer.parseInt(args[2]);
            if (appUid % 100000 < 10000) throw new SecurityException("Invalid app UID");
            Looper.prepareMainLooper();
            ShellPlatform platform = new ShellPlatform(appUid);
            WindowDaemon daemon = new WindowDaemon(platform, appUid);
            Bundle response = platform.publishBinder(args[0], args[1], daemon);
            IBinder owner = ShellPlatform.ownerFrom(response);
            if (owner == null || !owner.pingBinder()) throw new SecurityException("Desktop rejected daemon handshake");
            daemon.owner = owner;
            owner.linkToDeath(daemon::scheduleShutdown, 0);
            if (!owner.pingBinder()) daemon.scheduleShutdown();
            startupDeadline.cancel(false);
            startupTimer.shutdownNow();
            System.out.println("WINDROID_APPWINDOW_READY version=" + WindowProtocol.VERSION + " uid=2000");
            Looper.loop();
        } catch (Throwable failure) {
            System.err.println("WINDROID_APPWINDOW_FATAL " + ShellPlatform.describe(failure));
            System.exit(1);
        }
    }

    @Override
    protected boolean onTransact(int code, Parcel data, Parcel reply, int flags) throws RemoteException {
        if (code == IBinder.INTERFACE_TRANSACTION) {
            if (reply != null) reply.writeString(WindowProtocol.DESCRIPTOR);
            return true;
        }
        if (code != WindowProtocol.CALL) return super.onTransact(code, data, reply, flags);
        if (Binder.getCallingUid() != expectedAppUid) throw new SecurityException("Untrusted app-window caller");
        data.enforceInterface(WindowProtocol.DESCRIPTOR);
        Bundle request = data.readBundle(WindowDaemon.class.getClassLoader());
        if (request == null) request = new Bundle();
        final Bundle command = request;
        String id = WindowProtocol.windowId(command);
        Bundle result;
        if (stopping.get()) result = WindowProtocol.failure(id, "daemon_stopping", "Window service is stopping");
        else {
            Future<Bundle> operation = commands.submit(() -> {
                // Work runs under the daemon's shell identity, not the incoming app Binder identity.
                long identity = Binder.clearCallingIdentity();
                try {
                    if (stopping.get()) return WindowProtocol.failure(id, "daemon_stopping", "Window service is stopping");
                    return perform(command, id);
                } catch (Throwable failure) {
                    return WindowProtocol.failure(id, errorFor(command.getString("action", "")), ShellPlatform.describe(failure));
                } finally {
                    recycleEvent(command);
                    Binder.restoreCallingIdentity(identity);
                }
            });
            try {
                result = operation.get(CALL_TIMEOUT_MS, TimeUnit.MILLISECONDS);
            } catch (TimeoutException timeout) {
                operation.cancel(true);
                result = WindowProtocol.failure(id, "operation_timeout", "Android window operation timed out");
                scheduleShutdown();
            } catch (InterruptedException interrupted) {
                Thread.currentThread().interrupt();
                operation.cancel(true);
                result = WindowProtocol.failure(id, "operation_interrupted", "Window operation interrupted");
                scheduleShutdown();
            } catch (ExecutionException failure) {
                result = WindowProtocol.failure(id, "operation_failed", ShellPlatform.describe(failure.getCause()));
            }
        }
        if (reply != null) {
            reply.writeNoException();
            reply.writeBundle(result);
        }
        return true;
    }

    private Bundle perform(Bundle request, String id) throws Exception {
        String action = request.getString("action", "");
        if ("ping".equals(action)) {
            if (!id.isEmpty()) {
                Window window = windows.get(id);
                if (window == null) return WindowProtocol.failure(id, "window_missing", "Window is closed");
                updateTask(window);
                return info(window);
            }
            Bundle result = WindowProtocol.success("", -1, -1, 0, 0);
            result.putInt("uid", android.os.Process.myUid());
            result.putInt("windowCount", windows.size());
            return result;
        }
        if ("shutdown".equals(action)) {
            scheduleShutdown();
            return WindowProtocol.success(id, -1, -1, 0, 0);
        }
        if (id.isEmpty()) return WindowProtocol.failure(id, "invalid_window_id", "A valid window ID is required");
        switch (action) {
            case "open": return open(request, id);
            case "close": {
                Window window = windows.remove(id);
                if (window == null) return WindowProtocol.success(id, -1, -1, 0, 0);
                cancelMotion(window);
                destroy(window);
                return WindowProtocol.success(id, -1, -1, 0, 0);
            }
            case "surface": {
                Window window = requireWindow(id);
                Surface surface = request.getParcelable("surface");
                if (surface != null && !surface.isValid()) {
                    surface.release();
                    return WindowProtocol.failure(id, "surface_invalid", "Window Surface is invalid");
                }
                if (surface == null) { cancelMotion(window); cancelKeys(window); }
                replaceSurface(window, surface);
                return info(window);
            }
            case "resize": {
                Window window = requireWindow(id);
                int width = dimension(request, "width", window.width);
                int height = dimension(request, "height", window.height);
                int dpi = density(request, window.dpi);
                if (width != window.width || height != window.height || dpi != window.dpi) {
                    cancelMotion(window);
                    cancelKeys(window);
                    try {
                        platform.resize(window.display, width, height, dpi);
                    } catch (Exception resizeFailure) {
                        // resize() may have changed Android's display before confirmation failed.
                        // Keep the old protocol geometry only after a confirmed rollback.
                        try {
                            platform.resize(window.display, window.width, window.height, window.dpi);
                            if (window.surface == null || !window.surface.isValid()) {
                                throw new IllegalStateException("Window Surface lost during resize rollback");
                            }
                            window.display.setSurface(window.surface);
                        } catch (Exception rollbackFailure) {
                            resizeFailure.addSuppressed(rollbackFailure);
                            windows.remove(id);
                            destroy(window);
                        }
                        throw resizeFailure;
                    }
                    window.width = width;
                    window.height = height;
                    window.dpi = dpi;
                    updateTask(window);
                }
                return info(window);
            }
            case "motion": return motion(request, requireWindow(id));
            case "key": {
                Window window = requireWindow(id);
                KeyEvent event = request.getParcelable("event");
                if (event == null) return WindowProtocol.failure(id, "event_missing", "Key event missing");
                if (event.getAction() != KeyEvent.ACTION_DOWN && event.getAction() != KeyEvent.ACTION_UP) {
                    return WindowProtocol.failure(id, "event_invalid", "Unsupported key action");
                }
                if (!verifiedTarget(window)) return WindowProtocol.failure(id, "task_unverified", "App is no longer on its display");
                platform.focusDisplay(window.displayId);
                if (!platform.inject(event, window.displayId)) return WindowProtocol.failure(id, "input_denied", "Android denied input injection");
                String keyId = event.getKeyCode() + ":" + event.getDeviceId() + ":" + event.getScanCode();
                if (event.getAction() == KeyEvent.ACTION_DOWN) window.heldKeys.put(keyId, new KeyEvent(event));
                else window.heldKeys.remove(keyId);
                return info(window);
            }
            default: return WindowProtocol.failure(id, "action_unknown", "Unsupported window action");
        }
    }

    private Bundle open(Bundle request, String id) throws Exception {
        String pkg = request.getString("packageName", "");
        String activity = request.getString("activityName", "");
        Surface surface = request.getParcelable("surface");
        if (surface == null || !surface.isValid()) {
            if (surface != null) surface.release();
            return WindowProtocol.failure(id, "surface_invalid", "A live window Surface is required");
        }
        Window created = null;
        try {
            Window existing = windows.get(id);
            if (existing != null) {
                if (!pkg.equals(existing.packageName)) return WindowProtocol.failure(id, "window_conflict", "Window ID belongs to a different app");
                replaceSurface(existing, surface);
                surface = null;
                if (!verifiedTarget(existing)) {
                    ShellPlatform.Task task;
                    try {
                        task = platform.launch(existing.component, existing.displayId);
                    } catch (Exception failure) {
                        return WindowProtocol.failure(id, "task_not_on_display", ShellPlatform.describe(failure));
                    }
                    existing.taskId = task.id;
                    reconcileInset(existing, task);
                }
                platform.focusDisplay(existing.displayId);
                return info(existing);
            }
            if (windows.size() >= MAX_WINDOWS) return WindowProtocol.failure(id, "display_limit", "Too many live app windows");
            for (Window other : windows.values()) {
                if (pkg.equals(other.packageName)) return WindowProtocol.failure(id, "app_already_open", "Focus the app's existing window");
            }
            int width = dimension(request, "width", 720);
            int height = dimension(request, "height", 1280);
            int dpi = density(request, 240);
            ShellPlatform.ResolvedActivity resolved;
            try {
                resolved = platform.resolveActivity(pkg, activity);
            } catch (Exception failure) {
                return WindowProtocol.failure(id, "app_not_found", ShellPlatform.describe(failure));
            }
            ComponentName component = resolved.component;
            int[] initialSize = WindowProtocol.initialDisplaySize(
                    resolved.screenOrientation, width, height);
            width = initialSize[0];
            height = initialSize[1];
            VirtualDisplay display;
            try {
                display = platform.createDisplay("WinDroidApp-" + id, width, height, dpi, surface);
            } catch (Exception failure) {
                return WindowProtocol.failure(id, "display_create_failed", ShellPlatform.describe(failure));
            }
            created = new Window(id, component, display, surface, width, height, dpi);
            surface = null;
            ShellPlatform.Task task;
            try {
                task = platform.launch(component, created.displayId);
            } catch (Exception failure) {
                return WindowProtocol.failure(id, "task_not_on_display", ShellPlatform.describe(failure));
            }
            created.taskId = task.id;
            reconcileInset(created, task);
            windows.put(id, created);
            platform.focusDisplay(created.displayId);
            System.out.println("WINDROID_APPWINDOW_OPEN id=" + id + " pkg=" + pkg
                    + " display=" + created.displayId + " task=" + task.id);
            Window success = created;
            created = null;
            return info(success);
        } finally {
            if (created != null) destroy(created);
            if (surface != null) surface.release();
        }
    }

    private Bundle motion(Bundle request, Window window) throws Exception {
        MotionEvent event = request.getParcelable("event");
        if (event == null) return WindowProtocol.failure(window.id, "event_missing", "Motion event missing");
        int masked = event.getActionMasked();
        if (event.getPointerCount() < 1 || event.getPointerCount() > 10) {
            return WindowProtocol.failure(window.id, "event_invalid", "Invalid pointer count");
        }
        // ActivityTaskManager enumeration is a blocking Binder round-trip. Refresh the strict
        // package/user/display identity when a contact starts or joins a gesture, not on every
        // MOVE sample; MOVE remains on this already-owned positive VirtualDisplay ID.
        if (AppWindowInputPolicy.requiresTargetRefresh(masked, window.taskId)
                && !verifiedTarget(window)) {
            return WindowProtocol.failure(window.id, "task_unverified", "App is no longer on its display");
        }
        if (window.surface == null || !window.surface.isValid() || window.displayId <= 0 || window.taskId <= 0) {
            return WindowProtocol.failure(window.id, "task_unverified", "App is no longer on its display");
        }
        for (int i = 0; i < event.getPointerCount(); i++) {
            float x = event.getX(i), y = event.getY(i);
            if (!Float.isFinite(x) || !Float.isFinite(y) || x < 0 || y < 0
                    || x >= window.width || y >= window.height) {
                return WindowProtocol.failure(window.id, "event_outside", "Pointer is outside app content");
            }
        }
        if (masked == MotionEvent.ACTION_DOWN) {
            cancelMotion(window);
        }
        if (!platform.inject(event, window.displayId)) return WindowProtocol.failure(window.id, "input_denied", "Android denied input injection");
        if (masked == MotionEvent.ACTION_DOWN || masked == MotionEvent.ACTION_MOVE
                || masked == MotionEvent.ACTION_POINTER_DOWN || masked == MotionEvent.ACTION_POINTER_UP) {
            if (window.lastMotion != null) window.lastMotion.recycle();
            window.lastMotion = MotionEvent.obtain(event);
        } else if (masked == MotionEvent.ACTION_UP || masked == MotionEvent.ACTION_CANCEL) {
            if (window.lastMotion != null) window.lastMotion.recycle();
            window.lastMotion = null;
        }
        return info(window);
    }

    private boolean verifiedTarget(Window window) throws Exception {
        if (window.surface == null || !window.surface.isValid()) return false;
        long now = SystemClock.uptimeMillis();
        if (window.lastVerifiedMs > 0 && AppWindowInputPolicy.targetVerificationFresh(
                window.lastVerifiedMs, now)) return true;
        return updateTask(window);
    }

    private boolean updateTask(Window window) throws Exception {
        for (ShellPlatform.Task task : platform.tasks()) {
            if (task.displayId == window.displayId && task.userId == expectedAppUid / 100000
                    && task.packageName.equals(window.packageName) && task.numActivities > 0) {
                window.taskId = task.id;
                window.lastVerifiedMs = SystemClock.uptimeMillis();
                reconcileInset(window, task);
                return true;
            }
        }
        taskInsets.detach(window.displayId);
        window.taskId = -1;
        window.lastVerifiedMs = 0;
        return false;
    }

    private void reconcileInset(Window window, ShellPlatform.Task task) {
        taskInsets.reconcile(window.displayId, window.taskId, expectedAppUid / 100000,
                window.packageName, window.width, task);
    }

    private void replaceSurface(Window window, Surface next) {
        Surface old = window.surface;
        try {
            window.display.setSurface(next);
            window.surface = next;
            next = null;
        } finally {
            if (next != null) next.release();
        }
        if (old != null) old.release();
    }

    private void cancelMotion(Window window) {
        MotionEvent previous = window.lastMotion;
        window.lastMotion = null;
        if (previous == null) return;
        try {
            previous.setAction(MotionEvent.ACTION_CANCEL);
            platform.inject(previous, window.displayId);
        } catch (Exception ignored) { }
        finally { previous.recycle(); }
    }

    private void cancelKeys(Window window) {
        for (KeyEvent held : window.heldKeys.values()) {
            try { platform.inject(KeyEvent.changeAction(held, KeyEvent.ACTION_UP), window.displayId); }
            catch (Exception ignored) { }
        }
        window.heldKeys.clear();
    }

    private void destroy(Window window) {
        cancelMotion(window); cancelKeys(window);
        try { window.display.setSurface(null); } catch (RuntimeException ignored) { }
        taskInsets.detach(window.displayId);
        platform.removeTasksOnDisplay(window.displayId);
        try {
            window.display.release();
            taskInsets.forgetDestroyedDisplay(window.displayId);
        } catch (RuntimeException ignored) { }
        if (window.surface != null) { window.surface.release(); window.surface = null; }
        window.taskId = -1;
    }

    private void scheduleShutdown() {
        if (!stopping.compareAndSet(false, true)) return;
        commands.execute(() -> {
            for (Window window : new ArrayList<>(windows.values())) destroy(window);
            windows.clear();
            mainHandler.post(() -> System.exit(0));
        });
        // A hung OEM Binder cannot leave an immortal shell process and abandoned displays.
        mainHandler.postDelayed(() -> System.exit(0), 2500);
    }

    private Window requireWindow(String id) {
        Window window = windows.get(id);
        if (window == null) throw new IllegalArgumentException("Window is closed");
        return window;
    }

    private static int dimension(Bundle request, String key, int fallback) {
        int value = request.getInt(key, fallback);
        if (value < 200 || value > 2560) throw new IllegalArgumentException("Window dimension must be 200..2560");
        return value & ~1;
    }

    private static int density(Bundle request, int fallback) {
        int value = request.getInt("dpi", fallback);
        if (value < 120 || value > 640) throw new IllegalArgumentException("Window DPI must be 120..640");
        return value;
    }

    private Bundle info(Window window) {
        Bundle result = WindowProtocol.success(window.id, window.displayId, window.taskId, window.width, window.height);
        result.putInt("dpi", window.dpi);
        result.putString("packageName", window.packageName);
        result.putBoolean("surfaceAttached", window.surface != null && window.surface.isValid());
        result.putBoolean("taskVerified", window.taskId > 0);
        return result;
    }

    private static String errorFor(String action) {
        switch (action) {
            case "open": return "app_window_open_failed";
            case "resize": return "display_resize_failed";
            case "surface": return "surface_attach_failed";
            case "motion":
            case "key": return "input_denied";
            default: return "window_operation_failed";
        }
    }

    private static void recycleEvent(Bundle command) {
        if (!"motion".equals(command.getString("action"))) return;
        MotionEvent event = command.getParcelable("event");
        if (event != null) event.recycle();
    }

    private static final class Window {
        final String id, packageName;
        final ComponentName component;
        final VirtualDisplay display;
        final int displayId;
        Surface surface;
        int taskId = -1, width, height, dpi;
        long lastVerifiedMs;
        MotionEvent lastMotion;
        final Map<String, KeyEvent> heldKeys = new LinkedHashMap<>();
        Window(String id, ComponentName component, VirtualDisplay display, Surface surface,
                int width, int height, int dpi) {
            this.id = id;
            this.packageName = component.getPackageName();
            this.component = component;
            this.display = display;
            this.displayId = display.getDisplay().getDisplayId();
            this.surface = surface;
            this.width = width; this.height = height; this.dpi = dpi;
        }
    }
}
