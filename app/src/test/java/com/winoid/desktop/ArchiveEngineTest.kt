package com.winoid.desktop

import org.junit.Assert.*
import org.junit.Test
import java.io.File
import java.nio.file.Files
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream

class ArchiveEngineTest {
    private fun workspace(block: (File) -> Unit) { val root = Files.createTempDirectory("archives-test").toFile(); try { block(root) } finally { root.deleteRecursively() } }
    @Test fun zipAndSevenZipRoundTripPreserveBytesAndNestedNames() = workspace { root ->
        val input = File(root,"input").apply { mkdir() }; File(input,"nested").mkdir()
        val data = ByteArray(17000) { (it * 17).toByte() }; File(input,"nested/文件.bin").writeBytes(data)
        for (format in listOf("zip","7z")) {
            val archive = ArchiveEngine.create(listOf(input),root,"packed.$format",format)
            assertEquals(format,ArchiveEngine.format(archive))
            assertTrue(ArchiveEngine.list(archive).items.any { it.name == "input/nested/文件.bin" })
            val result = ArchiveEngine.extract(archive,root,"out-$format")
            assertArrayEquals(data,File(result,"input/nested/文件.bin").readBytes())
        }
    }
    @Test fun extractionRejectsTraversalAndLeavesNoPublishedDirectory() = workspace { root ->
        val archive = File(root,"bad.zip")
        ZipOutputStream(archive.outputStream()).use { it.putNextEntry(ZipEntry("../escape.txt")); it.write(1); it.closeEntry() }
        try { ArchiveEngine.extract(archive,root,"out"); fail("accepted traversal") } catch(e: ArchiveEngine.Failure) { assertEquals("archive_unsafe_path",e.code) }
        assertFalse(File(root,"out").exists()); assertFalse(File(root,"escape.txt").exists())
        assertFalse(root.listFiles()!!.any { it.name.startsWith(".winoid-extract") })
    }
    @Test fun conflictsAreRejectedWithoutOverwriting() = workspace { root ->
        val source = File(root,"file.txt").apply { writeText("original") }
        val archive = ArchiveEngine.create(listOf(source),root,"a.zip","zip")
        val existing = File(root,"existing").apply { mkdir() }; File(existing,"keep.txt").writeText("keep")
        try { ArchiveEngine.extract(archive,root,"existing"); fail("overwrote directory") } catch(e: ArchiveEngine.Failure) { assertEquals("already_exists",e.code) }
        assertEquals("keep",File(existing,"keep.txt").readText())
        try { ArchiveEngine.create(listOf(source),root,"a.zip","zip"); fail("overwrote archive") } catch(e: ArchiveEngine.Failure) { assertEquals("already_exists",e.code) }
    }
    @Test fun decodedByteAndEntryLimitsAbortAndCleanStaging() = workspace { root ->
        val source = File(root,"large.txt").apply { writeText("a".repeat(50000)) }
        val archive = ArchiveEngine.create(listOf(source),root,"large.zip","zip")
        try { ArchiveEngine.extract(archive,root,"limited",limits=ArchiveEngine.Limits(fileBytes=1024)); fail("unbounded") } catch(e: ArchiveEngine.Failure) { assertEquals("archive_limit",e.code) }
        assertFalse(File(root,"limited").exists())
        try { ArchiveEngine.list(archive,limits=ArchiveEngine.Limits(entries=0)); fail("unbounded entries") } catch(e: ArchiveEngine.Failure) { assertEquals("archive_limit",e.code) }
    }
    @Test fun unsafeNamesSymlinksAndRarCreationAreRejected() = workspace { root ->
        for (name in listOf("/absolute", "C:/evil", "a\\..\\evil", "a//b", "a/./b", "a/../b")) {
            try { ArchiveEngine.safeName(name); fail(name) } catch (_: ArchiveEngine.Failure) {}
        }
        val file = File(root,"a.txt").apply { writeText("hello") }
        val link = File(root,"link.txt"); Files.createSymbolicLink(link.toPath(),file.toPath())
        try { ArchiveEngine.create(listOf(link),root,"link.zip","zip"); fail("followed symlink") } catch(e: ArchiveEngine.Failure) { assertEquals("unsupported_file",e.code) }
        try { ArchiveEngine.create(listOf(file),root,"a.rar","rar"); fail("claimed rar writer") } catch(e: ArchiveEngine.Failure) { assertEquals("archive_write_unsupported",e.code) }
    }
}
