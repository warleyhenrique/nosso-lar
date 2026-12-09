package lar.app

import androidx.room.Room
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonPrimitive
import lar.app.data.LarDatabase
import lar.app.data.LocalMeta
import lar.app.data.MetaKeys
import lar.app.data.RoomSyncStore
import lar.app.data.keepRole
import lar.app.health.Contact
import lar.app.health.EmergencyFiles
import lar.app.health.cardId
import lar.app.health.contactsJson
import lar.app.health.profileId
import lar.app.health.rebuildEmergencyCopy
import lar.app.sync.EMERGENCY_CARD
import lar.app.sync.HEALTH_PROFESSIONAL
import lar.app.sync.HEALTH_PROFILE
import lar.app.sync.PERSON
import lar.app.sync.SyncEngine
import org.junit.After
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import java.time.LocalDate
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

private const val DAVI = "11111111-2222-4333-8444-555555555555"
private const val MARTA = "0f0f0f0f-0000-4000-8000-00000000aaaa"
private val TODAY = LocalDate.parse("2027-06-10")

private fun text(value: String) = JsonPrimitive(value)

/** A saúde no banco do celular: guardar, apagar no `revoke`, e a cópia da ficha sem login (ADR 0044). */
@RunWith(AndroidJUnit4::class)
class HealthRoomTest {
    private val context = InstrumentationRegistry.getInstrumentation().targetContext
    private val database = Room.inMemoryDatabaseBuilder(context, LarDatabase::class.java).build()
    private val store = RoomSyncStore(database)
    private val engine = SyncEngine(store)

    @Before
    fun clean() {
        EmergencyFiles.of(context).deleteAll()
    }

    @After
    fun close() {
        EmergencyFiles.of(context).deleteAll()
        database.close()
    }

    private fun person(
        id: String,
        name: String,
        born: String,
    ) = engine.write(id, mapOf("name" to text(name), "birth_date" to text(born)), PERSON)

    private fun card(vararg fields: Pair<String, JsonElement>) =
        engine.write(
            cardId(DAVI),
            mapOf(
                "person_id" to text(DAVI),
                "emergency_contacts" to contactsJson(listOf(Contact.Typed("Vó", "1"))),
                *fields,
            ),
            EMERGENCY_CARD,
        )

    @Test
    fun aFichaOPerfilEOProfissionalVoltamComTudo() {
        card("allergies" to text("dipirona"), "without_login" to JsonPrimitive(true))
        engine.write(
            profileId(DAVI),
            mapOf("person_id" to text(DAVI), "diet_restrictions" to text("sem lactose")),
            HEALTH_PROFILE,
        )
        engine.write(
            MARTA,
            mapOf(
                "name" to text("Dra. Marta Lima"),
                "specialty" to text("Pediatra"),
                "person_ids" to JsonArray(listOf(text(DAVI))),
            ),
            HEALTH_PROFESSIONAL,
        )

        val back = assertNotNull(store.row(EMERGENCY_CARD, cardId(DAVI)))
        assertEquals("dipirona", back.text("allergies"))
        assertEquals(JsonPrimitive(true), back.values["without_login"])
        assertEquals(contactsJson(listOf(Contact.Typed("Vó", "1"))), back.values["emergency_contacts"])
        assertTrue(back.isNew)
        assertEquals("sem lactose", store.row(HEALTH_PROFILE, profileId(DAVI))?.text("diet_restrictions"))
        assertEquals(JsonArray(listOf(text(DAVI))), store.row(HEALTH_PROFESSIONAL, MARTA)?.values?.get("person_ids"))
    }

    @Test
    fun oRevokeApagaASaudeEAFilaDela() {
        card("allergies" to text("dipirona"))
        engine.write(
            MARTA,
            mapOf("name" to text("Dra. Marta Lima"), "person_ids" to JsonArray(listOf(text(DAVI)))),
            HEALTH_PROFESSIONAL,
        )
        assertTrue(database.sync().pending(10).isNotEmpty())

        store.drop(HEALTH_PROFESSIONAL, MARTA)
        store.drop(EMERGENCY_CARD, cardId(DAVI))

        assertNull(store.row(HEALTH_PROFESSIONAL, MARTA))
        assertNull(store.row(EMERGENCY_CARD, cardId(DAVI)))
        assertTrue(database.sync().pending(10).isEmpty())
    }

    @Test
    fun virarCriancaApagaATodaASaude() {
        database.keepRole("member")
        card("allergies" to text("dipirona"))
        engine.write(
            profileId(DAVI),
            mapOf("person_id" to text(DAVI), "diet_restrictions" to text("x")),
            HEALTH_PROFILE,
        )

        database.keepRole("child")

        assertTrue(database.health().cards().isEmpty())
        assertTrue(database.health().profiles().isEmpty())
        assertTrue(database.health().professionals().isEmpty())
        assertTrue(database.sync().pending(10).isEmpty())
    }

    @Test
    fun aCopiaDaFichaSoTemACriancaComAOpcaoLigada() {
        database.sync().put(LocalMeta(MetaKeys.ROLE, "member"))
        person(DAVI, "Davi Souza", "2019-05-01")
        person("22222222-2222-4333-8444-555555555555", "Ana Souza", "1990-03-02")
        card("allergies" to text("dipirona"), "without_login" to JsonPrimitive(true))
        val files = EmergencyFiles.of(context)

        rebuildEmergencyCopy(context, database, TODAY)

        assertEquals(listOf("Davi Souza"), files.read().map { it.name })
        assertEquals("dipirona", files.read().single().allergies)
        assertTrue(files.hasAny())

        // Desligou a opção: a cópia some na hora.
        card("without_login" to JsonPrimitive(false))
        rebuildEmergencyCopy(context, database, TODAY)
        assertFalse(files.hasAny())

        // Ligou de novo; a criança que vira criança com login (papel) não guarda cópia nenhuma.
        card("without_login" to JsonPrimitive(true))
        rebuildEmergencyCopy(context, database, TODAY)
        assertTrue(files.hasAny())
        database.sync().put(LocalMeta(MetaKeys.ROLE, "child"))
        rebuildEmergencyCopy(context, database, TODAY)
        assertFalse(files.hasAny())
    }

    @Test
    fun oRevokeDaFichaTiraACriancaDaCopia() {
        database.sync().put(LocalMeta(MetaKeys.ROLE, "member"))
        person(DAVI, "Davi Souza", "2019-05-01")
        card("without_login" to JsonPrimitive(true))
        val files = EmergencyFiles.of(context)
        rebuildEmergencyCopy(context, database, TODAY)
        assertTrue(files.hasAny())

        store.drop(EMERGENCY_CARD, cardId(DAVI))
        rebuildEmergencyCopy(context, database, TODAY)

        assertFalse(files.hasAny())
    }
}
