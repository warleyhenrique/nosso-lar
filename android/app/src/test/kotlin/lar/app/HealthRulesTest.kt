package lar.app

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import lar.app.health.CardDraft
import lar.app.health.Contact
import lar.app.health.ProfessionalDraft
import lar.app.health.cardDraftOf
import lar.app.health.cardFields
import lar.app.health.cardId
import lar.app.health.cardProblem
import lar.app.health.contactsFromJson
import lar.app.health.contactsJson
import lar.app.health.contactsOf
import lar.app.health.hasNoOneInCharge
import lar.app.health.isChildAge
import lar.app.health.professionalFields
import lar.app.health.professionalProblem
import lar.app.health.professionalsOf
import lar.app.health.professionalsToLink
import lar.app.health.profileFields
import lar.app.health.profileId
import lar.app.health.seesHealth
import lar.app.health.withoutLoginAllowed
import lar.app.people.idList
import lar.app.sync.LocalRow
import java.time.LocalDate
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

private fun row(
    id: String,
    vararg values: Pair<String, JsonElement>,
) = LocalRow(id, values.toMap())

private fun text(value: String) = JsonPrimitive(value)

private val TODAY = LocalDate.parse("2027-06-10")
private val ANA = row("p-ana", "name" to text("Ana Souza"), "birth_date" to text("1990-03-02"))
private val DAVI =
    row(
        "p-davi",
        "name" to text("Davi Souza"),
        "birth_date" to text("2019-05-01"),
        "guardian_user_ids" to idList(listOf("u-ana", "u-bruno")),
    )
private val HELENA = row("p-helena", "name" to text("Helena"), "birth_date" to text("1950-01-01"))
private val USERS =
    listOf(
        row("u-ana", "person_id" to text("p-ana"), "role" to text("admin"), "active" to JsonPrimitive(true)),
        row("u-bruno", "person_id" to text("p-bruno"), "role" to text("member"), "active" to JsonPrimitive(true)),
    )

class HealthRulesTest {
    @Test
    fun `o id da ficha e do perfil e o mesmo que a casa calcula`() {
        // Valores tirados de `healthId` em server/src/permissions/health.ts.
        val person = "11111111-2222-4333-8444-555555555555"
        assertEquals("97cafacd-bc46-59df-9131-6247b8b6feee", cardId(person))
        assertEquals("da641689-1e3f-597a-b57e-5336d84f22f3", profileId(person))
        // Maiúscula ou minúscula, é a mesma pessoa.
        assertEquals(cardId(person), cardId(person.uppercase()))
    }

    @Test
    fun `crianca e menor de 18 hoje, e sem nascimento nao e crianca`() {
        assertTrue(isChildAge("2009-06-11", TODAY))
        // No dia em que faz 18 anos, deixa de ser.
        assertFalse(isChildAge("2009-06-10", TODAY))
        assertFalse(isChildAge(null, TODAY))
        assertFalse(isChildAge("data torta", TODAY))
    }

    @Test
    fun `ficha sem login so para crianca sem usuario adulto`() {
        assertTrue(withoutLoginAllowed(DAVI, USERS, TODAY))
        assertFalse(withoutLoginAllowed(ANA, USERS, TODAY))
        // Fez 18 anos.
        assertFalse(withoutLoginAllowed(DAVI, USERS, LocalDate.parse("2037-05-01")))
        // Ganhou acesso de membro: a regra vale de novo no celular do admin.
        val withLogin = USERS + row("u-davi", "person_id" to text("p-davi"), "role" to text("member"))
        assertFalse(withoutLoginAllowed(DAVI, withLogin, TODAY))
        // No celular de quem nao e admin o papel nao chega: a casa decide.
        val hidden = USERS + row("u-davi", "person_id" to text("p-davi"))
        assertTrue(withoutLoginAllowed(DAVI, hidden, TODAY))
    }

    @Test
    fun `quem ve a saude de quem`() {
        assertTrue(seesHealth("admin", "u-ana", USERS, ANA))
        assertTrue(seesHealth("admin", "u-ana", USERS, DAVI))
        assertTrue(seesHealth("member", "u-bruno", USERS, DAVI))
        // Bruno não vê a saúde da Ana: só a ficha.
        assertFalse(seesHealth("member", "u-bruno", USERS, ANA))
        assertFalse(seesHealth("child", "u-davi", USERS, DAVI))
        assertFalse(seesHealth(null, null, USERS, DAVI))
    }

    @Test
    fun `pessoa sem dono nem responsavel`() {
        val people = listOf(ANA, DAVI, HELENA)
        assertTrue(hasNoOneInCharge(HELENA, people, USERS))
        assertFalse(hasNoOneInCharge(DAVI, people, USERS))
        assertFalse(hasNoOneInCharge(ANA, people, USERS))
    }

    @Test
    fun `contatos guardam pessoa ou nome e telefone, ate 5`() {
        val contacts = listOf(Contact.Member("p-bruno"), Contact.Typed("Vó Lúcia", "(11) 99999-0000"))
        val card = row("c", "emergency_contacts" to contactsJson(contacts))
        assertEquals(contacts, contactsOf(card))
        assertEquals(contacts, contactsFromJson(contactsJson(contacts).toString()))
        assertEquals(emptyList(), contactsOf(null))
        assertNull(cardProblem(CardDraft(contacts = contacts)))
        val six = (1..6).map { Contact.Typed("Contato $it", "1$it") }
        assertEquals("Até 5 contatos de emergência.", cardProblem(CardDraft(contacts = six)))
        assertNotNull(cardProblem(CardDraft(contacts = listOf(Contact.Typed("Sem fone", " ")))))
    }

    @Test
    fun `salvar a ficha manda so o que mudou, e nunca nulo nos campos obrigatorios`() {
        val before = CardDraft()
        val draft = CardDraft(bloodType = "O+", allergies = " dipirona ", withoutLogin = true)
        val fields = cardFields("p-davi", before, draft)
        assertEquals(
            mapOf<String, JsonElement>(
                "blood_type" to text("O+"),
                "allergies" to text("dipirona"),
                "without_login" to JsonPrimitive(true),
                "person_id" to text("p-davi"),
            ),
            fields,
        )
        // Sem mudança, nada é gravado (nem a ficha vazia).
        assertEquals(emptyMap(), cardFields("p-davi", before, before))
        // Apagar o texto manda nulo; apagar os contatos manda a lista vazia, não nulo.
        val full = CardDraft(allergies = "x", contacts = listOf(Contact.Member("p-bruno")), withoutLogin = true)
        val cleared = cardFields("p-davi", full, CardDraft())
        assertEquals(JsonNull, cleared["allergies"])
        assertEquals(JsonArray(emptyList()), cleared["emergency_contacts"])
        assertEquals(JsonPrimitive(false), cleared["without_login"])
    }

    @Test
    fun `o formulario parte do que a ficha tem`() {
        val card =
            row(
                "c",
                "blood_type" to text("A-"),
                "allergies" to text("amendoim"),
                "insurance_document_id" to text("d-plano"),
                "without_login" to JsonPrimitive(true),
                "emergency_contacts" to contactsJson(listOf(Contact.Member("p-bruno"))),
            )
        val draft = cardDraftOf(card)
        assertEquals("A-", draft.bloodType)
        assertEquals("amendoim", draft.allergies)
        assertEquals("d-plano", draft.insuranceDocumentId)
        assertTrue(draft.withoutLogin)
        assertEquals(CardDraft(), cardDraftOf(null))
    }

    @Test
    fun `restricoes alimentares so gravam quando mudam`() {
        assertEquals(emptyMap(), profileFields("p-davi", "sem lactose", " sem lactose "))
        assertEquals(
            mapOf<String, JsonElement>("diet_restrictions" to JsonNull, "person_id" to text("p-davi")),
            profileFields("p-davi", "sem lactose", ""),
        )
    }

    @Test
    fun `profissional precisa de nome e de uma pessoa, e so manda o que mudou`() {
        assertEquals("Escreva o nome do profissional.", professionalProblem(ProfessionalDraft(personIds = listOf("p"))))
        assertEquals("Escolha ao menos uma pessoa.", professionalProblem(ProfessionalDraft(name = "Marta")))
        val marta = ProfessionalDraft("Dra. Marta Lima", "Pediatra", "", "", listOf("p-davi"))
        val created = professionalFields(null, marta)
        assertEquals(setOf("name", "specialty", "person_ids"), created.keys)
        val edited =
            professionalFields(marta, marta.copy(phone = "(11) 3000-0000", personIds = listOf("p-davi", "p-clara")))
        assertEquals(setOf("phone", "person_ids"), edited.keys)
        assertEquals(emptyMap(), professionalFields(marta, marta))
    }

    @Test
    fun `os profissionais da pessoa e quem ainda da para ligar a ela`() {
        val marta =
            row(
                "m",
                "name" to text("Dra. Marta Lima"),
                "specialty" to text("Pediatra"),
                "person_ids" to idList(listOf("p-davi", "p-clara")),
            )
        val joao =
            row(
                "j",
                "name" to text("Dr. João"),
                "specialty" to text("Dentista"),
                "person_ids" to idList(listOf("p-ana")),
            )
        val all = listOf(joao, marta)
        assertEquals(listOf("m"), professionalsOf("p-davi", all).map { it.id })
        assertEquals(listOf("j"), professionalsToLink("p-davi", all, "").map { it.id })
        assertEquals(listOf("j"), professionalsToLink("p-davi", all, "dent").map { it.id })
        assertEquals(emptyList(), professionalsToLink("p-davi", all, "pediatra"))
        // Os JSON do objeto de contato também fecham o ciclo.
        assertEquals(
            JsonObject(mapOf("person_id" to text("p-bruno"))),
            contactsJson(listOf(Contact.Member("p-bruno")))[0],
        )
    }
}
