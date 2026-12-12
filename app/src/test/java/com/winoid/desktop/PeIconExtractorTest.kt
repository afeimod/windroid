package com.winoid.desktop

import org.junit.Assert.*
import org.junit.Test
import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.nio.file.Files
import java.util.Base64

class PeIconExtractorTest {
    private fun fixture(): ByteArray {
        val data = ByteArray(1024); val b = ByteBuffer.wrap(data).order(ByteOrder.LITTLE_ENDIAN)
        b.put(0,77); b.put(1,90); b.putInt(60,128); b.putInt(128,0x4550)
        b.putShort(134,1); b.putShort(148,224); b.putShort(152,0x10b)
        b.putInt(152+112,0x1000); b.putInt(152+116,512)
        val section = 152+224; b.putInt(section+8,512); b.putInt(section+12,0x1000); b.putInt(section+16,512); b.putInt(section+20,512)
        fun directory(at: Int, entries: List<Pair<Int,Int>>) { b.putShort(512+at+14,entries.size.toShort()); entries.forEachIndexed { i,e -> b.putInt(512+at+16+i*8,e.first); b.putInt(512+at+20+i*8,e.second) } }
        directory(0,listOf(14 to (Int.MIN_VALUE or 0x20),3 to (Int.MIN_VALUE or 0x80)))
        directory(0x20,listOf(1 to (Int.MIN_VALUE or 0x40))); directory(0x40,listOf(1033 to 0x60))
        directory(0x80,listOf(1 to (Int.MIN_VALUE or 0xa0))); directory(0xa0,listOf(1033 to 0xc0))
        val png = Base64.getDecoder().decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6z1sAAAAASUVORK5CYII=")
        b.putInt(512+0x60,0x10e0); b.putInt(512+0x64,20); b.putInt(512+0xc0,0x1100); b.putInt(512+0xc4,png.size)
        val g = 512+0xe0; b.putShort(g+2,1); b.putShort(g+4,1); b.put(g+6,1); b.put(g+7,1); b.putShort(g+10,1); b.putShort(g+12,32); b.putInt(g+14,png.size); b.putShort(g+18,1)
        png.copyInto(data,512+0x100); return data
    }
    @Test fun upperCaseExeExtractsActualGroupResourceIntoIco() {
        val file = Files.createTempFile("embedded-", ".EXE").toFile()
        try { file.writeBytes(fixture()); val icon = PeIconExtractor.extract(file); assertNotNull(icon); assertEquals("pe-resource",icon!!.source)
            val b = ByteBuffer.wrap(icon.bytes).order(ByteOrder.LITTLE_ENDIAN); assertEquals(1,b.getShort(2).toInt()); assertEquals(1,b.getShort(4).toInt()); assertEquals(22,b.getInt(18)); assertEquals(0x89,icon.bytes[22].toInt() and 255)
        } finally { file.delete() }
    }
    @Test fun batAndMalformedPeNeverClaimEmbeddedIcons() {
        for (suffix in listOf(".bat",".cmd",".exe")) { val file = Files.createTempFile("not-pe-",suffix).toFile(); try { file.writeText("@echo off"); assertNull(PeIconExtractor.extract(file)) } finally { file.delete() } }
    }
    @Test fun truncatedAndOutOfBoundsResourceTablesReturnNoIcon() {
        val file = Files.createTempFile("bad-pe-", ".exe").toFile()
        try { file.writeBytes(fixture().copyOf(540)); assertNull(PeIconExtractor.extract(file)); val data=fixture(); ByteBuffer.wrap(data).order(ByteOrder.LITTLE_ENDIAN).putInt(512+0xc4,Int.MAX_VALUE); file.writeBytes(data); assertNull(PeIconExtractor.extract(file)) } finally { file.delete() }
    }
}
