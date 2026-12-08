package lar.app

import kotlinx.coroutines.test.runTest
import lar.app.files.sha256
import lar.app.network.HouseException
import lar.app.network.HttpHouse
import lar.app.today.Alert
import lar.app.today.TodayData
import lar.app.today.todayOf
import lar.app.update.Release
import lar.app.update.newerRelease
import lar.app.update.packRelease
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import java.io.File
import java.time.Instant
import java.time.ZoneId
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertNull

private const val SHA_DE_APK = "6d3a2ee1b9c4ac5d3fd5d9b2dc5e7b0f6f2b9d1f4a7c2e0a9b8c7d6e5f4a3b2c"

private fun json(
    code: Int,
    body: String,
) = MockResponse().setResponseCode(code).setHeader("Content-Type", "application/json").setBody(body)

private fun house(server: MockWebServer) = HttpHouse("0.14.0 (200)") { server.url("/api/v1").toString() }

class UpdateTest {
    private val release = Release(201, "0.14.0-abc", SHA_DE_APK)

    @Test
    fun `so avisa de uma versao maior que a instalada`() {
        val packed = packRelease(release)

        assertEquals(release, newerRelease(packed, 200))
        // Depois de atualizar, o aviso some mesmo sem conexão.
        assertNull(newerRelease(packed, 201))
        assertNull(newerRelease(null, 200))
        assertNull(newerRelease("lixo", 200))
    }

    // Critério 8 de docs/modulos/hoje.md.
    @Test
    fun `a versao nova e o primeiro aviso do Hoje, nos dois filtros`() {
        val now = Instant.parse("2027-06-10T12:00:00Z")
        val zone = ZoneId.of("America/Sao_Paulo")
        for (onlyMine in listOf(true, false)) {
            val today = todayOf(TodayData(userId = "u-ana", update = true), now, zone, onlyMine)
            assertEquals(listOf<Alert>(Alert.Update), today.alerts)
            assertFalse(today.empty)
        }
    }

    @Test
    fun `le a versao publicada, e nulo antes da primeira`() =
        runTest {
            MockWebServer().use { server ->
                server.enqueue(
                    json(
                        200,
                        """{"version_code":201,"version_name":"0.14.0-abc","sha256":"$SHA_DE_APK",""" +
                            """"size_bytes":10,"published_at":"2027-06-10T09:00:00-03:00"}""",
                    ),
                )
                server.enqueue(json(404, """{"error":"not_found"}"""))
                server.start()

                assertEquals(release, house(server).release("casa", "segredo"))
                assertNull(house(server).release("casa", "segredo"))
                val asked = server.takeRequest()
                assertEquals("/api/v1/app/release", asked.path)
                assertEquals("Bearer segredo", asked.getHeader("Authorization"))
            }
        }

    @Test
    fun `o 426 do sync chega como app antigo`() =
        runTest {
            MockWebServer().use { server ->
                server.enqueue(json(426, """{"error":"app_outdated"}"""))
                server.start()

                val error =
                    assertFailsWith<HouseException.Refused> {
                        house(server).transport("casa", "segredo").pull(0)
                    }

                assertEquals("app_outdated", error.code)
            }
        }

    @Test
    fun `um arquivo diferente do anunciado nao fica no celular`() =
        runTest {
            MockWebServer().use { server ->
                server.enqueue(MockResponse().setBody("apk"))
                server.enqueue(MockResponse().setBody("apk"))
                server.start()
                val target = File.createTempFile("lar", ".apk")

                val error =
                    assertFailsWith<HouseException.Refused> {
                        house(server).downloadApk("casa", "segredo", SHA_DE_APK, target)
                    }

                assertEquals("apk_mismatch", error.code)
                assertFalse(target.exists())
                house(server).downloadApk("casa", "segredo", sha256("apk".toByteArray()), target)
                assertEquals("apk", target.readText())
                target.delete()
            }
        }
}
