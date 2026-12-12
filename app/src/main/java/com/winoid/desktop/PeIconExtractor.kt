package com.winoid.desktop

import java.io.ByteArrayOutputStream
import java.io.File
import java.io.RandomAccessFile
import java.nio.ByteBuffer
import java.nio.ByteOrder

/** Reads PE resources only; never executes or loads Windows code. BAT/CMD/etc have no PE icon. */
internal object PeIconExtractor {
    private const val MAX_ICON = 1024 * 1024
    private data class Section(val rva: Long, val size: Long, val raw: Long, val rawSize: Long)
    data class Icon(val bytes: ByteArray, val mime: String = "image/x-icon", val source: String = "pe-resource")
    fun extract(file: File): Icon? {
        if (!file.extension.equals("exe", true) && !file.extension.equals("dll", true)) return null
        return runCatching { RandomAccessFile(file, "r").use { pe ->
            fun read(offset: Long, size: Int): ByteArray {
                require(size in 0..MAX_ICON && offset >= 0 && offset <= pe.length() - size)
                return ByteArray(size).also { pe.seek(offset); pe.readFully(it) }
            }
            fun u16(b: ByteArray, o: Int) = (b[o].toInt() and 255) or ((b[o+1].toInt() and 255) shl 8)
            fun u32(b: ByteArray, o: Int) = (0..3).fold(0L) { v, i -> v or ((b[o+i].toLong() and 255) shl (i*8)) }
            val dos = read(0,64); require(dos[0] == 77.toByte() && dos[1] == 90.toByte())
            val base = u32(dos,60); val coff = read(base,24); require(coff.copyOfRange(0,4).contentEquals(byteArrayOf(80,69,0,0)))
            val count = u16(coff,6); require(count in 1..96)
            val optionalSize = u16(coff,20); require(optionalSize in 112..4096)
            val optional = read(base+24,optionalSize)
            val directory = when(u16(optional,0)) { 0x10b -> 96; 0x20b -> 112; else -> error("unsupported_pe") }
            require(optionalSize >= directory+24)
            val resourceRva = u32(optional,directory+16); val resourceSize = u32(optional,directory+20)
            require(resourceRva > 0 && resourceSize in 16..(32L*1024*1024))
            val sections = (0 until count).map { val s = read(base+24+optionalSize+it*40,40); Section(u32(s,12),u32(s,8),u32(s,20),u32(s,16)) }
            fun offset(rva: Long, size: Int): Long {
                val s = sections.firstOrNull { rva >= it.rva && rva-it.rva <= it.rawSize-size } ?: error("invalid_rva")
                return s.raw + rva-s.rva
            }
            fun resource(relative: Long, size: Int): ByteArray { require(relative >= 0 && relative <= resourceSize-size); return read(offset(resourceRva+relative,size),size) }
            fun children(relative: Long): List<Pair<Long,Long>> {
                val head = resource(relative,16); val n = u16(head,12)+u16(head,14); require(n in 0..512)
                val entries = resource(relative+16,n*8)
                return (0 until n).map { u32(entries,it*8) to u32(entries,it*8+4) }
            }
            val roots = children(0)
            fun type(id: Long) = roots.firstOrNull { it.first == id && it.second and 0x80000000L != 0L }?.second?.and(0x7fffffff)
            fun leaf(raw: Long): ByteArray {
                var value = raw; val visited = HashSet<Long>()
                repeat(4) {
                    if (value and 0x80000000L != 0L) { val r = value and 0x7fffffff; require(visited.add(r)); value = children(r).firstOrNull()?.second ?: error("empty_resource") }
                    else { val data = resource(value,16); val size = u32(data,4); require(size in 1..MAX_ICON.toLong()); return read(offset(u32(data,0),size.toInt()),size.toInt()) }
                }
                error("resource_depth")
            }
            val groups = children(type(14) ?: return@use null)
            val icons = children(type(3) ?: return@use null).toMap()
            for ((_, group) in groups) {
                val b = leaf(group); if (b.size < 6 || u16(b,0) != 0 || u16(b,2) != 1) continue
                val n = u16(b,4); if (n !in 1..64 || b.size < 6+n*14) continue
                val resources = ArrayList<Pair<ByteArray,ByteArray>>()
                for (i in 0 until n) {
                    val entry = b.copyOfRange(6+i*14,20+i*14)
                    val image = icons[u16(entry,12).toLong()]?.let(::leaf) ?: continue
                    if (image.size != u32(entry,8).toInt() || image.size > MAX_ICON) continue
                    resources += entry to image
                }
                if (resources.isEmpty() || resources.sumOf { it.second.size } > MAX_ICON) continue
                val header = ByteBuffer.allocate(6+resources.size*16).order(ByteOrder.LITTLE_ENDIAN)
                header.putShort(0); header.putShort(1); header.putShort(resources.size.toShort())
                var dataOffset = header.capacity()
                for ((entry,image) in resources) { header.put(entry,0,8); header.putInt(image.size); header.putInt(dataOffset); dataOffset += image.size }
                val out = ByteArrayOutputStream(dataOffset); out.write(header.array()); resources.forEach { out.write(it.second) }
                return@use Icon(out.toByteArray())
            }
            null
        } }.getOrNull()
    }
}
