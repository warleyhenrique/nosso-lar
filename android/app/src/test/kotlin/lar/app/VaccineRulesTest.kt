package lar.app

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import lar.app.health.VaccineDraft
import lar.app.health.VaccineFilter
import lar.app.health.doseChips
import lar.app.health.vaccineGroups
import lar.app.health.vaccineProblem
import lar.app.sync.LocalRow
import lar.app.ui.vaccineFields
import java.io.File
import java.time.LocalDate
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

private val TODAY: LocalDate = LocalDate.parse("2027-06-10")

private fun dose(
    id: String,
    vararg fields: Pair<String, String>,
) = LocalRow(
    id,
    mapOf("person_id" to JsonPrimitive("p"), "vaccine" to JsonPrimitive("Gripe")) +
        fields.associate { it.first to JsonPrimitive(it.second) },
)

/** Os casos de contract/fixtures/vaccines.json, os mesmos da web. */
class VaccineRulesTest {
    private val shared =
        Json.parseToJsonElement(File(System.getProperty("lar.vaccines")).readText()).jsonObject

    @Test
    fun `os selos de cada dose`() {
        val today = LocalDate.parse(shared.getValue("today").jsonPrimitive.content)
        val base = mapOf("person_id" to JsonPrimitive("p"), "vaccine" to JsonPrimitive("Gripe"))
        shared.getValue("cases").jsonArray.map { it.jsonObject }.forEach { case ->
            val main = LocalRow("a", base + case.getValue("dose").jsonObject)
            val others =
                (case["others"]?.jsonArray)
                    .orEmpty()
                    .mapIndexed { index, fields -> LocalRow("o$index", base + (fields as JsonObject)) }
            val found = doseChips(main, listOf(main) + others, today).map { it.status.name.lowercase() to it.text }
            val expected =
                case.getValue("chips").jsonArray.map {
                    val chip = it.jsonObject
                    chip.getValue("status").jsonPrimitive.content to chip.getValue("text").jsonPrimitive.content
                }
            assertEquals(expected, found, case.getValue("name").jsonPrimitive.content)
        }
    }

    private val doses =
        listOf(
            dose("d1", "vaccine" to "Dengue", "calendar_key" to "dengue-1", "due_on" to "2027-07-21"),
            dose("b", "vaccine" to "BCG", "calendar_key" to "bcg", "due_on" to "2017-07-21"),
            dose("d2", "vaccine" to "Dengue", "calendar_key" to "dengue-2", "due_on" to "2027-10-21"),
        )

    @Test
    fun `agrupa por vacina e filtra as atrasadas`() {
        assertEquals(
            listOf("BCG" to 1, "Dengue" to 2),
            vaccineGroups(doses, "p", VaccineFilter.All, TODAY).map { it.first to it.second.size },
        )
        assertEquals(listOf("BCG"), vaccineGroups(doses, "p", VaccineFilter.Late, TODAY).map { it.first })
    }

    @Test
    fun `registrar a aplicacao manda so o que mudou`() {
        val fields = vaccineFields("p", doses.first(), VaccineDraft(applied = TODAY, place = " Posto "))
        assertEquals(mapOf("applied_on" to JsonPrimitive("2027-06-10"), "place" to JsonPrimitive("Posto")), fields)
    }

    @Test
    fun `a vacina nova vai com a pessoa e sem campo vazio`() {
        val fields = vaccineFields("p", null, VaccineDraft(vaccine = "Gripe", applied = TODAY))
        assertEquals(setOf("person_id", "vaccine", "applied_on"), fields.keys)
    }

    @Test
    fun `apagar o local manda nulo`() {
        val row = dose("a", "applied_on" to "2027-06-01", "place" to "Posto")
        val fields = vaccineFields("p", row, VaccineDraft("Gripe", applied = LocalDate.parse("2027-06-01")))
        assertEquals(mapOf("place" to JsonNull), fields)
    }

    @Test
    fun `o que o formulario recusa`() {
        val ok = VaccineDraft("Gripe", applied = TODAY)
        assertNull(vaccineProblem(ok, TODAY))
        assertEquals("Diga o nome da vacina.", vaccineProblem(ok.copy(vaccine = " "), TODAY))
        assertEquals("A aplicação não pode ser no futuro.", vaccineProblem(ok.copy(applied = TODAY.plusDays(1)), TODAY))
        assertEquals(
            "A próxima dose tem de ser depois da aplicação.",
            vaccineProblem(ok.copy(next = TODAY), TODAY),
        )
    }
}
