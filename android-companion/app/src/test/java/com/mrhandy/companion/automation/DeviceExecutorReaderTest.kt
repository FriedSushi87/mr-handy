package com.mrhandy.companion.automation

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Test
import java.io.ByteArrayInputStream

class DeviceExecutorReaderTest {

  @Test
  fun readBoundedBytes_returnsFullContentWhenUnderLimit() {
    val payload = "Hello Mr. Handy on Android 8+!".toByteArray(Charsets.UTF_8)
    val result = DeviceExecutor.readBoundedBytes(ByteArrayInputStream(payload), 48 * 1024)
    assertArrayEquals(payload, result)
  }

  @Test
  fun readBoundedBytes_truncatesCleanlyAtLimit() {
    val payload = ByteArray(64 * 1024) { (it % 127).toByte() }
    val limit = 48 * 1024
    val result = DeviceExecutor.readBoundedBytes(ByteArrayInputStream(payload), limit)
    assertEquals(limit, result.size)
    assertArrayEquals(payload.copyOfRange(0, limit), result)
  }
}
