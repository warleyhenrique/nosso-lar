package lar.app

import kotlinx.coroutines.test.runTest
import lar.app.network.HouseException
import lar.app.network.HttpHouse
import lar.app.push.PushAddress
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith

private const val ID = "01890000-0000-7000-8000-000000000001"

class HttpHouseTest {
    @Test
    fun `manda e apaga o endereco de push`() =
        runTest {
            MockWebServer().use { server ->
                server.enqueue(MockResponse().setResponseCode(204))
                server.enqueue(MockResponse().setResponseCode(204))
                server.start()
                val push = HttpHouse("0.6.0 (7)") { server.url("/api/v1").toString() }.push("casa", "segredo")

                push.register(PushAddress("https://push.casa/upana", "chave", "auth"))
                push.unregister()

                val put = server.takeRequest()
                assertEquals("PUT", put.method)
                assertEquals("/api/v1/devices/current/push", put.path)
                assertEquals("Bearer segredo", put.getHeader("Authorization"))
                assertEquals(
                    """{"endpoint":"https://push.casa/upana","key":"chave","auth":"auth"}""",
                    put.body.readUtf8(),
                )
                assertEquals("DELETE", server.takeRequest().method)
            }
        }

    @Test
    fun `muda o usuario mandando so o que mudou`() =
        runTest {
            MockWebServer().use { server ->
                server.enqueue(
                    MockResponse()
                        .setHeader("Content-Type", "application/json")
                        .setBody("""{"id":"$ID","person_id":"$ID","active":false}"""),
                )
                server.start()
                val house = HttpHouse("0.8.0 (9)") { server.url("/api/v1").toString() }

                house.updateUser("casa", "segredo", ID, active = false)

                val sent = server.takeRequest()
                assertEquals("PATCH", sent.method)
                assertEquals("/api/v1/users/$ID", sent.path)
                assertEquals("""{"active":false}""", sent.body.readUtf8())
            }
        }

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
