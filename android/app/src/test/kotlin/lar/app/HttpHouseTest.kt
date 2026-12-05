package lar.app

import kotlinx.coroutines.test.runTest
import lar.app.network.HouseException
import lar.app.network.HttpHouse
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith

class HttpHouseTest {
    @Test
    fun `manda o token e os cabecalhos, e le o erro do contrato`() =
        runTest {
            MockWebServer().use { server ->
                server.enqueue(
                    MockResponse()
                        .setResponseCode(401)
                        .setHeader("Content-Type", "application/json")
                        .setBody("""{"error":"device_revoked"}"""),
                )
                server.start()
                val house = HttpHouse("0.4.0 (7)") { server.url("/api/v1").toString() }

                val error = assertFailsWith<HouseException.Refused> { house.checkDevice("casa", "segredo") }

                assertEquals("device_revoked", error.code)
                val sent = server.takeRequest()
                assertEquals("/api/v1/devices/current", sent.path)
                assertEquals("Bearer segredo", sent.getHeader("Authorization"))
                assertEquals("lar", sent.getHeader("X-Requested-With"))
                assertEquals("0.4.0 (7)", sent.getHeader("X-Lar-App-Version"))
            }
        }
}
