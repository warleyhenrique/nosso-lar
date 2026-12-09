package lar.app

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonPrimitive
import lar.app.data.documentPeopleJson
import lar.app.documents.DocumentDraft
import lar.app.documents.Expiry
import lar.app.documents.ExpiryTone
import lar.app.documents.byPerson
import lar.app.documents.documentDraftOf
import lar.app.documents.documentFields
import lar.app.documents.documentName
import lar.app.documents.documentPeople
import lar.app.documents.documentProblem
import lar.app.documents.expiring
import lar.app.documents.expiryOf
import lar.app.documents.matches
import lar.app.documents.peopleText
import lar.app.documents.seesAccessLog
import lar.app.documents.shortNumber
import lar.app.documents.typeFields
import lar.app.documents.typeProblem
import lar.app.reminders.ReminderData
import lar.app.reminders.listing
import lar.app.reminders.plan
import lar.app.sync.LocalRow
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

private val TODAY = LocalDate.parse("2027-06-10")
private val HOME = ZoneId.of("America/Sao_Paulo")

private val types =
    listOf(
        localRow(
            "cnh",
            "name" to text("CNH"),
            "notice_days" to JsonPrimitive(60),
            "builtin" to JsonPrimitive(true),
        ),
        localRow("rg", "name" to text("RG"), "notice_days" to JsonPrimitive(30)),
    )

private val license =
    localRow(
        "d-cnh",
        "person_ids" to texts("p-ana"),
        "type_id" to text("cnh"),
        "number" to text("123.456.789-00"),
        "expires_on" to text("2027-07-20"),
    )

class DocumentRulesTest {
    @Test
    fun `criterio 3 - a CNH aparece em Vencendo com 40 dias`() {
        assertEquals(Expiry(ExpiryTone.Soon, "vence em 40 dias"), expiryOf(license, types, TODAY))
        assertEquals(listOf(license), expiring(listOf(license), types, TODAY))
    }

    @Test
    fun `o chip segue a validade`() {
        fun chip(today: String) = expiryOf(license, types, LocalDate.parse(today))?.text
        assertEquals("válido", chip("2027-05-20"))
        assertEquals("vence em 60 dias", chip("2027-05-21"))
        assertEquals("vence amanhã", chip("2027-07-19"))
        assertEquals("vence hoje", chip("2027-07-20"))
        assertEquals("vencido", chip("2027-07-21"))
        assertNull(expiryOf(localRow("d", "type_id" to text("rg")), types, TODAY))
    }

    @Test
    fun `sem titulo mostra o tipo`() {
        assertEquals("CNH", documentName(license, types))
        assertEquals(
            "CNH antiga",
            documentName(license.copy(values = license.values + ("title" to text("CNH antiga"))), types),
        )
    }

    @Test
    fun `busca por tipo e por numero, com ou sem pontos`() {
        assertEquals(true, matches(license, types, "cnh"))
        assertEquals(true, matches(license, types, "12345678900"))
        assertEquals(true, matches(license, types, "789-00"))
        assertEquals(false, matches(license, types, "passaporte"))
        assertEquals("final 9-00", shortNumber("123.456.789-00"))
    }

    @Test
    fun `so vai o que mudou no formulario`() {
        val before = documentDraftOf(license)
        assertEquals(emptyMap(), documentFields(before, before))
        assertEquals(
            mapOf("number" to JsonNull, "notice_days" to JsonPrimitive(90)),
            documentFields(before, before.copy(number = " ", notice = "90")),
        )
        assertEquals(
            setOf("person_ids", "type_id"),
            documentFields(null, DocumentDraft(personIds = listOf("p-ana"), typeId = "rg")).keys,
        )
    }

    @Test
    fun `o que falta no documento e no tipo`() {
        assertEquals("Escolha de quem é.", documentProblem(DocumentDraft()))
        assertEquals("Escolha o tipo.", documentProblem(DocumentDraft(personIds = listOf("p"))))
        assertEquals(
            "A antecedência vai de 1 a 365 dias.",
            documentProblem(DocumentDraft(personIds = listOf("p"), typeId = "rg", notice = "0")),
        )
        assertEquals("Já existe um tipo com esse nome.", typeProblem(types, null, " cnh ", "30"))
        assertNull(typeProblem(types, "cnh", "CNH", "45"))
        assertEquals(setOf("notice_days"), typeFields(types[0], "CNH", "45").keys)
        assertEquals(setOf("name", "notice_days"), typeFields(null, "Contrato", "30").keys)
    }

    private val warning =
        localRow(
            "r",
            "origin" to text("expiry"),
            "linked_id" to text("d-cnh"),
            "recipient_user_ids" to texts("u-ana"),
        )
    private val data =
        ReminderData(
            reminders = listOf(warning),
            people = listOf(localRow("p-ana", "name" to text("Ana Souza"))),
            documents = listOf(license),
            documentTypes = types,
        )

    @Test
    fun `o aviso de documento dividido diz de quem e`() {
        val shared = license.copy(values = license.values + ("person_ids" to texts("p-ana", "p-bruno")))
        val both =
            data.copy(
                documents = listOf(shared),
                people = data.people + localRow("p-bruno", "name" to text("Bruno Souza")),
            )
        val from = Instant.parse("2027-05-21T00:00:00Z")
        val to = Instant.parse("2027-05-22T00:00:00Z")
        val firings = plan(both, "u-ana", from, to, HOME, birthdays = false)
        assertEquals(listOf("CNH de Ana e Bruno vence em 60 dias"), firings.map { it.title })
    }

    @Test
    fun `criterio 2 - avisa a Ana as 09h, 60 dias antes`() {
        val from = Instant.parse("2027-05-21T00:00:00Z")
        val to = Instant.parse("2027-05-22T00:00:00Z")
        val firings = plan(data, "u-ana", from, to, HOME, birthdays = false)
        assertEquals(listOf("CNH de Ana vence em 60 dias"), firings.map { it.title })
        assertEquals(Instant.parse("2027-05-21T12:00:00Z"), firings.single().at)
        assertEquals(emptyList(), plan(data, "u-bruno", from, to, HOME, birthdays = false))
    }

    @Test
    fun `cenario 30 - mudar a validade sem rede muda o aviso na hora`() {
        val renewed = license.copy(values = license.values + ("expires_on" to text("2027-09-20")))
        val firings =
            plan(
                data.copy(documents = listOf(renewed)),
                "u-ana",
                Instant.parse("2027-05-01T00:00:00Z"),
                Instant.parse("2027-08-01T00:00:00Z"),
                HOME,
                birthdays = false,
            )
        assertEquals(listOf(Instant.parse("2027-07-22T12:00:00Z")), firings.map { it.at })
    }

    @Test
    fun `o aviso pausado continua na tela`() {
        val paused = warning.copy(values = warning.values + ("active" to JsonPrimitive(false)))
        val shown =
            listing(
                data.copy(reminders = listOf(paused)),
                "u-ana",
                Instant.parse("2027-06-10T15:00:00Z"),
                HOME,
                true,
                false,
            )
        assertEquals(listOf(paused), shown.paused)
    }
}

class AccessLogRuleTest {
    private fun row(
        id: String,
        vararg values: Pair<String, JsonElement>,
    ) = LocalRow(id, mapOf(*values))

    private val users = listOf(row("u-bruno", "person_id" to JsonPrimitive("p-bruno")))
    private val child = row("p-lia", "guardian_user_ids" to JsonArray(listOf(JsonPrimitive("u-bruno"))))

    @Test
    fun `quem abriu aparece para o admin, uma das pessoas e quem responde por alguma`() {
        assertTrue(seesAccessLog("admin", "u-ana", users, listOf(row("p-ana"))))
        assertTrue(seesAccessLog("member", "u-bruno", users, listOf(row("p-bruno"))))
        assertTrue(seesAccessLog("member", "u-bruno", users, listOf(child)))
        assertFalse(seesAccessLog("member", "u-bruno", users, listOf(row("p-ana"))))
        assertFalse(seesAccessLog("child", "u-bruno", users, listOf(row("p-bruno"))))
        // Documento dividido: basta ser uma das pessoas ou responsável por uma delas.
        assertTrue(seesAccessLog("member", "u-bruno", users, listOf(row("p-ana"), row("p-bruno"))))
        assertTrue(seesAccessLog("member", "u-bruno", users, listOf(row("p-ana"), child)))
        assertFalse(seesAccessLog("member", "u-bruno", users, listOf(row("p-ana"), row("p-clara"))))
    }

    @Test
    fun `os nomes juntos - um, dois e tres`() {
        assertEquals("Ana", peopleText(listOf("Ana")))
        assertEquals("Ana e Bruno", peopleText(listOf("Ana", "Bruno")))
        assertEquals("Ana, Bruno e Clara", peopleText(listOf("Ana", "Bruno", "Clara")))
    }

    @Test
    fun `o documento dividido aparece no grupo de cada pessoa`() {
        val ana = row("p-ana", "name" to text("Ana"))
        val bruno = row("p-bruno", "name" to text("Bruno"))
        val shared = license.copy(values = license.values + ("person_ids" to texts("p-ana", "p-bruno")))
        val groups = byPerson(listOf(shared, row("d-rg", "person_ids" to texts("p-bruno"))), listOf(bruno, ana), types)
        assertEquals(listOf("p-ana", "p-bruno"), groups.map { it.first.id })
        assertEquals(listOf("d-cnh"), groups[0].second.map { it.id })
        assertEquals(listOf("d-cnh", "d-rg"), groups[1].second.map { it.id })
        assertEquals(listOf("p-ana", "p-bruno"), documentPeople(shared, listOf(bruno, ana)).map { it.id })
    }

    @Test
    fun `a lista de pessoas vai como lista, e so quando mudou`() {
        val before = documentDraftOf(license)
        assertEquals(listOf("p-ana"), before.personIds)
        assertEquals(emptyMap(), documentFields(before, before.copy(personIds = listOf("p-ana"))))
        assertEquals(
            mapOf("person_ids" to JsonArray(listOf(JsonPrimitive("p-ana"), JsonPrimitive("p-bruno")))),
            documentFields(before, before.copy(personIds = listOf("p-ana", "p-bruno"))),
        )
    }

    @Test
    fun `a coluna antiga com um id solto e lida como lista de um`() {
        assertEquals("[\"p-ana\"]", documentPeopleJson("p-ana"))
        assertEquals("[\"p-ana\",\"p-bruno\"]", documentPeopleJson("[\"p-ana\",\"p-bruno\"]"))
        assertEquals("[]", documentPeopleJson(""))
    }
}
