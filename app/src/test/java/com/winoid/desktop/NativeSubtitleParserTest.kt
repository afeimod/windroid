package com.winoid.desktop

import java.nio.charset.Charset
import org.junit.Assert.*
import org.junit.Test

class NativeSubtitleParserTest {
    private fun parse(value: String, ext: String = "srt") = NativeSubtitleParser.parse(value.toByteArray(), ext, "UTF-8")

    @Test fun parsesSrtBomCrLfMultilineAndPreservesMarkupAsText() {
        val cues = parse("\uFEFF1\r\n00:00:01,250 --> 00:00:03,500\r\n<b>Hello</b>\r\nSecond line\r\n\r\n2\r\n00:00:04,000 --> 00:00:05,000\r\nBye")
        assertEquals(2, cues.size)
        assertEquals(NativeSubtitleParser.Cue(1250, 3500, "<b>Hello</b>\nSecond line"), cues.first())
    }

    @Test fun parsesVttCueIdentifiersSettingsAndSkipsMetadataBlocks() {
        val cues = parse("WEBVTT - test\nKind: captions\n\nNOTE ignore\n00:00:00.000 --> 00:00:20.000\nnot a cue\n\nSTYLE\n::cue { color: lime }\n\nintro\n00:01.000 --> 00:02.000 align:center\nHello\n\n00:03.000 --> 00:04.000\nWorld", "vtt")
        assertEquals(listOf(NativeSubtitleParser.Cue(1000, 2000, "Hello"), NativeSubtitleParser.Cue(3000, 4000, "World")), cues)
    }

    @Test fun decodesUserChosenChineseAndUtf16Encodings() {
        val value = "1\n00:00:00,000 --> 00:00:01,000\n中文字幕"
        for (encoding in listOf("GB18030", "UTF-16")) {
            val cues = NativeSubtitleParser.parse(value.toByteArray(Charset.forName(encoding)), "SRT", encoding)
            assertEquals("中文字幕", cues.single().text)
        }
    }

    @Test fun rejectsUnsupportedTypesHeadersAndCharsets() {
        assertThrows(IllegalArgumentException::class.java) { parse("[Script Info]", "ass") }
        assertThrows(IllegalArgumentException::class.java) { parse("WEBVTTINVALID\n\n", "vtt") }
        assertThrows(IllegalArgumentException::class.java) { NativeSubtitleParser.parse(byteArrayOf(1), "srt", "no-such-charset") }
    }

    @Test fun ignoresMalformedNegativeOverflowAndReversedTimesWithoutLosingNextCue() {
        val invalid = listOf("00:00:NaN", "00:00:Infinity", "-1:00:00,000", "00:60:00,000", "00:00:60,000", "99999999999999999:00:00,000", "00:00:00,00")
        val source = invalid.joinToString("\n\n") { "$it --> 01:00:00,000\nbad" } + "\n\n00:00:02,000 --> 00:00:01,000\nbad\n\n00:00:01,000 --> 00:00:02,000\ngood"
        assertEquals(listOf(NativeSubtitleParser.Cue(1000, 2000, "good")), parse(source))
    }

    @Test fun boundsTextAndCueCountWithoutSilentTruncation() {
        assertEquals(8192, parse("00:00:00,000 --> 00:00:01,000\n" + "a".repeat(8192)).single().text.length)
        assertThrows(IllegalArgumentException::class.java) { parse("00:00:00,000 --> 00:00:01,000\n" + "a".repeat(8193)) }
        val cue = "00:00:00,000 --> 00:00:01,000\nx\n\n"
        assertEquals(10000, parse(cue.repeat(10000)).size)
        assertThrows(IllegalArgumentException::class.java) { parse(cue.repeat(10001)) }
    }

    @Test fun rejectsEmptyOrOversizedFile() {
        assertThrows(IllegalArgumentException::class.java) { parse("") }
        assertThrows(IllegalArgumentException::class.java) { NativeSubtitleParser.parse(ByteArray(32 * 1024 * 1024 + 1), "srt", "UTF-8") }
    }
}
