package lar.app

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import lar.app.agenda.wire
import lar.app.reminders.ALL_DAY_EVE
import lar.app.reminders.ALL_DAY_MORNING
import lar.app.reminders.ReminderData
import lar.app.reminders.eventLead
import lar.app.reminders.eventRecipients
import lar.app.reminders.firingsOf
import lar.app.reminders.taskLead
import lar.app.reminders.taskRecipients
import lar.app.sync.LocalRow
import java.io.File
import java.time.Instant
import java.time.ZoneId
import kotlin.test.Test
import kotlin.test.assertEquals

/** Uma linha local como ela chega da casa. */
internal fun localRow(
    id: String,
    vararg values: Pair<String, JsonElement>,
): LocalRow = LocalRow(id, mapOf(*values))

internal fun text(value: String) = JsonPrimitive(value)

internal fun texts(vararg values: String) = JsonArray(values.map(::JsonPrimitive))

/** Os casos de contract/fixtures/reminders.json, os mesmos da web. */
class ReminderRulesTest {
    private val cases =
        Json
            .parseToJsonElement(File(System.getProperty("lar.reminders")).readText())
            .jsonObject
            .getValue("cases")
            .jsonArray
            .map { it.jsonObject }

    private fun JsonObject.text(field: String) = (get(field) as? JsonPrimitive)?.contentOrNull

    private fun row(
        id: String,
        fields: JsonObject,
        vararg more: Pair<String, JsonElement>,
    ) = LocalRow(id, fields + mapOf(*more))

    private fun rows(
        case: JsonObject,
        name: String,
        link: String,
        id: String,
    ) = (case[name] as? JsonArray)
        .orEmpty()
        .mapIndexed { index, fields -> row("$name-$index", fields.jsonObject, link to text(id)) }

    @Test
    fun `quando cada lembrete toca`() {
        cases.forEach { case ->
            val reminder = row("r", case.getValue("reminder").jsonObject, "linked_id" to text("item"))
            val data =
                ReminderData(
                    reminders = listOf(reminder),
                    events = listOfNotNull((case["event"] as? JsonObject)?.let { row("item", it) }),
                    exceptions = rows(case, "exceptions", "event_id", "item"),
                    tasks = listOfNotNull((case["task"] as? JsonObject)?.let { row("item", it) }),
                    completions = rows(case, "completions", "task_id", "item"),
                    documents = listOfNotNull((case["document"] as? JsonObject)?.let { row("item", it) }),
                    vaccinations =
                        (case["vaccinations"] as? JsonArray).orEmpty().mapIndexed { index, fields ->
                            row(if (index == 0) "item" else "v$index", fields.jsonObject, "person_id" to text("p-ana"))
                        },
                    medications = listOfNotNull((case["medication"] as? JsonObject)?.let { row("item", it) }),
                    documentTypes =
                        (case["types"] as? JsonArray).orEmpty().map { type ->
                            val fields = type.jsonObject
                            row(fields.getValue("id").jsonPrimitive.content, fields)
                        },
                )
            val found =
                firingsOf(
                    reminder,
                    data,
                    Instant.parse(case.text("from")),
                    Instant.parse(case.text("to")),
                    ZoneId.of(case.text("zone") ?: "America/Sao_Paulo"),
                ).map { wire(it.key) to wire(it.at) }
            val expected =
                case.getValue("expected").jsonArray.map {
                    val one = it.jsonObject
                    one.getValue("key").jsonPrimitive.content to one.getValue("at").jsonPrimitive.content
                }
            assertEquals(expected, found, case.text("name"))
        }
    }

    @Test
    fun `o aviso se ajusta quando o item muda de tipo`() {
        assertEquals(ALL_DAY_MORNING, eventLead(30, allDay = true))
        assertEquals(ALL_DAY_EVE, eventLead(2880, allDay = true))
        assertEquals(0, eventLead(ALL_DAY_MORNING, allDay = false))
        assertEquals(1440, eventLead(ALL_DAY_EVE, allDay = false))
        assertEquals(0, taskLead(30))
        assertEquals(1440, taskLead(2880))
    }

    private val users =
        listOf("ana", "bruno").map {
            localRow("u-$it", "person_id" to text("p-$it"), "active" to JsonPrimitive(true))
        }
    private val people =
        listOf(
            localRow("p-ana"),
            localRow("p-clara", "guardian_user_ids" to texts("u-ana", "u-bruno")),
        )

    @Test
    fun `agenda criterio 4 - avisa quem criou e os participantes`() {
        assertEquals(listOf("u-ana", "u-bruno"), eventRecipients("u-ana", listOf("p-ana", "p-bruno"), users))
    }

    @Test
    fun `tarefas criterio 4 - avisa quem faz`() {
        assertEquals(listOf("u-ana"), taskRecipients("u-ana", "p-ana", null, people, emptyList(), users))
    }

    @Test
    fun `tarefas criterio 5 - sem login, avisa os responsaveis`() {
        assertEquals(
            listOf("u-ana", "u-bruno"),
            taskRecipients("u-ana", "p-clara", null, people, emptyList(), users),
        )
    }
}
