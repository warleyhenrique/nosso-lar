package lar.app

import kotlinx.coroutines.test.runTest
import lar.app.files.Opening
import lar.app.network.HouseException
import lar.app.network.HttpHouse
import lar.app.push.PushAddress
import lar.app.today.adminText
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertNull

private const val ID = "01890000-0000-7000-8000-000000000001"

class HttpHouseTest {
    @Test
    fun `le os avisos do servidor, mesmo um que este app nao conhece`() =
        runTest {
            MockWebServer().use { server ->
                server.enqueue(
                    MockResponse()
                        .setHeader("Content-Type", "application/json")
                        .setBody(
                            """{"alerts":[{"kind":"disk_high","pct":82},""" +
                                """{"kind":"backup_stale","since":"2027-06-08T03:07:00-03:00"},{"kind":"novo"}],""" +
                                // Um campo que este app não conhece não quebra a leitura.
                                """"campo_novo":1,"backup":{"finished_at":"2027-06-10T06:07:12.000Z","ok":true,""" +
                                """"b2_ok":true,"b2_size_bytes":3221225472,"disk_used_pct":41,"outro":true}}""",
                        ),
                )
                server.start()
                val house = HttpHouse("0.13.0 (7)") { server.url("/api/v1").toString() }

                val report = house.serverStatus("casa", "segredo")

                assertEquals(
                    listOf("Disco do servidor em 82%", "O backup não roda desde 08/06"),
                    report.alerts.mapNotNull(::adminText),
                )
                assertEquals(3_221_225_472, report.backup?.b2SizeBytes)
                assertEquals(41, report.backup?.diskUsedPct)
                assertEquals("/api/v1/server/status", server.takeRequest().path)
            }
        }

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

    @Test
    fun `envia a foto como bytes e trata a que nao existe`() =
        runTest {
            MockWebServer().use { server ->
                server.enqueue(MockResponse().setResponseCode(404))
                server.enqueue(MockResponse().setResponseCode(201))
                server.enqueue(MockResponse().setResponseCode(404))
                server.start()
                val house = HttpHouse("0.9.0 (10)") { server.url("/api/v1").toString() }
                val blobs = house.blobs("casa", "segredo")

                assertFalse(blobs.exists("abc"))
                blobs.upload("abc", "foto".toByteArray())
                assertNull(blobs.download("abc"))

                assertEquals("HEAD", server.takeRequest().method)
                val put = server.takeRequest()
                assertEquals("PUT", put.method)
                assertEquals("/api/v1/blobs/abc", put.path)
                assertEquals("Bearer segredo", put.getHeader("Authorization"))
                assertEquals("foto", put.body.readUtf8())
            }
        }

    @Test
    fun `pula o que um servidor mais novo mandar no sync`() =
        runTest {
            fun change(
                entity: String,
                op: String,
            ) = """{"seq":1,"entity":"$entity","entity_id":"$ID","op":"$op","fields":{},"versions":{}}"""
            val changes = listOf(change("novidade", "upsert"), change("person", "outra"), change("person", "upsert"))
            val tail = """"next_cursor":3,"has_more":false,"server_time":"2026-12-05T10:00:00Z""""
            val body = """{"changes":[${changes.joinToString(",")}],$tail}"""
            MockWebServer().use { server ->
                server.enqueue(
                    MockResponse()
                        .setHeader("Content-Type", "application/json")
                        .setBody(body),
                )
                server.start()
                val house = HttpHouse("0.9.0 (10)") { server.url("/api/v1").toString() }

                val page = house.transport("casa", "segredo").pull(0)

                assertEquals(listOf("person"), page.changes.map { it.entity })
                assertEquals(3L, page.nextCursor)
            }
        }

    @Test
    fun `o arquivo sai pelo anexo e o historico vai em JSON`() =
        runTest {
            MockWebServer().use { server ->
                server.enqueue(MockResponse().setBody("pdf"))
                server.enqueue(MockResponse().setResponseCode(404))
                server.enqueue(
                    MockResponse()
                        .setHeader("Content-Type", "application/json")
                        .setBody("""{"results":[{"id":"$ID","status":"rejected"}]}"""),
                )
                server.start()
                val files = HttpHouse("0.11.0 (7)") { server.url("/api/v1").toString() }.attachments("casa", "segredo")

                assertEquals("pdf", files.file(ID, previous = false, keepOffline = true)?.decodeToString())
                assertNull(files.thumb(ID, previous = true))
                val done = files.send(listOf(Opening(ID, ID, "current", "2027-06-10T10:00:00Z")))

                assertEquals(listOf(ID), done)
                assertEquals(
                    "/api/v1/attachments/$ID/file?version=current&purpose=keep_offline",
                    server.takeRequest().path,
                )
                assertEquals("/api/v1/attachments/$ID/thumb?version=previous", server.takeRequest().path)
                val sent = server.takeRequest()
                assertEquals("/api/v1/access-log", sent.path)
                assertEquals("Bearer segredo", sent.getHeader("Authorization"))
            }
        }
}
