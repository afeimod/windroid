package com.winoid.desktop.appwindows;

import org.junit.Test;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

public final class TaskLocalStatusInsetTest {
    private ShellPlatform.Task task(int id, int display, int user, int activities, String pkg, Object token) {
        return new ShellPlatform.Task(id, id, display, user, activities, pkg, token);
    }
    @Test public void acceptsOnlyExactLiveIsolatedTask() {
        assertTrue(TaskLocalStatusInset.matches(4, 18, 0, "example.app",
                task(18, 4, 0, 1, "example.app", new Object())));
    }
    @Test public void rejectsPhysicalDisplayAndIdentityMismatches() {
        Object token = new Object();
        assertFalse(TaskLocalStatusInset.matches(0, 18, 0, "example.app", task(18, 0, 0, 1, "example.app", token)));
        assertFalse(TaskLocalStatusInset.matches(4, 18, 0, "example.app", task(18, 5, 0, 1, "example.app", token)));
        assertFalse(TaskLocalStatusInset.matches(4, 18, 0, "example.app", task(19, 4, 0, 1, "example.app", token)));
        assertFalse(TaskLocalStatusInset.matches(4, 18, 0, "example.app", task(18, 4, 10, 1, "example.app", token)));
        assertFalse(TaskLocalStatusInset.matches(4, 18, 0, "example.app", task(18, 4, 0, 1, "other.app", token)));
    }
    @Test public void rejectsMissingTokenAndEmptyTask() {
        assertFalse(TaskLocalStatusInset.matches(4, 18, 0, "example.app", task(18, 4, 0, 1, "example.app", null)));
        assertFalse(TaskLocalStatusInset.matches(4, 18, 0, "example.app", task(18, 4, 0, 0, "example.app", new Object())));
        assertFalse(TaskLocalStatusInset.matches(4, 18, 0, "example.app", null));
    }
}
