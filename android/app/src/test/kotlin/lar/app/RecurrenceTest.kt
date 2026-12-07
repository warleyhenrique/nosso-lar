package lar.app

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import lar.app.tasks.jumpDate
import lar.app.tasks.occurrences
import lar.app.tasks.parseRecurrence
import lar.app.tasks.toJson
import java.io.File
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
    fun `a regra vai e volta no formato da casa`() {
        list("occurrences").forEach { case ->
            assertEquals(case.getValue("rule"), case.rule().toJson())
        }
    }
}
