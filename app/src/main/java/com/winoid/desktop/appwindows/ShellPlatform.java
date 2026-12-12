/*
 * Android shell adapters based on the architecture and reflection compatibility work in
 * OpalDesk: AndroidServices, VirtualDisplayFactory, AndroidDisplayDriver,
 * AndroidActivityLauncher and TaskApiAdapter (https://github.com/lengsukq/OpalDesk).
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

import android.app.ActivityManager;
import android.app.ActivityOptions;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.hardware.display.DisplayManager;
import android.hardware.display.VirtualDisplay;
import android.net.Uri;
import android.os.Binder;
import android.os.Build;
import android.os.Bundle;
import android.os.IBinder;
import android.os.SystemClock;
import android.view.Display;
import android.view.MotionEvent;
import android.view.InputEvent;
import android.view.Surface;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.lang.reflect.Field;
import java.lang.reflect.InvocationTargetException;
import java.lang.reflect.Method;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import java.util.concurrent.TimeUnit;

/** All hidden-API adaptation stays in the shell process, never in the desktop app process. */
public final class ShellPlatform {
    private static final String SHELL_PACKAGE = "com.android.shell";
    private static final int DESTROY_CONTENT = 1 << 8;
    private static final int[] DISPLAY_FLAGS = {0x04449 | DESTROY_CONTENT,
            0x00449 | DESTROY_CONTENT, 0x00009 | DESTROY_CONTENT};
    private static final int LAUNCH_FLAGS = Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_NO_ANIMATION;

    public final Context context;
    private final DisplayManager displayManager;
    private final Object activityTaskManager;
    private final Object activityManager;
    private final Object windowManager;
    private final Object inputManager;
    private final Object publicInputManager;
    private final int userId;

    public ShellPlatform(int expectedAppUid) throws Exception {
        if (android.os.Process.myUid() != 2000 || android.system.Os.getuid() != 2000
                || android.system.Os.geteuid() != 2000) {
            throw new SecurityException("App-window daemon requires shell uid 2000");
        }
        userId = expectedAppUid / 100000;
        exemptHiddenApis();
        Class<?> atClass = Class.forName("android.app.ActivityThread");
        Object activityThread = atClass.getMethod("systemMain").invoke(null);
        Context system = (Context) atClass.getMethod("getSystemContext").invoke(activityThread);
        Context shell = system.createPackageContext(SHELL_PACKAGE, Context.CONTEXT_IGNORE_SECURITY);
        if (userId > 0) {
            Class<?> handleClass = Class.forName("android.os.UserHandle");
            Object user = handleClass.getMethod("of", int.class).invoke(null, userId);
            shell = (Context) Context.class.getMethod("createPackageContextAsUser",
                    String.class, int.class, handleClass).invoke(system, SHELL_PACKAGE,
                    Context.CONTEXT_IGNORE_SECURITY, user);
        }
        setFieldIfPresent(shell, "mOpPackageName", SHELL_PACKAGE);
        setFieldIfPresent(shell, "mBasePackageName", SHELL_PACKAGE);
        if (Build.VERSION.SDK_INT >= 31) {
            setFieldIfPresent(shell, "mAttributionSource", shellAttribution());
        }
        context = shell;
        displayManager = (DisplayManager) context.getSystemService(Context.DISPLAY_SERVICE);
        if (displayManager == null) throw new IllegalStateException("Display manager unavailable");
        activityTaskManager = service("activity_task", "android.app.IActivityTaskManager$Stub");
        activityManager = service("activity", "android.app.IActivityManager$Stub");
        windowManager = service("window", "android.view.IWindowManager$Stub");
        inputManager = service("input", "android.hardware.input.IInputManager$Stub");
        publicInputManager = context.getSystemService(Context.INPUT_SERVICE);
        invalidateDisplayCache();
    }

    private static void exemptHiddenApis() {
        try {
            Class<?> vm = Class.forName("dalvik.system.VMRuntime");
            Object runtime = vm.getDeclaredMethod("getRuntime").invoke(null);
            vm.getDeclaredMethod("setHiddenApiExemptions", String[].class)
                    .invoke(runtime, (Object) new String[]{"L"});
        } catch (ReflectiveOperationException | RuntimeException ignored) {
            // app_process shell normally has unrestricted framework access already.
        }
    }

    static Object service(String name, String stubClass) throws Exception {
        Class<?> manager = Class.forName("android.os.ServiceManager");
        IBinder binder = (IBinder) manager.getMethod("getService", String.class).invoke(null, name);
        return binder == null ? null : Class.forName(stubClass)
                .getMethod("asInterface", IBinder.class).invoke(null, binder);
    }

    static Object shellAttribution() throws Exception {
        Class<?> builderClass = Class.forName("android.content.AttributionSource$Builder");
        Object builder = builderClass.getConstructor(int.class).newInstance(2000);
        builderClass.getMethod("setPackageName", String.class).invoke(builder, SHELL_PACKAGE);
        return builderClass.getMethod("build").invoke(builder);
    }

    /** Resolver first, then the same IContentProvider API-version fallback used by OpalDesk. */
    public Bundle publishBinder(String authority, String nonce, IBinder daemon) throws Exception {
        Bundle extras = new Bundle();
        extras.putString(WindowProtocol.EXTRA_NONCE, nonce);
        extras.putBinder(WindowProtocol.EXTRA_BINDER, daemon);
        extras.putInt("version", WindowProtocol.VERSION);
        try {
            String qualified = (userId > 0 ? userId + "@" : "") + authority;
            Bundle response = context.getContentResolver().call(Uri.parse("content://" + qualified),
                    WindowProtocol.PROVIDER_SET_BINDER, null, extras);
            if (ownerFrom(response) != null) return response;
        } catch (RuntimeException ignored) {
            // Some ROM resolvers cannot attribute app_process to a registered app.
        }
        if (activityManager == null) throw new IllegalStateException("Activity manager unavailable");
        IBinder token = new Binder();
        try {
            Method get = method(activityManager, "getContentProviderExternal",
                    String.class, int.class, IBinder.class, String.class);
            Object holder;
            if (get != null) {
                holder = get.invoke(activityManager, authority, userId, token, "*windroid*");
            } else {
                get = method(activityManager, "getContentProviderExternal",
                        String.class, int.class, IBinder.class);
                if (get == null) throw new NoSuchMethodException("getContentProviderExternal");
                holder = get.invoke(activityManager, authority, userId, token);
            }
            Object provider = field(holder, "provider");
            if (provider == null) throw new IllegalStateException("Desktop provider unavailable");
            for (Method call : provider.getClass().getMethods()) {
                if (!"call".equals(call.getName())) continue;
                Class<?>[] types = call.getParameterTypes();
                if (types.length == 5 && "android.content.AttributionSource".equals(types[0].getName())) {
                    return (Bundle) call.invoke(provider, shellAttribution(), authority,
                            WindowProtocol.PROVIDER_SET_BINDER, null, extras);
                }
                if (types.length == 5 && types[0] == String.class) {
                    return (Bundle) call.invoke(provider, SHELL_PACKAGE, authority,
                            WindowProtocol.PROVIDER_SET_BINDER, null, extras);
                }
                if (types.length == 6 && types[0] == String.class) {
                    return (Bundle) call.invoke(provider, SHELL_PACKAGE, null, authority,
                            WindowProtocol.PROVIDER_SET_BINDER, null, extras);
                }
            }
            throw new NoSuchMethodException("IContentProvider.call");
        } finally {
            Method remove = method(activityManager, "removeContentProviderExternalAsUser",
                    String.class, IBinder.class, int.class);
            try {
                if (remove != null) remove.invoke(activityManager, authority, token, userId);
                else {
                    remove = method(activityManager, "removeContentProviderExternal", String.class, IBinder.class);
                    if (remove != null) remove.invoke(activityManager, authority, token);
                }
            } catch (ReflectiveOperationException | RuntimeException ignored) { }
        }
    }

    public static IBinder ownerFrom(Bundle response) {
        if (response == null || !response.getBoolean("ok", true)) return null;
        IBinder owner = response.getBinder(WindowProtocol.EXTRA_OWNER);
        if (owner == null) owner = response.getBinder("ownerBinder");
        if (owner == null) owner = response.getBinder("procToken");
        return owner;
    }

    public VirtualDisplay createDisplay(String name, int width, int height, int dpi, Surface surface)
            throws Exception {
        if (surface == null || !surface.isValid()) throw new IllegalArgumentException("Invalid Surface");
        Throwable lastFailure = null;
        for (int flags : DISPLAY_FLAGS) {
            VirtualDisplay vd = null;
            try {
                vd = createDisplayConfig(name, width, height, dpi, flags, surface);
                if (vd == null || vd.getDisplay() == null || vd.getDisplay().getDisplayId() <= 0) {
                    throw new IllegalStateException("No isolated display allocated");
                }
                int id = vd.getDisplay().getDisplayId();
                // This flag remains mandatory even on ROMs rejecting trusted/own-focus displays.
                optional(windowManager, "setRemoveContentMode", new Class<?>[]{int.class, int.class}, id, 2);
                optional(windowManager, "setShouldShowSystemDecors", new Class<?>[]{int.class, boolean.class}, id, false);
                optional(windowManager, "setIgnoreOrientationRequest", new Class<?>[]{int.class, boolean.class}, id, true);
                optional(windowManager, "setDisplayImePolicy", new Class<?>[]{int.class, int.class}, id, 1);
                return vd;
            } catch (Exception failure) {
                lastFailure = failure;
                if (vd != null) try { vd.release(); } catch (RuntimeException ignored) { }
            }
        }
        throw new IllegalStateException("VirtualDisplay creation denied: " + describe(lastFailure), lastFailure);
    }

    private VirtualDisplay createDisplayConfig(String name, int width, int height, int dpi,
            int flags, Surface surface) throws Exception {
        try {
            Class<?> configClass = Class.forName("android.hardware.display.VirtualDisplayConfig");
            Class<?> builderClass = Class.forName("android.hardware.display.VirtualDisplayConfig$Builder");
            Object builder = builderClass.getConstructor(String.class, int.class, int.class, int.class)
                    .newInstance(name, width, height, dpi);
            builderClass.getMethod("setFlags", int.class).invoke(builder, flags);
            builderClass.getMethod("setSurface", Surface.class).invoke(builder, surface);
            optional(builder, "setHomeSupported", new Class<?>[]{boolean.class}, false);
            Object config = builderClass.getMethod("build").invoke(builder);
            // Android 14+, 13, then 11-12 hidden overloads, followed by public legacy API.
            for (int count : new int[]{1, 3, 4}) {
                for (Method create : displayManager.getClass().getMethods()) {
                    if (!"createVirtualDisplay".equals(create.getName())) continue;
                    Class<?>[] p = create.getParameterTypes();
                    if (p.length != count) continue;
                    if (count == 1 && p[0] == configClass) {
                        return (VirtualDisplay) create.invoke(displayManager, config);
                    }
                    if (count == 3 && p[0] == configClass) {
                        return (VirtualDisplay) create.invoke(displayManager, config, null, null);
                    }
                    if (count == 4 && p[1] == configClass) {
                        return (VirtualDisplay) create.invoke(displayManager, null, config, null, null);
                    }
                }
            }
        } catch (ClassNotFoundException | NoSuchMethodException ignored) { }
        return displayManager.createVirtualDisplay(name, width, height, dpi, surface, flags);
    }

    public void resize(VirtualDisplay vd, int width, int height, int dpi) throws Exception {
        Surface saved = vd.getSurface();
        boolean detached = Build.VERSION.SDK_INT >= 34 && saved != null && saved.isValid();
        try {
            if (detached) vd.setSurface(null);
            vd.resize(width, height, dpi);
        } finally {
            if (detached && saved.isValid()) vd.setSurface(saved);
        }
        long deadline = SystemClock.uptimeMillis() + 500;
        do {
            invalidateDisplayCache();
            Display display = displayManager.getDisplay(vd.getDisplay().getDisplayId());
            if (display != null && display.getMode().getPhysicalWidth() == width
                    && display.getMode().getPhysicalHeight() == height) return;
            SystemClock.sleep(20);
        } while (SystemClock.uptimeMillis() < deadline);
        throw new IllegalStateException("VirtualDisplay resize was not confirmed");
    }

    public ResolvedActivity resolveActivity(String packageName, String activityName) throws Exception {
        if (!packageName.matches("[A-Za-z_][A-Za-z0-9_]*(\\.[A-Za-z_][A-Za-z0-9_]*)+")) {
            throw new IllegalArgumentException("Invalid package name");
        }
        ComponentName component;
        if (activityName != null && !activityName.isEmpty()) {
            String cls = activityName.startsWith(".") ? packageName + activityName : activityName;
            if (!cls.matches("[A-Za-z_$][A-Za-z0-9_$.]*")) throw new IllegalArgumentException("Invalid activity");
            component = new ComponentName(packageName, cls);
        } else {
            Intent intent = context.getPackageManager().getLaunchIntentForPackage(packageName);
            component = intent == null ? null : intent.getComponent();
        }
        if (component == null) throw new IllegalArgumentException("No launchable activity");
        ActivityInfo info = context.getPackageManager().getActivityInfo(component, 0);
        if (!info.enabled || !info.applicationInfo.enabled || !packageName.equals(info.packageName)) {
            throw new IllegalArgumentException("Target activity is unavailable");
        }
        return new ResolvedActivity(component, info.screenOrientation);
    }

    public ComponentName resolveComponent(String packageName, String activityName) throws Exception {
        return resolveActivity(packageName, activityName).component;
    }

    public static final class ResolvedActivity {
        public final ComponentName component;
        public final int screenOrientation;

        ResolvedActivity(ComponentName component, int screenOrientation) {
            this.component = component;
            this.screenOrientation = screenOrientation;
        }
    }

    /** Never launches without a positive display ID; actual task location is the success criterion. */
    public Task launch(ComponentName component, int displayId) throws Exception {
        if (displayId <= 0) throw new IllegalArgumentException("An isolated display is required");
        String pkg = component.getPackageName();
        List<Task> before = tasks();
        Set<Integer> previousTaskIds = new LinkedHashSet<>();
        for (Task task : before) {
            if (!pkg.equals(task.packageName) || task.userId != userId) continue;
            previousTaskIds.add(task.id);
            if (task.displayId == displayId) continue;
            if (task.displayId < 0 || !moveTaskToDisplay(task, displayId)) {
                throw new IllegalStateException("Existing app task could not move to its isolated display");
            }
        }
        Intent intent = new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
                .setComponent(component).addFlags(LAUNCH_FLAGS);
        ActivityOptions options = ActivityOptions.makeBasic().setLaunchDisplayId(displayId);
        optional(options, "setLaunchWindowingMode", new Class<?>[]{int.class}, 1);
        boolean started = startActivity(intent, options.toBundle());
        CommandResult command = null;
        if (!started) {
            command = runCommand(6500, "/system/bin/am", "start", "-W", "--user", String.valueOf(userId),
                    "--display", String.valueOf(displayId), "--windowingMode", "1", "-f",
                    String.valueOf(LAUNCH_FLAGS), "-n", component.flattenToShortString());
        }
        Task target = awaitTask(pkg, displayId, 2500);
        if (target != null) return target;
        // If an OEM ignored launchDisplayId, do not leave a fresh unintended task covering the desktop.
        for (Task task : tasks()) {
            if (pkg.equals(task.packageName) && task.userId == userId
                    && task.displayId != displayId && !previousTaskIds.contains(task.id)) removeTask(task.id);
        }
        String reason = command == null ? "target task not found" : command.summary();
        throw new IllegalStateException("App did not start on display " + displayId + ": " + reason);
    }

    private boolean startActivity(Intent intent, Bundle options) {
        Object target = activityTaskManager != null ? activityTaskManager : activityManager;
        if (target == null) return false;
        String methodName = userId > 0 ? "startActivityAsUser" : "startActivity";
        for (Method start : target.getClass().getMethods()) {
            if (!methodName.equals(start.getName())) continue;
            Class<?>[] p = start.getParameterTypes();
            int intentIndex = p.length > 3 && p[3] == Intent.class ? 3
                    : (p.length > 2 && p[2] == Intent.class ? 2 : -1);
            int expectedLength = intentIndex == 3 ? 11 : 10;
            if (intentIndex < 0 || p.length != expectedLength + (userId > 0 ? 1 : 0)) continue;
            Object[] args = new Object[p.length];
            args[1] = SHELL_PACKAGE;
            args[intentIndex] = intent;
            args[intentIndex + 4] = 0;
            args[intentIndex + 5] = 0;
            args[intentIndex + 7] = options;
            if (userId > 0) args[args.length - 1] = userId;
            try {
                Object rc = start.invoke(target, args);
                return !(rc instanceof Integer) || ((Integer) rc) >= 0;
            } catch (ReflectiveOperationException | RuntimeException ignored) { }
        }
        return false;
    }

    public Task awaitTask(String pkg, int displayId, long timeoutMs) throws Exception {
        long deadline = SystemClock.uptimeMillis() + timeoutMs;
        do {
            for (Task task : tasks()) {
                if (task.displayId == displayId && task.userId == userId
                        && pkg.equals(task.packageName) && task.numActivities > 0) return task;
            }
            SystemClock.sleep(40);
        } while (SystemClock.uptimeMillis() < deadline);
        return null;
    }

    public List<Task> tasks() throws Exception {
        for (Object target : new Object[]{activityTaskManager, activityManager}) {
            if (target == null) continue;
            for (Method get : target.getClass().getMethods()) {
                if (!"getTasks".equals(get.getName())) continue;
                Class<?>[] p = get.getParameterTypes();
                Object[] args = null;
                if (p.length == 1 && p[0] == int.class) args = new Object[]{100};
                if (p.length == 2 && p[0] == int.class && p[1] == boolean.class) args = new Object[]{100, false};
                if (p.length == 3 && p[0] == int.class && p[1] == boolean.class && p[2] == boolean.class) {
                    args = new Object[]{100, false, true};
                }
                if (p.length == 4 && p[0] == int.class && p[1] == boolean.class
                        && p[2] == boolean.class && p[3] == int.class) args = new Object[]{100, false, true, -1};
                if (args == null) continue;
                try {
                    Object value = get.invoke(target, args);
                    if (value != null && !(value instanceof List)) {
                        value = value.getClass().getMethod("getList").invoke(value);
                    }
                    if (value instanceof List) return taskModels((List<?>) value);
                } catch (ReflectiveOperationException | RuntimeException ignored) { }
            }
        }
        ActivityManager am = (ActivityManager) context.getSystemService(Context.ACTIVITY_SERVICE);
        if (am != null) return taskModels(am.getRunningTasks(100));
        throw new IllegalStateException("Task location verification unavailable");
    }

    private static List<Task> taskModels(List<?> values) {
        List<Task> result = new ArrayList<>();
        if (values == null) return result;
        for (Object value : values) {
            int taskId = intField(value, "taskId", intField(value, "id", -1));
            if (taskId < 0) continue;
            ComponentName component = null;
            for (String name : new String[]{"realActivity", "baseActivity", "topActivity"}) {
                Object c = field(value, name);
                if (c instanceof ComponentName) { component = (ComponentName) c; break; }
            }
            Object base = field(value, "baseIntent");
            if (component == null && base instanceof Intent) component = ((Intent) base).getComponent();
            result.add(new Task(taskId, intField(value, "rootTaskId", taskId),
                    intField(value, "displayId", -1), intField(value, "userId", 0),
                    intField(value, "numActivities", 1), component == null ? "" : component.getPackageName(),
                    field(value, "token")));
        }
        return result;
    }

    private boolean moveTaskToDisplay(Task task, int displayId) {
        Object target = activityTaskManager != null ? activityTaskManager : activityManager;
        Method move = method(target, "moveRootTaskToDisplay", int.class, int.class);
        if (move == null) return false;
        try {
            move.invoke(target, task.rootId, displayId);
            long deadline = SystemClock.uptimeMillis() + 800;
            do {
                for (Task current : tasks()) if (current.id == task.id && current.displayId == displayId) return true;
                SystemClock.sleep(30);
            } while (SystemClock.uptimeMillis() < deadline);
        } catch (Exception ignored) { }
        return false;
    }

    public void removeTask(int taskId) {
        if (taskId < 0) return;
        for (Object target : new Object[]{activityTaskManager, activityManager}) {
            Method remove = method(target, "removeTask", int.class);
            if (remove == null) continue;
            try { remove.invoke(target, taskId); return; }
            catch (ReflectiveOperationException | RuntimeException ignored) { }
        }
    }

    public void removeTasksOnDisplay(int displayId) {
        if (displayId <= 0) return;
        try {
            for (Task task : tasks()) if (task.displayId == displayId) removeTask(task.id);
        } catch (Exception failure) {
            // Mandatory DESTROY_CONTENT_ON_REMOVAL remains the final cleanup guarantee.
            System.err.println("WINDROID_TASK_CLEANUP " + describe(failure));
        }
    }

    public void focusDisplay(int displayId) {
        if (displayId > 0) optional(activityTaskManager, "focusTopTask", new Class<?>[]{int.class}, displayId);
    }

    public boolean inject(InputEvent event, int displayId) throws Exception {
        if (displayId <= 0) throw new IllegalArgumentException("Cannot inject on host display");
        Method setDisplay = InputEvent.class.getMethod("setDisplayId", int.class);
        setDisplay.invoke(event, displayId); // Missing setter must fail rather than target Display 0.
        int mode = event instanceof MotionEvent
                ? AppWindowInputPolicy.injectionMode(((MotionEvent) event).getActionMasked())
                : AppWindowInputPolicy.INJECT_ASYNC;
        Method inject = method(inputManager, "injectInputEvent", InputEvent.class, int.class);
        Object target = inputManager;
        Object result;
        if (inject != null) result = inject.invoke(target, event, mode);
        else {
            inject = method(inputManager, "injectInputEventToTarget", InputEvent.class, int.class, int.class);
            if (inject != null) result = inject.invoke(inputManager, event, mode, -1);
            else {
                target = publicInputManager;
                inject = method(target, "injectInputEvent", InputEvent.class, int.class);
                if (inject == null) throw new NoSuchMethodException("Input injector unavailable");
                result = inject.invoke(target, event, mode);
            }
        }
        return !(result instanceof Boolean) || (Boolean) result;
    }

    private static void invalidateDisplayCache() {
        try {
            Class<?> global = Class.forName("android.hardware.display.DisplayManagerGlobal");
            global.getMethod("invalidateLocalDisplayInfoCaches").invoke(null);
        } catch (ReflectiveOperationException | RuntimeException ignored) { }
    }

    private static Method method(Object target, String name, Class<?>... parameterTypes) {
        if (target == null) return null;
        try { return target.getClass().getMethod(name, parameterTypes); }
        catch (NoSuchMethodException ignored) { return null; }
    }

    private static boolean optional(Object target, String name, Class<?>[] types, Object... args) {
        Method m = method(target, name, types);
        if (m == null) return false;
        try { m.invoke(target, args); return true; }
        catch (ReflectiveOperationException | RuntimeException ignored) { return false; }
    }

    static Object field(Object target, String name) {
        if (target == null) return null;
        for (Class<?> cls = target.getClass(); cls != null; cls = cls.getSuperclass()) {
            try {
                Field field = cls.getDeclaredField(name);
                field.setAccessible(true);
                return field.get(target);
            } catch (NoSuchFieldException ignored) { }
            catch (ReflectiveOperationException | RuntimeException denied) { return null; }
        }
        return null;
    }

    private static int intField(Object target, String name, int fallback) {
        Object value = field(target, name);
        return value instanceof Number ? ((Number) value).intValue() : fallback;
    }

    private static void setFieldIfPresent(Object target, String name, Object value) {
        if (target == null) return;
        for (Class<?> cls = target.getClass(); cls != null; cls = cls.getSuperclass()) {
            try {
                Field field = cls.getDeclaredField(name);
                field.setAccessible(true);
                field.set(target, value);
                return;
            } catch (NoSuchFieldException ignored) { }
            catch (ReflectiveOperationException | RuntimeException denied) { return; }
        }
    }

    static String describe(Throwable failure) {
        if (failure == null) return "unavailable";
        while (failure instanceof InvocationTargetException && failure.getCause() != null) failure = failure.getCause();
        String message = failure.getMessage();
        return failure.getClass().getSimpleName() + (message == null ? "" : ": " + message);
    }

    /** Direct argv invocation; no interpolated shell, bounded runtime and bounded captured output. */
    private static CommandResult runCommand(long timeoutMs, String... argv) throws Exception {
        java.lang.Process process = new ProcessBuilder(argv).redirectErrorStream(true).start();
        ByteArrayOutputStream output = new ByteArrayOutputStream();
        Thread reader = new Thread(() -> {
            try (InputStream input = process.getInputStream()) {
                byte[] buffer = new byte[4096];
                int count;
                while ((count = input.read(buffer)) != -1) {
                    synchronized (output) {
                        int keep = Math.min(count, Math.max(0, 65536 - output.size()));
                        if (keep > 0) output.write(buffer, 0, keep);
                    }
                }
            } catch (Exception ignored) { }
        }, "AppWindowCommandOutput");
        reader.setDaemon(true);
        reader.start();
        boolean finished;
        try {
            finished = process.waitFor(timeoutMs, TimeUnit.MILLISECONDS);
        } catch (InterruptedException interrupted) {
            process.destroyForcibly();
            Thread.currentThread().interrupt();
            throw interrupted;
        }
        if (!finished) process.destroyForcibly();
        reader.join(200);
        String text;
        synchronized (output) { text = new String(output.toByteArray(), StandardCharsets.UTF_8); }
        return new CommandResult(finished ? process.exitValue() : -1, !finished, text);
    }

    private static final class CommandResult {
        final int exitCode;
        final boolean timedOut;
        final String output;
        CommandResult(int exitCode, boolean timedOut, String output) {
            this.exitCode = exitCode; this.timedOut = timedOut; this.output = output;
        }
        String summary() {
            String compact = output.replace('\n', ' ').replace('\r', ' ').trim();
            if (compact.length() > 500) compact = compact.substring(0, 500);
            return "exit=" + exitCode + " timeout=" + timedOut + " " + compact;
        }
    }

    public static final class Task {
        public final int id, rootId, displayId, userId, numActivities;
        public final String packageName;
        public final Object token;
        Task(int id, int rootId, int displayId, int userId, int numActivities, String packageName) {
            this(id, rootId, displayId, userId, numActivities, packageName, null);
        }
        Task(int id, int rootId, int displayId, int userId, int numActivities, String packageName, Object token) {
            this.id = id; this.rootId = rootId; this.displayId = displayId; this.userId = userId;
            this.numActivities = numActivities; this.packageName = packageName; this.token = token;
        }
    }
}
