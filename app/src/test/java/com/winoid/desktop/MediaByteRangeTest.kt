package com.winoid.desktop

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class MediaByteRangeTest {
    @Test fun acceptsClosedAndOpenEndedRanges() {
        assertEquals(MediaByteRange(2, 6), MediaByteRange.parse("bytes=2-6", 10))
        assertEquals(MediaByteRange(7, 9), MediaByteRange.parse("bytes=7-", 10))
    }

    @Test fun supportsSuffixAndClampsEndToSourceSize() {
        assertEquals(MediaByteRange(7, 9), MediaByteRange.parse("bytes=-3", 10))
        assertEquals(MediaByteRange(0, 9), MediaByteRange.parse("bytes=-99", 10))
        assertEquals(MediaByteRange(5, 9), MediaByteRange.parse("bytes=5-99", 10))
    }

    @Test fun rejectsOverflowAndMalformedOrUnsatisfiableRanges() {
        assertNull(MediaByteRange.parse("bytes=9223372036854775808-", 10))
        assertNull(MediaByteRange.parse("bytes=-9223372036854775808", 10))
        assertNull(MediaByteRange.parse("bytes=10-10", 10))
        assertNull(MediaByteRange.parse("bytes=5-3", 10))
        assertNull(MediaByteRange.parse("bytes=-0", 10))
        assertNull(MediaByteRange.parse("bytes=abc", 10))
    }

    @Test fun rejectsMultipleRangesAndEmptySources() {
        assertNull(MediaByteRange.parse("bytes=0-1,3-4", 10))
        assertNull(MediaByteRange.parse("bytes=0-", 0))
        assertNull(MediaByteRange.parse("bytes=-1", 0))
        assertNull(MediaByteRange.parse(null, 10))
    }
}
