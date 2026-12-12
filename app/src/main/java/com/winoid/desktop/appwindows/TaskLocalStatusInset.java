/*
 * Task-scoped inset adaptation based on OpalDesk TaskLocalStatusInset (MIT).
 * Copyright (c) 2026 ExtBridge Contributors
 * Copyright (c) 2026 OpalDesk Contributors (lengsukq)
 * Permission is hereby granted, free of charge, to any person obtaining a copy of this
 * software and associated documentation files (the "Software"), to deal in the Software
 * without restriction, including without limitation the rights to use, copy, modify,
 * merge, publish, distribute, sublicense, and/or sell copies of the Software, and to
 * permit persons to whom the Software is furnished to do so, subject to the following
 * conditions: The above copyright notice and this permission notice shall be included
 * in all copies or substantial portions of the Software.
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED,
 * INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A
 * PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT
 * HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION
 * OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE
 * SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
 */
package com.winoid.desktop.appwindows;

import android.graphics.Rect;
import android.os.Binder;
import android.os.Build;
import android.os.IBinder;
import android.view.WindowInsets;
import java.lang.reflect.Method;
import java.util.HashMap;
import java.util.Map;

/** A one-pixel status source for zero-inset app layouts, never a physical-display override. */
final class TaskLocalStatusInset {
    private final Map<Integer, Entry> entries = new HashMap<>();
    private boolean unsupported;

    private static final class Entry {
        final int taskId;
        final Object token;
        final IBinder owner = new Binder();
        int width;
        Entry(int taskId, Object token) { this.taskId = taskId; this.token = token; }
    }

    static boolean matches(int displayId, int taskId, int userId, String pkg, ShellPlatform.Task task) {
        return displayId > 0 && taskId > 0 && userId >= 0 && pkg != null && !pkg.isEmpty()
                && task != null && task.id == taskId && task.displayId == displayId
                && task.userId == userId && task.numActivities > 0 && pkg.equals(task.packageName)
                && task.token != null;
    }

    /** Caller supplies the exact live task from its package/user/display verification pass. */
    void reconcile(int displayId, int taskId, int userId, String pkg, int width, ShellPlatform.Task task) {
        // WindowInsets.Type and task-local transactions require Android 11 or newer.
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return;
        if (!matches(displayId, taskId, userId, pkg, task) || width <= 0) {
            detach(displayId);
            return;
        }
        Entry old = entries.get(displayId);
        if (old != null && (old.taskId != taskId || !old.token.equals(task.token))) {
            detach(displayId);
            // Failed removal must not silently leave a second source on a replacement task.
            if (entries.containsKey(displayId)) return;
            old = null;
        }
        if (unsupported || old != null && old.width == width) return;
        Entry entry = old != null ? old : new Entry(taskId, task.token);
        try {
            Class<?> transaction = Class.forName("android.window.WindowContainerTransaction");
            Class<?> containerToken = Class.forName("android.window.WindowContainerToken");
            Object wct = transaction.getConstructor().newInstance();
            Rect frame = new Rect(0, 0, width, 1);
            try {
                Method add = transaction.getMethod("addInsetsSource", containerToken, IBinder.class,
                        int.class, int.class, Rect.class, Rect[].class, int.class);
                add.invoke(wct, task.token, entry.owner, 0, WindowInsets.Type.statusBars(), frame, null, 0);
            } catch (NoSuchMethodException older) {
                transaction.getMethod("addInsetsSource", containerToken, IBinder.class,
                        int.class, int.class, Rect.class)
                        .invoke(wct, task.token, entry.owner, 0, WindowInsets.Type.statusBars(), frame);
            }
            // Keep the owner before submission: an uncertain apply still gets explicit cleanup.
            entries.put(displayId, entry);
            apply(transaction, wct);
            entry.width = width;
            System.out.println("WINDROID_TASK_INSET_SUBMITTED display=" + displayId + " task=" + taskId);
        } catch (ReflectiveOperationException | RuntimeException | LinkageError failure) {
            unsupported = true;
            detach(displayId);
            System.err.println("WINDROID_TASK_INSET_UNAVAILABLE " + failure);
        }
    }

    void detach(int displayId) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R || displayId <= 0) return;
        Entry entry = entries.get(displayId);
        if (entry == null) return;
        try {
            Class<?> transaction = Class.forName("android.window.WindowContainerTransaction");
            Class<?> containerToken = Class.forName("android.window.WindowContainerToken");
            Object wct = transaction.getConstructor().newInstance();
            transaction.getMethod("removeInsetsSource", containerToken, IBinder.class, int.class, int.class)
                    .invoke(wct, entry.token, entry.owner, 0, WindowInsets.Type.statusBars());
            apply(transaction, wct);
            entries.remove(displayId);
        } catch (ReflectiveOperationException | RuntimeException | LinkageError failure) {
            System.err.println("WINDROID_TASK_INSET_REMOVE_WARN display=" + displayId + " " + failure);
        }
    }

    /** Only after the owned display and its tasks have been destroyed. */
    void forgetDestroyedDisplay(int displayId) { entries.remove(displayId); }

    private static void apply(Class<?> transaction, Object wct) throws ReflectiveOperationException {
        Class<?> organizer = Class.forName("android.window.WindowOrganizer");
        organizer.getMethod("applyTransaction", transaction)
                .invoke(organizer.getConstructor().newInstance(), wct);
    }
}
