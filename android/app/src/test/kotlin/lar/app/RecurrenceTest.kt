package lar.app

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import lar.app.agenda.Span
import lar.app.agenda.agendaEvent
import lar.app.agenda.agendaException
import lar.app.agenda.expand
import lar.app.sync.EVENT
import lar.app.sync.EVENT_EXCEPTION
import lar.app.sync.LocalRow
import lar.app.tasks.Split
import lar.app.tasks.birthdaysBetween
import lar.app.tasks.jumpDate
import lar.app.tasks.occurrences
import lar.app.tasks.parseRecurrence
import lar.app.tasks.splitRule
import lar.app.tasks.toJson
import java.io.File
import java.time.Instant
import java.time.LocalDate
import kotlin.test.Test
import kotlin.test.assertEquals

/** Os casos de contract/fixtures/recurrence.json, os mesmos da web. */
class RecurrenceTest {
    private val cases = Json.parseToJsonElement(File(System.getProperty("lar.recurrence")).readText()).jsonObject

    private fun list(name: String) = cases.getValue(name).jsonArray.map { it.jsonObject }

    private fun JsonObject.text(field: String) = getValue(field).jsonPrimitive.content

    private fun JsonObject.date(field: String) = LocalDate.parse(text(field))

    private fun JsonObject.rule() = parseRecurrence(getValue("rule"))!!

    @Test
    fun `as datas de cada regra`() {
        list("occurrences").forEach { case ->
            val expected = case.getValue("dates").jsonArray.map { LocalDate.parse(it.jsonPrimitive.content) }
            val ends = (case["ends"] as? JsonPrimitive)?.contentOrNull == "true"
            val found = occurrences(case.rule(), case.date("base")).take(expected.size + if (ends) 1 else 0).toList()
            assertEquals(expected, found, case.text("name"))
        }
    }

    @Test
    fun `o salto do prazo quando a regra muda`() {
        list("jumps").forEach { case ->
            val expected =
                case
                    .getValue("date")
                    .jsonPrimitive.contentOrNull
                    ?.let(LocalDate::parse)
            val found = jumpDate(case.rule(), case.date("from"), case.date("today"))
            assertEquals(expected, found, case.text("name"))
        }
    }

    @Test
    fun `as ocorrencias de um evento, com as excecoes`() {
        list("expansions").forEach { case ->
            val event = row(case.getValue("event").jsonObject, EVENT).agendaEvent()!!
            val exceptions =
                case.getValue("exceptions").jsonArray.map { row(it.jsonObject, EVENT_EXCEPTION).agendaException()!! }
            val found = expand(event, exceptions, case.date("from"), case.date("to"))
            val expected =
                case.getValue("instances").jsonArray.map { it.jsonObject }.map {
                    val span =
                        if (event.allDay) {
                            Span.Days(it.date("start"), it.date("end"))
                        } else {
                            Span.Hours(Instant.parse(it.text("start")), Instant.parse(it.text("end")))
                        }
                    Triple(it.date("date"), span, it.text("title"))
                }
            assertEquals(expected, found.map { Triple(it.date, it.span, it.title) }, case.text("name"))
        }
    }

    @Test
    fun `os aniversarios de cada intervalo`() {
        list("birthdays").forEach { case ->
            val expected =
                case
                    .getValue("dates")
                    .jsonArray
                    .map { it.jsonObject }
                    .map { it.date("date") to it.text("age").toInt() }
            val found = birthdaysBetween(case.date("birth_date"), case.date("from"), case.date("to"))
            assertEquals(expected, found, case.text("name"))
        }
    }

    @Test
    fun `este e os proximos divide a regra`() {
        list("splits").forEach { case ->
            val expected =
                if ("result" in case) {
                    if (case.getValue("result").jsonPrimitive.contentOrNull == "all") Split.All else Split.Blocked
                } else {
                    Split.Two(
                        parseRecurrence(case.getValue("before"))!!,
                        parseRecurrence(case.getValue("after"))!!,
                    )
                }
            assertEquals(expected, splitRule(case.rule(), case.date("base"), case.date("date")), case.text("name"))
        }
    }

    private fun row(
        fields: JsonObject,
        entity: String,
    ) = LocalRow(fields.text("id"), fields.filterKeys { it != "id" }, entity = entity)

    @Test
    fun `a regra vai e volta no formato da casa`() {
        list("occurrences").forEach { case ->
            assertEquals(case.getValue("rule"), case.rule().toJson())
        }
    }
}
