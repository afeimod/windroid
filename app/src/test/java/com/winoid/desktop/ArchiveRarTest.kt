package com.winoid.desktop

import org.junit.Assert.*
import org.junit.Test
import java.io.ByteArrayOutputStream
import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.nio.file.Files
import java.util.zip.CRC32

class ArchiveRarTest {
    /** Minimal RAR4 stored fixture generated from the public header layout, not a RAR writer API. */
    private fun storedRar(name: String, data: ByteArray): ByteArray {
        fun block(type: Int, flags: Int, body: ByteArray, additionalSize: Int = 0): ByteArray {
            val long = flags and 0x8000 != 0
            val headerBytes = 7 + if (long) 4 else 0
            val bytes = ByteArray(headerBytes+body.size); val b = ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN)
            b.put(2,type.toByte()); b.putShort(3,flags.toShort()); b.putShort(5,bytes.size.toShort())
            if (long) b.putInt(7, additionalSize)
            body.copyInto(bytes,headerBytes)
            val crc=CRC32().apply { update(bytes,2,bytes.size-2) }; b.putShort(0,crc.value.toShort()); return bytes
        }
        val nameBytes=name.toByteArray(); val file=ByteBuffer.allocate(21+nameBytes.size).order(ByteOrder.LITTLE_ENDIAN)
        file.putInt(data.size); file.put(2); file.putInt(CRC32().apply{update(data)}.value.toInt()); file.putInt(0); file.put(20); file.put(0x30); file.putShort(nameBytes.size.toShort()); file.putInt(0x20); file.put(nameBytes)
        return ByteArrayOutputStream().apply { write(byteArrayOf(0x52,0x61,0x72,0x21,0x1a,0x07,0)); write(block(0x73,0,ByteArray(6))); write(block(0x74,0x8000,file.array(),data.size)); write(data); write(block(0x7b,0x4000,ByteArray(0))) }.toByteArray()
    }
    @Test fun rar4ListsAndExtractsRealStoredContent() {
        val root=Files.createTempDirectory("rar-test").toFile()
        try { val file=File(root,"sample.rar"); file.writeBytes(storedRar("folder/hello.txt","RAR data".toByteArray()))
            val listing=ArchiveEngine.list(file); assertEquals("rar",listing.format); assertEquals("folder/hello.txt",listing.items.single().name)
            val out=ArchiveEngine.extract(file,root,"result"); assertEquals("RAR data",File(out,"folder/hello.txt").readText())
        } finally { root.deleteRecursively() }
    }
    @Test fun rar5ReturnsExplicitUnsupportedError() {
        val file=Files.createTempFile("rar5-", ".rar").toFile()
        try { file.writeBytes(byteArrayOf(0x52,0x61,0x72,0x21,0x1a,0x07,1,0)); try { ArchiveEngine.format(file); fail("accepted RAR5") } catch(e:ArchiveEngine.Failure){assertEquals("archive_rar5_unsupported",e.code)} } finally {file.delete()}
    }
}
