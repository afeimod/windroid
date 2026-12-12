package com.winoid.desktop

import android.content.ContentProvider
import android.content.ContentValues
import android.database.Cursor
import android.net.Uri
import android.os.Binder
import android.os.Bundle
import android.os.IBinder
import android.os.Parcel
import java.util.UUID
import java.util.concurrent.CompletableFuture
import java.util.concurrent.TimeUnit

internal class AppWindowFailure(val code: String, val detail: String = "") : IllegalStateException(code)

/** One-process, one-time handshake. No app other than the paired shell can deliver a Binder. */
internal object AppWindowService {
    data class Activation(val nonce: String, val result: CompletableFuture<IBinder>)
    private val guard = Any()
    private val owner = Binder()
    @Volatile private var remote: IBinder? = null
    private var pending: Activation? = null
    var onDeath: (() -> Unit)? = null

    fun ready(): Boolean = remote?.isBinderAlive == true
    fun begin(): Activation = synchronized(guard) {
        check(pending == null) { "window_service_busy" }
        Activation(UUID.randomUUID().toString(), CompletableFuture()).also { pending = it }
    }
    fun cancel(activation: Activation) = synchronized(guard) {
        if (pending === activation) pending = null
    }
    fun await(activation: Activation, timeoutMillis: Long = 25_000): IBinder = try {
        activation.result.get(timeoutMillis.coerceIn(1, 25_000), TimeUnit.MILLISECONDS)
    } finally { cancel(activation) }

    fun accept(extras: Bundle?): Bundle = synchronized(guard) {
        check(Binder.getCallingUid() == 2000) { "shell_required" }
        val activation = pending ?: throw SecurityException("No activation pending")
        if (extras?.getString("nonce") != activation.nonce) throw SecurityException("Invalid activation")
        val binder = extras.getBinder("binder") ?: throw IllegalArgumentException("Missing Binder")
        binder.linkToDeath({
            val notify = synchronized(guard) {
                if (remote === binder) { remote = null; true } else false
            }
            if (notify) onDeath?.invoke()
        }, 0)
        remote = binder
        pending = null
        activation.result.complete(binder)
        Bundle().apply { putBoolean("ok", true); putInt("version", 1); putBinder("owner", owner) }
    }

    fun call(request: Bundle): Bundle {
        val binder = remote?.takeIf { it.isBinderAlive } ?: throw IllegalStateException("window_service_unavailable")
        val data = Parcel.obtain()
        val reply = Parcel.obtain()
        try {
            data.writeInterfaceToken("com.winoid.appwindows.v1")
            data.writeBundle(request)
            check(binder.transact(1, data, reply, 0)) { "window_service_protocol" }
            reply.readException()
            val result = reply.readBundle(AppWindowService::class.java.classLoader)
                ?: throw IllegalStateException("window_service_protocol")
            if (!result.getBoolean("ok")) throw AppWindowFailure(result.getString("error") ?: "window_operation_failed", result.getString("detail").orEmpty().take(4096))
            return result
        } finally { data.recycle(); reply.recycle() }
    }
}

/** Exported for a uid=2000 app_process handshake only; it exposes no files or commands. */
class AppWindowProvider : ContentProvider() {
    override fun onCreate() = true
    override fun call(method: String, arg: String?, extras: Bundle?): Bundle? {
        if (Binder.getCallingUid() != 2000) throw SecurityException("shell_required")
        require(method == "setBinder") { "unsupported_method" }
        return AppWindowService.accept(extras)
    }
    override fun query(uri: Uri, projection: Array<out String>?, selection: String?, selectionArgs: Array<out String>?, sortOrder: String?): Cursor? = null
    override fun getType(uri: Uri): String? = null
    override fun insert(uri: Uri, values: ContentValues?): Uri? = null
    override fun delete(uri: Uri, selection: String?, selectionArgs: Array<out String>?): Int = 0
    override fun update(uri: Uri, values: ContentValues?, selection: String?, selectionArgs: Array<out String>?): Int = 0
}
