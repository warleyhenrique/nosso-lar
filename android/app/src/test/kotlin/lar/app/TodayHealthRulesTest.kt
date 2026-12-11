package lar.app

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import lar.app.health.clock
import lar.app.sync.LocalRow
import lar.app.tasks.draftFields
import lar.app.tasks.pack
import lar.app.tasks.unpackDraft
import lar.app.today.TodayData
import lar.app.today.doseLines
import lar.app.today.healthNotices
import lar.app.today.noticeTask
import java.io.File
import java.time.Instant
import kotlin.test.Test
import kotlin.test.assertEquals

/** Os casos de contract/fixtures/today-health.json, os mesmos da web (F2.5). */
class TodayHealthRulesTest {
    private val shared =
        Json.parseToJsonElement(File(System.getProperty("lar.todayHealth")).readText()).jsonObject
    private val now = Instant.parse(shared.getValue("now").jsonPrimitive.content)

    private fun rows(name: String): List<LocalRow> =
        shared.getValue(name).jsonArray.map { element ->
            val fields: Map<String, JsonElement> = element.jsonObject
            LocalRow((fields.getValue("id") as JsonPrimitive).content, fields - "id")
        }

    private val data =
        TodayData(
            userId = shared.getValue("userId").jsonPrimitive.content,
            users = rows("users"),
            people = rows("people"),
            tags = rows("tags"),
            medications = rows("medications"),
            doses = rows("doses"),
            vaccinations = rows("vaccinations"),
            exams = rows("exams"),
        )
    private val expected = shared.getValue("expected").jsonObject

    @Test
    fun `as doses começam na primeira em aberto ou esquecida`() {
        val wanted =
            expected.getValue("doses").jsonArray.map { line ->
                (line as JsonArray).map { it.jsonPrimitive.content }
            }
        val found = doseLines(data, now).map { listOf(clock(it.key), it.person, it.state.name.lowercase()) }
        assertEquals(wanted, found)
    }

    @Test
    fun `os avisos e o título de cada tarefa`() {
        val wanted =
            expected.getValue("notices").jsonArray.map { element ->
                val notice: JsonObject = element.jsonObject
                listOf("kind", "source", "title", "tagged").map { notice.getValue(it).jsonPrimitive.content }
            }
        val found =
            healthNotices(data, now).map { notice ->
                val task = noticeTask(data, notice, now)
                listOf(notice.kind, notice.sourceId, task.title, task.tagIds.isNotEmpty().toString())
            }
        assertEquals(wanted, found)
    }

    @Test
    fun `sem saúde no celular não há doses nem avisos`() {
        val none = TodayData(userId = data.userId, users = data.users, people = data.people)
        assertEquals(emptyList(), doseLines(none, now))
        assertEquals(emptyList(), healthNotices(none, now))
    }

    @Test
    fun `o formulário guardado não perde o aviso de origem`() {
        val draft = noticeTask(data, healthNotices(data, now).first(), now)
        assertEquals(draft.source, unpackDraft(draft.pack()).source)
    }

    @Test
    fun `a tarefa nova leva o aviso de origem e quem cria`() {
        val notice = healthNotices(data, now).first()
        val fields = draftFields(null, noticeTask(data, notice, now))
        assertEquals(JsonPrimitive(notice.kind), fields["source_kind"])
        assertEquals(JsonPrimitive(notice.sourceId), fields["source_id"])
        assertEquals(JsonPrimitive(data.people.first().id), fields["assignee_person_id"])
    }
}
