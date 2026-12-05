package lar.api

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import lar.api.client.SyncApi
import lar.api.model.SyncChangeOut
import lar.api.model.SyncEntity
import lar.api.model.SyncPushRequest
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import java.util.UUID
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse

class SyncApiTest {
    private val changeId = UUID.fromString("019c0000-0000-7000-8000-000000000001")
    private val personId = UUID.fromString("019c0000-0000-7000-8000-000000000002")

    @Test
    fun `campo apagado vai como null e campo nao mudado nao vai`() {
        MockWebServer().use { server ->
            server.enqueue(
                MockResponse().setHeader("Content-Type", "application/json").setBody(
                    """{"results":[{"change_id":"$changeId","status":"accepted","versions":{"nickname":48213}}]}""",
                ),
            )
            server.start()
            val change =
                SyncChangeOut(
                    changeId = changeId,
                    entity = SyncEntity.person,
                    entityId = personId,
                    op = SyncChangeOut.Op.upsert,
                    fields = JsonObject(mapOf("nickname" to JsonNull, "lives_here" to JsonPrimitive(false))),
                    baseVersions = JsonObject(mapOf("nickname" to JsonPrimitive(12L))),
                )

            val response =
                SyncApi(basePath = server.url("/api/v1").toString())
                    .pushChanges(SyncPushRequest(changes = listOf(change)))

            val sent = Json.parseToJsonElement(server.takeRequest().body.readUtf8()).jsonObject
            val first = sent.getValue("changes").jsonArray[0]
            val fields = first.jsonObject["fields"]!!.jsonObject
            assertEquals(JsonNull, fields["nickname"])
            assertEquals(JsonPrimitive(false), fields["lives_here"])
            assertFalse("name" in fields)
            assertEquals(JsonPrimitive(48213L), response.results[0].versions?.get("nickname"))
        }
    }

    @Test
    fun `le uma pagina do pull com campo apagado`() {
        val body =
            """{"changes":[{"seq":48213,"entity":"person","entity_id":"$personId","op":"upsert",""" +
                """"fields":{"phone":null,"name":"Helena Prado"},"versions":{"phone":48213,"name":3}}],""" +
                """"next_cursor":48213,"has_more":false,"server_time":"2027-06-10T09:00:00Z"}"""
        MockWebServer().use { server ->
            server.enqueue(MockResponse().setHeader("Content-Type", "application/json").setBody(body))
            server.start()

            val page = SyncApi(basePath = server.url("/api/v1").toString()).pullChanges(after = 0, limit = 500)

            assertEquals("/api/v1/sync/changes?after=0&limit=500", server.takeRequest().path)
            assertEquals(JsonNull, page.changes[0].fields["phone"])
            assertEquals(48213L, page.nextCursor)
        }
    }
}
