package com.winoid.desktop

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class WirelessDebugEndpointPolicyTest {
    @Test fun acceptsCurrentDeviceAndPreviouslySelectedHostOnly() {
        val local = setOf("127.0.0.1", "192.168.1.8")
        val paired = setOf("192.168.1.20")
        assertTrue(WirelessDebugEndpointPolicy.isAllowed("192.168.1.8", paired, local))
        assertTrue(WirelessDebugEndpointPolicy.isAllowed("192.168.1.20", paired, local))
        assertFalse(WirelessDebugEndpointPolicy.isAllowed("192.168.1.21", paired, local))
        assertFalse(WirelessDebugEndpointPolicy.isAllowed("10.0.0.8", paired, local))
    }
    @Test fun recognizesEquivalentIpv6Addresses() {
        assertTrue(WirelessDebugEndpointPolicy.isAllowed("::1", emptySet(), setOf("0:0:0:0:0:0:0:1")))
        assertTrue(WirelessDebugEndpointPolicy.isAllowed("fd00::10", setOf("fd00:0:0:0:0:0:0:10"), emptySet()))
        assertFalse(WirelessDebugEndpointPolicy.isAllowed("fd00::11", setOf("fd00::10"), emptySet()))
    }
    @Test fun resolvedHostAddressListsAreFilteredDeduplicatedAndPreferLocalIpv4() {
        val selected = WirelessDebugEndpointPolicy.allowedAddresses(
            listOf("192.168.1.21", "fd00::10", "fe80::10", "192.168.1.20", "192.168.1.8", "::1", "192.168.1.8", "0.0.0.0", "224.0.0.251")
                .map(java.net.InetAddress::getByName),
            setOf("fd00::10", "fe80::10", "192.168.1.20", "0.0.0.0", "224.0.0.251"), setOf("192.168.1.8", "::1"))
        assertEquals(listOf("192.168.1.8", WirelessDebugEndpointPolicy.normalize("::1"), "192.168.1.20", WirelessDebugEndpointPolicy.normalize("fd00::10")), selected)
    }
    @Test fun rejectsEveryUnselectedAddressInMultiAddressAdvertisement() {
        assertTrue(WirelessDebugEndpointPolicy.allowedAddresses(
            listOf("192.168.1.21", "fd00::11").map(java.net.InetAddress::getByName),
            setOf("192.168.1.20"), setOf("192.168.1.8")).isEmpty())
    }
    @Test fun failedCachedEndpointCannotHideNewPortOnTheSameDevice() {
        val host = "192.168.1.8"
        val addresses = listOf(java.net.InetAddress.getByName(host))
        val failed = setOf(WirelessDebugDiscovery.Endpoint(host, 37001))
        assertTrue(WirelessDebugEndpointPolicy.allowedEndpoints(
            addresses, 37001, emptySet(), setOf(host), failed).isEmpty())
        assertEquals(listOf(WirelessDebugDiscovery.Endpoint(host, 39002)),
            WirelessDebugEndpointPolicy.allowedEndpoints(addresses, 39002, emptySet(), setOf(host), failed))
    }
    @Test fun excludesEquivalentIpv6EndpointWithoutDroppingAnotherAddressAtTheSamePort() {
        val addresses = listOf("::1", "192.168.1.8", "192.168.1.21").map(java.net.InetAddress::getByName)
        val local = setOf("::1", "192.168.1.8")
        val failed = setOf(WirelessDebugDiscovery.Endpoint("0:0:0:0:0:0:0:1", 37001))
        assertEquals(listOf(WirelessDebugDiscovery.Endpoint("192.168.1.8", 37001)),
            WirelessDebugEndpointPolicy.allowedEndpoints(addresses, 37001, emptySet(), local, failed))
    }
    @Test fun validatesLiteralEndpointWithoutDnsOrCommandInterpolation() {
        WirelessDebugBridge.validateEndpoint("192.168.1.8", 38477)
        WirelessDebugBridge.validateEndpoint("::1", 38477)
        for ((host, port) in listOf("example.com" to 38477, "192.168.1.8;id" to 38477,
            "192.168.1.999" to 38477, "192.168.1.8" to 0, "192.168.1.8" to 65536)) {
            try { WirelessDebugBridge.validateEndpoint(host, port); throw AssertionError("Accepted invalid endpoint") }
            catch (_: IllegalArgumentException) { }
        }
    }
}
