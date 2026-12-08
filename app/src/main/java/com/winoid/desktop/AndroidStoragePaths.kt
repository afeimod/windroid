package com.winoid.desktop

import java.io.File
import java.nio.file.Files

/** A capability is rooted once; caller-controlled paths are never accepted by the JS bridge. */
internal class AndroidStoragePaths(root: File, private val shared: Boolean) {
    val root: File = root.canonicalFile

    fun checked(file: File): File {
        val absolute = file.absoluteFile.toPath().normalize().toFile()
        require(absolute == root || absolute.toPath().startsWith(root.toPath())) { "path_denied" }
        val relative = root.toPath().relativize(absolute.toPath())
        if (shared && relative.nameCount >= 2 && relative.getName(0).toString().equals("Android", true)) {
            require(!relative.getName(1).toString().equals("data", true) &&
                !relative.getName(1).toString().equals("obb", true)) { "path_denied" }
        }
        var cursor = root
        for (segment in relative) {
            cursor = File(cursor, segment.toString())
            require(!Files.isSymbolicLink(cursor.toPath())) { "path_denied" }
        }
        val canonical = absolute.canonicalFile
        require(canonical == absolute && (canonical == root || canonical.toPath().startsWith(root.toPath()))) { "path_denied" }
        return canonical
    }

    fun mutable(file: File): File {
        val safe = checked(file)
        require(safe != root) { "root_immutable" }
        require(!shared || safe != File(root, "Android")) { "path_denied" }
        return safe
    }

    fun transferTarget(source: File, parent: File, name: String): File {
        val safeSource = mutable(source)
        val target = child(parent, name)
        require(!target.toPath().startsWith(safeSource.toPath())) { "invalid_destination" }
        require(!target.exists()) { "already_exists" }
        return target
    }

    fun child(parent: File, name: String): File {
        require(name.isNotBlank() && name != "." && name != ".." && name.toByteArray(Charsets.UTF_8).size <= 255 &&
            name.none { it == '/' || it == '\\' || it.code < 32 || it.code == 127 }) { "invalid_name" }
        return checked(File(checked(parent), name))
    }
}
