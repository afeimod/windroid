package com.winoid.desktop

import com.github.junrar.Archive
import org.apache.commons.compress.archivers.sevenz.SevenZFile
import org.apache.commons.compress.archivers.sevenz.SevenZOutputFile
import java.io.File
import java.io.InputStream
import java.io.OutputStream
import java.nio.file.Files
import java.util.UUID
import java.util.zip.ZipEntry
import java.util.zip.ZipFile
import java.util.zip.ZipOutputStream

/** Pure Java archive I/O. Invoke on the storage serial worker with already resolved opaque IDs.
 * Every output is staged and published into a NEW name; existing content is never merged/replaced.
 * RAR is deliberately read-only. Password-protected and multi-volume files are unsupported.
 */
internal object ArchiveEngine {
    class Failure(val code: String) : java.io.IOException(code)
    data class Item(val name: String, val size: Long, val directory: Boolean)
    data class Summary(val format: String, val items: List<Item>)
    data class Limits(val entries: Int = 4096, val fileBytes: Long = 256L * 1024 * 1024,
        val totalBytes: Long = 1024L * 1024 * 1024, val archiveBytes: Long = 512L * 1024 * 1024,
        val milliseconds: Long = 120000)
    private class Budget(val limits: Limits, val active: () -> Unit) {
        var entries = 0; var bytes = 0L
        val start = System.nanoTime()
        fun tick() { active(); if (Thread.currentThread().isInterrupted || (System.nanoTime() - start) / 1000000 > limits.milliseconds) throw Failure("archive_limit") }
        fun entry(size: Long) { tick(); if (++entries > limits.entries || size > limits.fileBytes) throw Failure("archive_limit") }
        fun add(count: Int, fileBytes: Long) { tick(); bytes += count; if (bytes > limits.totalBytes || fileBytes > limits.fileBytes) throw Failure("archive_limit") }
    }
    fun safeName(raw: String): String {
        if (raw.isBlank() || raw.length > 4096 || raw.startsWith('/') || raw.startsWith('\\') || ':' in raw || raw.any { it.code < 32 }) throw Failure("archive_unsafe_path")
        val parts = raw.replace('\\', '/').trimEnd('/').split('/')
        if (parts.size > 64 || parts.any { it.isBlank() || it == "." || it == ".." || it.toByteArray().size > 255 || it.endsWith('.') || it.endsWith(' ') }) throw Failure("archive_unsafe_path")
        return parts.joinToString("/")
    }
    fun format(file: File): String {
        val magic = ByteArray(8); val n = file.inputStream().use { it.read(magic) }
        fun matches(vararg b: Int) = n >= b.size && b.indices.all { (magic[it].toInt() and 255) == b[it] }
        return when { matches(0x50,0x4b,3,4) || matches(0x50,0x4b,5,6) || matches(0x50,0x4b,7,8) -> "zip"
            matches(0x37,0x7a,0xbc,0xaf,0x27,0x1c) -> "7z"
            matches(0x52,0x61,0x72,0x21,0x1a,0x07,0x01) -> throw Failure("archive_rar5_unsupported")
            matches(0x52,0x61,0x72,0x21,0x1a,0x07,0x00) -> "rar"
            else -> throw Failure("archive_unsupported") }
    }
    private fun checkedInput(file: File, limits: Limits, check: (File) -> File): File = check(file).also {
        if (!it.isFile || Files.isSymbolicLink(it.toPath())) throw Failure("unsupported_file")
        if (it.length() > limits.archiveBytes) throw Failure("archive_limit")
    }
    private fun walkArchive(file: File, kind: String, budget: Budget, readContent: Boolean = true, consume: (Item, InputStream?) -> Unit) {
        val seen = HashSet<String>()
        fun item(name: String, size: Long, directory: Boolean): Item {
            val clean = safeName(name)
            if (!seen.add(clean.lowercase(java.util.Locale.ROOT))) throw Failure("archive_duplicate")
            budget.entry(size); return Item(clean, size, directory)
        }
        when (kind) {
            "zip" -> ZipFile(file).use { zip ->
                val entries = zip.entries()
                while (entries.hasMoreElements()) { val e = entries.nextElement(); val i = item(e.name, e.size, e.isDirectory)
                    if (i.directory || !readContent) consume(i, null) else zip.getInputStream(e).use { consume(i, it) }
                }
            }
            "7z" -> SevenZFile.builder().setFile(file).setMaxMemoryLimitKb(64 * 1024).get().use { seven ->
                if (!readContent) {
                    seven.entries.forEach { e -> if (e.isAntiItem) throw Failure("archive_unsupported_entry"); consume(item(e.name ?: throw Failure("archive_unsafe_path"), e.size, e.isDirectory), null) }
                } else while (true) { val e = seven.nextEntry ?: break
                    if (e.isAntiItem) throw Failure("archive_unsupported_entry")
                    val i = item(e.name ?: throw Failure("archive_unsafe_path"), e.size, e.isDirectory)
                    consume(i, if (i.directory) null else object : InputStream() {
                        override fun read(): Int = seven.read()
                        override fun read(b: ByteArray, off: Int, len: Int): Int = seven.read(b, off, len)
                    })
                }
            }
            "rar" -> Archive(file).use { rar ->
                if (rar.isEncrypted) throw Failure("archive_encrypted")
                if (rar.mainHeader?.isMultiVolume == true) throw Failure("archive_multivolume_unsupported")
                for (e in rar.fileHeaders) {
                    if (e.isSplitBefore || e.isSplitAfter) throw Failure("archive_multivolume_unsupported")
                    if (e.isEncrypted) throw Failure("archive_encrypted")
                    val i = item(e.fileName, e.fullUnpackSize, e.isDirectory)
                    if (i.directory || !readContent) consume(i, null) else rar.getInputStream(e).use { consume(i, it) }
                }
            }
            else -> throw Failure("archive_unsupported")
        }
    }
    fun list(source: File, check: (File) -> File = { it }, active: () -> Unit = {}, limits: Limits = Limits()): Summary {
        val file = checkedInput(source, limits, check); val kind = format(file); val budget = Budget(limits, active); val items = ArrayList<Item>()
        walkArchive(file, kind, budget, readContent = false) { item, _ -> items += item }
        return Summary(kind, items)
    }
    private fun target(parent: File, name: String, check: (File) -> File): File {
        if (safeName(name).contains('/')) throw Failure("invalid_name")
        val dir = check(parent); if (!dir.isDirectory || !dir.canWrite()) throw Failure("read_only")
        return check(File(dir, name)).also { if (Files.exists(it.toPath(), java.nio.file.LinkOption.NOFOLLOW_LINKS)) throw Failure("already_exists") }
    }
    fun extract(source: File, parent: File, name: String, check: (File) -> File = { it }, active: () -> Unit = {}, limits: Limits = Limits()): File {
        val input = checkedInput(source, limits, check); val kind = format(input)
        val output = target(parent, name, check); val stage = check(File(parent, ".winoid-extract-${UUID.randomUUID()}")); val budget = Budget(limits, active)
        if (!stage.mkdir()) throw Failure("create_failed")
        try {
            fun prepare(item: Item): File {
                budget.tick(); val out = check(File(stage, item.name))
                if (!out.toPath().normalize().startsWith(stage.toPath().normalize())) throw Failure("archive_unsafe_path")
                if (item.directory) { if (!out.isDirectory && !out.mkdirs()) throw Failure("create_failed") }
                else if (out.parentFile?.let { it.isDirectory || it.mkdirs() } != true || !out.createNewFile()) throw Failure("archive_duplicate")
                return out
            }
            if (kind == "rar") Archive(input).use { rar ->
                if (rar.isEncrypted) throw Failure("archive_encrypted")
                if (rar.mainHeader?.isMultiVolume == true) throw Failure("archive_multivolume_unsupported")
                val seen = HashSet<String>()
                for (e in rar.fileHeaders) {
                    if (e.isEncrypted) throw Failure("archive_encrypted")
                    if (e.isSplitBefore || e.isSplitAfter) throw Failure("archive_multivolume_unsupported")
                    val item = Item(safeName(e.fileName),e.fullUnpackSize,e.isDirectory)
                    if (!seen.add(item.name.lowercase(java.util.Locale.ROOT))) throw Failure("archive_duplicate")
                    budget.entry(item.size); val out = prepare(item)
                    if (!item.directory) out.outputStream().use { outputStream ->
                        var written = 0L
                        // Synchronous extraction preserves CRC errors and cancellation; no hidden pipe worker.
                        rar.extractFile(e, object : OutputStream() {
                            override fun write(value: Int) { written++; budget.add(1,written); outputStream.write(value) }
                            override fun write(b: ByteArray, off: Int, len: Int) { written += len; budget.add(len,written); outputStream.write(b,off,len) }
                        })
                        if (written != item.size) throw Failure("archive_corrupt")
                    }
                }
            } else walkArchive(input, kind, budget) { item, stream ->
                val out = prepare(item)
                if (!item.directory) out.outputStream().use { copy(stream ?: throw Failure("archive_corrupt"), it, budget) }
            }
            budget.tick(); check(output); Files.move(stage.toPath(), output.toPath())
            return output
        } finally { cleanup(stage, check) }
    }
    fun create(sources: List<File>, parent: File, name: String, format: String, check: (File) -> File = { it }, active: () -> Unit = {}, limits: Limits = Limits()): File {
        if (format !in setOf("zip", "7z")) throw Failure("archive_write_unsupported")
        if (sources.isEmpty()) throw Failure("invalid_request")
        val output = target(parent, name, check); val stage = check(File(parent, ".winoid-pack-${UUID.randomUUID()}")); val budget = Budget(limits, active)
        val files = ArrayList<Pair<File, String>>(); val names = HashSet<String>()
        fun collect(raw: File, path: String, depth: Int) {
            budget.tick(); val f = check(raw)
            if (depth > 64 || Files.isSymbolicLink(f.toPath()) || (!f.isFile && !f.isDirectory)) throw Failure("unsupported_file")
            val clean = safeName(path); if (!names.add(clean.lowercase(java.util.Locale.ROOT))) throw Failure("archive_duplicate")
            budget.entry(if (f.isFile) f.length() else 0); files += f to clean
            if (f.isDirectory) (f.listFiles() ?: throw Failure("storage_unavailable")).forEach { collect(it, "$clean/${it.name}", depth + 1) }
        }
        sources.forEach { collect(it, it.name, 0) }
        if (!stage.createNewFile()) throw Failure("already_exists")
        try {
            if (format == "zip") ZipOutputStream(stage.outputStream()).use { zip ->
                files.forEach { (f, path) -> budget.tick(); check(f); zip.putNextEntry(ZipEntry(path + if (f.isDirectory) "/" else "")); if (f.isFile) f.inputStream().use { copy(it, zip, budget) }; zip.closeEntry() }
            } else SevenZOutputFile(stage).use { seven ->
                files.forEach { (f, path) -> budget.tick(); check(f); val e = seven.createArchiveEntry(f, path); seven.putArchiveEntry(e)
                    if (f.isFile) f.inputStream().use { input -> copy(input, object : OutputStream() { override fun write(b: Int) = seven.write(b); override fun write(b: ByteArray, off: Int, len: Int) = seven.write(b, off, len) }, budget) }
                    seven.closeArchiveEntry()
                }
            }
            budget.tick(); if (stage.length() > limits.archiveBytes) throw Failure("archive_limit")
            check(output); Files.move(stage.toPath(), output.toPath()); return output
        } finally { cleanup(stage, check) }
    }
    private fun copy(input: InputStream, output: OutputStream, budget: Budget) {
        val b = ByteArray(65536); var total = 0L
        while (true) { budget.tick(); val n = input.read(b); if (n < 0) break; total += n; budget.add(n, total); output.write(b, 0, n) }
    }
    private fun cleanup(file: File, check: (File) -> File) {
        runCatching { val f = check(file); if (Files.isSymbolicLink(f.toPath())) return; if (f.isDirectory) f.listFiles()?.forEach { cleanup(it, check) }; f.delete() }
    }
}
