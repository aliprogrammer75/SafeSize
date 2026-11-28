package com.example.data

import java.io.File
import org.junit.Assert.*
import org.junit.Test
import kotlinx.serialization.json.*
import java.util.Base64

class LegacyJournalArchiveTest {
    @Test fun writesEncryptedFixtureForBrowser() {
        val rows = listOf(
            Trade(id=17,symbol="BTCUSDT",isLong=true,riskPercent=2,totalPositionSize=123.45,entrySteps=3,executedSteps=2,canceledSteps=1,leverage=5,lockedMargin=24.69,timestamp=1700000000000L,isClosed=true,pnl=-7.125,psychologicalReason="یادداشت آزمایشی",closedTimestamp=1700000060000L,strategy="MTR",signalSource="آزمایش"),
            Trade(id=18,symbol="ETHUSDT",isLong=false,riskPercent=1,totalPositionSize=50.0,entrySteps=1,leverage=2,lockedMargin=25.0,timestamp=1700000100000L)
        )
        val password = "QA-only-عبارت-2026".toCharArray()
        val archive = LegacyJournalArchive.encrypt(rows,password,1700000200000L)
        val obj=Json.parseToJsonElement(archive).jsonObject
        assertEquals("SafeSize-Legacy-Journal-v1",obj.getValue("format").jsonPrimitive.content)
        assertEquals(600000,obj.getValue("iterations").jsonPrimitive.int)
        assertFalse(archive.contains("BTCUSDT"))
        assertFalse(archive.contains("یادداشت آزمایشی"))
        assertEquals(16,Base64.getDecoder().decode(obj.getValue("salt").jsonPrimitive.content).size)
        assertEquals(12,Base64.getDecoder().decode(obj.getValue("iv").jsonPrimitive.content).size)
        val path=System.getProperty("safesize.legacy.fixture") ?: error("Fixture path missing")
        File(path).apply { parentFile.mkdirs(); writeText(archive) }
        password.fill('\u0000')
    }
    @Test fun rejectsShortPasswordAndDuplicateIds() {
        try { LegacyJournalArchive.encrypt(emptyList(),"short".toCharArray()); fail("Accepted short password") } catch (_: IllegalArgumentException) {}
        val row=Trade(id=1,symbol="BTCUSDT",isLong=true,riskPercent=1,totalPositionSize=10.0,entrySteps=1,leverage=1,lockedMargin=10.0)
        try { LegacyJournalArchive.encrypt(listOf(row,row),"QA-only-long-password".toCharArray()); fail("Accepted duplicate IDs") } catch (_: IllegalArgumentException) {}
    }
}
