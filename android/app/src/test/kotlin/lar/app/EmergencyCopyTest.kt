package lar.app

import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonPrimitive
import lar.app.health.Contact
import lar.app.health.EmergencyCopy
import lar.app.health.EmergencyOpening
import lar.app.health.contactsJson
import lar.app.health.emergencyCopyEntries
import lar.app.security.SecretCipher
import lar.app.sync.LocalRow
import java.io.File
import java.nio.file.Files
import java.time.LocalDate
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

private val TODAY = LocalDate.parse("2027-06-10")

private fun row(
    id: String,
    vararg values: Pair<String, JsonElement>,
) = LocalRow(id, values.toMap())

private fun text(value: String) = JsonPrimitive(value)

private val PHOTO = "jpeg do davi".toByteArray()

private val PEOPLE =
    listOf(
        row(
            "p-davi",
            "name" to text("Davi Souza"),
            "birth_date" to text("2019-05-01"),
            "photo_sha256" to text("sha-davi"),
        ),
        row("p-clara", "name" to text("Clara Souza"), "birth_date" to text("2017-02-03")),
        row("p-teen", "name" to text("Caio Souza"), "birth_date" to text("2009-06-10")),
        row(
            "p-bruno",
            "name" to text("Bruno Souza"),
            "birth_date" to text("1988-08-08"),
            "phone" to text("(11) 98888-0000"),
        ),
        row("p-ana", "name" to text("Ana Souza"), "birth_date" to text("1990-03-02")),
    )

private fun card(
    person: String,
    withoutLogin: Boolean,
    vararg more: Pair<String, JsonElement>,
) = row("card-$person", "person_id" to text(person), "without_login" to JsonPrimitive(withoutLogin), *more)

private val DOCUMENTS =
    listOf(row("d-plano", "title" to text("Plano Saúde Mais"), "number" to text("0099 8877")))

/** O arquivo cifrado vai embaralhado: ler o texto cru não pode achar a ficha. */
private val SHIFT =
    object : SecretCipher {
        override fun encrypt(plain: ByteArray) = plain.map { (it + 1).toByte() }.toByteArray()

        override fun decrypt(data: ByteArray) = data.map { (it - 1).toByte() }.toByteArray()
    }

class EmergencyCopyTest {
    private val directory: File = Files.createTempDirectory("ficha").toFile()
    private val copy = EmergencyCopy(File(directory, "lar.emergency"), File(directory, "lar.emergency.outbox"), SHIFT)

    private fun entries(
        cards: List<LocalRow>,
        users: List<LocalRow> = emptyList(),
        today: LocalDate = TODAY,
    ) = emergencyCopyEntries(PEOPLE, users, cards, DOCUMENTS, today) { if (it == "sha-davi") PHOTO else null }

    @Test
    fun `so entra crianca com a opcao ligada`() {
        val cards =
            listOf(
                card("p-davi", true),
                // Desligada para a Clara: o atalho não a mostra.
                card("p-clara", false),
                // Adulto não tem ficha sem login, nem se o campo vier ligado.
                card("p-ana", true),
                card("p-bruno", true),
            )
        assertEquals(listOf("p-davi"), entries(cards).map { it.personId })
    }

    @Test
    fun `o app confere a idade de novo, no dia em que a crianca faz 18 anos`() {
        val cards = listOf(card("p-teen", true))
        assertEquals(listOf("p-teen"), entries(cards, today = LocalDate.parse("2027-06-09")).map { it.personId })
        assertEquals(emptyList(), entries(cards, today = LocalDate.parse("2027-06-10")))
    }

    @Test
    fun `quem ja tem usuario adulto sai da copia`() {
        val users = listOf(row("u-davi", "person_id" to text("p-davi"), "role" to text("member")))
        assertEquals(emptyList(), entries(listOf(card("p-davi", true)), users))
    }

    @Test
    fun `a copia traz so os campos da ficha, com plano e contatos resolvidos`() {
        val davi =
            card(
                "p-davi",
                true,
                "blood_type" to text("O+"),
                "allergies" to text("dipirona"),
                "conditions" to text("asma"),
                "insurance_document_id" to text("d-plano"),
                "emergency_contacts" to
                    contactsJson(listOf(Contact.Member("p-bruno"), Contact.Typed("Vó Lúcia", "(11) 97777-0000"))),
            )
        val entry = entries(listOf(davi)).single()
        assertEquals("Davi Souza", entry.name)
        assertEquals("2019-05-01", entry.birthDate)
        assertEquals("O+", entry.bloodType)
        assertEquals("dipirona", entry.allergies)
        assertEquals("asma", entry.conditions)
        assertEquals("Plano Saúde Mais", entry.insuranceName)
        assertEquals("0099 8877", entry.insuranceNumber)
        assertEquals(
            listOf("Bruno Souza" to "(11) 98888-0000", "Vó Lúcia" to "(11) 97777-0000"),
            entry.contacts.map {
                it.name to
                    it.phone
            },
        )
        assertTrue(PHOTO.contentEquals(entry.photoBytes()))
    }

    @Test
    fun `plano sem titulo vira Plano de saude, e sem plano nao ha nome`() {
        val plain = listOf(row("d-plano", "number" to text("123")))
        val davi = card("p-davi", true, "insurance_document_id" to text("d-plano"))
        val entry = emergencyCopyEntries(PEOPLE, emptyList(), listOf(davi), plain, TODAY) { null }.single()
        assertEquals("Plano de saúde", entry.insuranceName)
        assertNull(entries(listOf(card("p-davi", true))).single().insuranceName)
    }

    @Test
    fun `o arquivo e cifrado, e nada alem da ficha vai para ele`() {
        val davi = card("p-davi", true, "allergies" to text("dipirona"), "diet_restrictions" to text("sem lactose"))
        copy.write(entries(listOf(davi)))
        val raw = File(directory, "lar.emergency").readBytes().decodeToString()
        assertFalse("dipirona" in raw)
        assertFalse("lactose" in raw)
        val back = copy.read().single()
        assertEquals("dipirona", back.allergies)
        assertTrue(copy.hasAny())
    }

    @Test
    fun `refeita inteira: desligar, perder a pessoa ou ficar sem ninguem apaga o arquivo`() {
        copy.write(entries(listOf(card("p-davi", true), card("p-clara", true))))
        assertEquals(listOf("p-clara", "p-davi"), copy.read().map { it.personId })
        // Desligou a Clara: só o Davi sobra.
        copy.write(entries(listOf(card("p-davi", true), card("p-clara", false))))
        assertEquals(listOf("p-davi"), copy.read().map { it.personId })
        // Revoke do Davi: sem ninguém, o arquivo some e o atalho some junto.
        copy.write(entries(emptyList()))
        assertFalse(File(directory, "lar.emergency").exists())
        assertFalse(copy.hasAny())
        assertEquals(emptyList(), copy.read())
    }

    @Test
    fun `as aberturas esperam na caixa de saida e saem so as respondidas`() {
        val first = EmergencyOpening("a", "p-davi", "2027-06-10T12:00:00Z")
        val second = EmergencyOpening("b", "p-davi", "2027-06-10T12:05:00Z")
        copy.addOpening(first)
        copy.addOpening(second)
        assertEquals(listOf(first, second), copy.openings())
        // Uma abertura nova, anotada durante o envio, não se perde.
        val third = EmergencyOpening("c", "p-clara", "2027-06-10T12:06:00Z")
        copy.addOpening(third)
        copy.removeOpenings(setOf("a", "b"))
        assertEquals(listOf(third), copy.openings())
        copy.removeOpenings(setOf("c"))
        assertEquals(emptyList(), copy.openings())
        assertFalse(File(directory, "lar.emergency.outbox").exists())
    }

    @Test
    fun `desligar a opcao nao perde as aberturas que ainda nao subiram, mas sair da conta apaga tudo`() {
        copy.write(entries(listOf(card("p-davi", true))))
        copy.addOpening(EmergencyOpening("a", "p-davi", "2027-06-10T12:00:00Z"))
        copy.write(emptyList())
        assertEquals(1, copy.openings().size)
        copy.write(entries(listOf(card("p-davi", true))))
        copy.deleteAll()
        assertFalse(copy.hasAny())
        assertEquals(emptyList(), copy.openings())
        assertEquals(emptyList(), directory.listFiles().orEmpty().toList())
    }

    @Test
    fun `arquivo estragado le como vazio, sem derrubar a tela de PIN`() {
        File(directory, "lar.emergency").writeBytes(byteArrayOf(1, 2, 3))
        assertEquals(emptyList(), copy.read())
        assertFalse(copy.hasAny())
    }
}
