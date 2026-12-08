package com.winoid.desktop

import java.nio.file.Files
import org.junit.Assert.*
import org.junit.Test

class VirtualAudioImportTest {
    @Test fun validatesDecodedSizeAndRejectsInvalidMedia() {
        val metadata = VirtualAudioImport.validateMetadata("song.mp3", "audio/mpeg", 1, 4)
        assertEquals("mp3", metadata.extension)
        assertArrayEquals(byteArrayOf(65), VirtualAudioImport.decode("QQ==", 1))
        assertThrows(IllegalArgumentException::class.java) { VirtualAudioImport.decode("QQ==", 2) }
        assertThrows(IllegalArgumentException::class.java) { VirtualAudioImport.decode("Q!==", 1) }
        assertThrows(IllegalArgumentException::class.java) { VirtualAudioImport.validateMetadata("song.mp3", "text/plain", 1, 4) }
        assertThrows(IllegalArgumentException::class.java) { VirtualAudioImport.validateMetadata("song.exe", "audio/mpeg", 1, 4) }
        assertThrows(IllegalArgumentException::class.java) { VirtualAudioImport.validateMetadata("song.mp3", "audio/mpeg", VirtualAudioImport.MAX_BYTES + 1, 4) }
    }

    @Test fun stagesBytesPrivatelyAndPrunesOnlyUnreferencedTracks() {
        val cache = Files.createTempDirectory("virtual-audio-test").toFile()
        try {
            val metadata = VirtualAudioImport.validateMetadata("../song.mp3", "audio/mpeg", 1, 4)
            assertEquals("song.mp3", metadata.displayName)
            val kept = VirtualAudioImport.write(cache, metadata, byteArrayOf(65))
            val stale = VirtualAudioImport.write(cache, metadata, byteArrayOf(66))
            assertEquals(cache.resolve("music_virtual_imports").canonicalFile, kept.parentFile.canonicalFile)
            assertEquals("mp3", kept.extension)
            assertArrayEquals(byteArrayOf(65), kept.readBytes())
            VirtualAudioImport.prune(cache, setOf(kept.absolutePath), newestFilesToKeep = 0)
            assertTrue(kept.exists())
            assertFalse(stale.exists())
        } finally {
            cache.deleteRecursively()
        }
    }
}
