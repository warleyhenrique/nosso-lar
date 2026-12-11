package lar.app

import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import lar.app.health.Contact
import lar.app.health.cardId
import lar.app.health.contactsJson
import lar.app.health.profileId
import lar.app.sync.DOSE
import lar.app.sync.EMERGENCY_CARD
import lar.app.sync.HEALTH_PROFESSIONAL
import lar.app.sync.HEALTH_PROFILE
import lar.app.sync.Incoming
import lar.app.sync.LocalRow
import lar.app.sync.MEDICATION
import lar.app.sync.Outcome
import lar.app.sync.Page
import lar.app.sync.PendingMutation
import lar.app.sync.SyncEngine
import lar.app.sync.SyncStore
import lar.app.sync.SyncTransport
import lar.app.sync.UPSERT
import lar.app.sync.VACCINATION
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

private const val DAVI = "11111111-2222-4333-8444-555555555555"
private const val MARTA = "0f0f0f0f-0000-4000-8000-00000000aaaa"

private class Memory : SyncStore {
    val rows = mutableMapOf<String, LocalRow>()
    val queue = mutableListOf<PendingMutation>()
    val notices = mutableListOf<String>()
    override var cursor = 0L

    override fun <T> transaction(block: () -> T): T = block()

    override fun row(
        entity: String,
        id: String,
    ) = rows[id]?.takeIf { it.entity == entity }

    override fun save(row: LocalRow) {
        rows[row.id] = row
    }

    override fun drop(
        entity: String,
        id: String,
    ) {
        rows.remove(id)
        queue.removeAll { it.entityId == id }
    }

    override fun pending(limit: Int) = queue.take(limit)

    override fun pendingFor(entityId: String) = queue.filter { it.entityId == entityId }

    override fun add(change: PendingMutation) {
        queue.add(change)
    }

    override fun remove(changeId: String) {
        queue.removeAll { it.changeId == changeId }
    }

    override fun notify(message: String) {
        notices.add(message)
    }
}

/** A casa em memória: aceita tudo, ou recusa com um motivo, e entrega o que for posto em `incoming`. */
private class HealthHouse : SyncTransport {
    val pushed = mutableListOf<PendingMutation>()
    val incoming = mutableListOf<Incoming>()
    var refuse: String? = null

    override suspend fun push(changes: List<PendingMutation>): List<Outcome> {
        pushed += changes
        return changes.map { change ->
            val reason = refuse
            if (reason == null) {
                Outcome(change.changeId, true, change.fields.keys.associateWith { 1L })
            } else {
                Outcome(change.changeId, false, reason = reason)
            }
        }
    }

    override suspend fun pull(after: Long): Page {
        val sent = incoming.toList()
        incoming.clear()
        return Page(sent, after + sent.size, false)
    }
}

private fun upsert(
    entity: String,
    id: String,
    vararg fields: Pair<String, JsonElement>,
) = Incoming(id, UPSERT, JsonObject(fields.toMap()), fields.associate { it.first to 5L }, entity)

private fun revoke(
    entity: String,
    id: String,
) = Incoming(id, "revoke", JsonObject(emptyMap()), emptyMap(), entity)

/** Cenários 6 e 7 de docs/05-sync.md, e a gravação da ficha sem rede (docs/modulos/saude.md, F2.1). */
class HealthSyncTest {
    private val store = Memory()
    private val house = HealthHouse()
    private val engine = SyncEngine(store)

    @Test
    fun `remedios - sobem na ordem gravada, e a dose de remedio apagado sai calada`() =
        runTest {
            engine.write("m1", mapOf("person_id" to text(DAVI), "name" to text("Amoxicilina")), MEDICATION)
            engine.write(null, mapOf("medication_id" to text("m1"), "status" to text("taken")), DOSE)
            engine.sync(house)
            assertEquals(listOf(MEDICATION, DOSE), house.pushed.map { it.entity })

            house.refuse = "deleted"
            engine.write(null, mapOf("medication_id" to text("m1"), "status" to text("taken")), DOSE)
            engine.sync(house)
            assertTrue(store.notices.isEmpty())
        }

    @Test
    fun `vacinas - a dose chega da casa, a aplicacao sobe e o revoke apaga`() =
        runTest {
            house.incoming +=
                upsert(
                    VACCINATION,
                    MARTA,
                    "person_id" to text(DAVI),
                    "vaccine" to text("BCG"),
                    "due_on" to text("2022-11-05"),
                )
            engine.sync(house)
            assertEquals("BCG", store.row(VACCINATION, MARTA)?.text("vaccine"))

            engine.write(MARTA, mapOf("applied_on" to text("2022-11-06")), VACCINATION)
            engine.sync(house)
            assertEquals(VACCINATION, house.pushed.single().entity)

            house.incoming += revoke(VACCINATION, MARTA)
            engine.sync(house)
            assertNull(store.row(VACCINATION, MARTA))
        }

    @Test
    fun `ganhar permissao - a saude do Davi chega no pull seguinte`() =
        runTest {
            house.incoming +=
                listOf(
                    upsert(EMERGENCY_CARD, cardId(DAVI), "person_id" to text(DAVI), "allergies" to text("dipirona")),
                    upsert(
                        HEALTH_PROFILE,
                        profileId(DAVI),
                        "person_id" to text(DAVI),
                        "diet_restrictions" to text("sem lactose"),
                    ),
                    upsert(
                        HEALTH_PROFESSIONAL,
                        MARTA,
                        "name" to text("Dra. Marta Lima"),
                        "person_ids" to JsonArray(listOf(text(DAVI))),
                    ),
                )
            engine.sync(house)

            assertEquals("dipirona", store.row(EMERGENCY_CARD, cardId(DAVI))?.text("allergies"))
            assertEquals("sem lactose", store.row(HEALTH_PROFILE, profileId(DAVI))?.text("diet_restrictions"))
            assertEquals("Dra. Marta Lima", store.row(HEALTH_PROFESSIONAL, MARTA)?.text("name"))
        }

    @Test
    fun `perder permissao - o revoke apaga perfil, profissional e a ficha`() =
        runTest {
            house.incoming +=
                listOf(
                    upsert(EMERGENCY_CARD, cardId(DAVI), "person_id" to text(DAVI)),
                    upsert(HEALTH_PROFILE, profileId(DAVI), "person_id" to text(DAVI)),
                    upsert(
                        HEALTH_PROFESSIONAL,
                        MARTA,
                        "name" to text("Dra. Marta Lima"),
                        "person_ids" to JsonArray(listOf(text(DAVI))),
                    ),
                )
            engine.sync(house)
            house.incoming +=
                listOf(
                    revoke(HEALTH_PROFILE, profileId(DAVI)),
                    revoke(HEALTH_PROFESSIONAL, MARTA),
                    revoke(EMERGENCY_CARD, cardId(DAVI)),
                )
            engine.sync(house)

            assertNull(store.row(HEALTH_PROFILE, profileId(DAVI)))
            assertNull(store.row(HEALTH_PROFESSIONAL, MARTA))
            assertNull(store.row(EMERGENCY_CARD, cardId(DAVI)))
            assertTrue(store.queue.isEmpty())
        }

    @Test
    fun `a ficha gravada sem rede entra com a pessoa e sobe com o mesmo id da casa`() =
        runTest {
            val fields =
                mapOf<String, JsonElement>(
                    "person_id" to text(DAVI),
                    "allergies" to text("dipirona"),
                    "emergency_contacts" to contactsJson(listOf(Contact.Typed("Vó Lúcia", "(11) 97777-0000"))),
                    "without_login" to JsonPrimitive(true),
                )
            val id = engine.write(cardId(DAVI), fields, EMERGENCY_CARD)

            assertEquals(cardId(DAVI), id)
            // Na hora a tela já mostra; a casa ainda não aceitou.
            assertEquals(true, store.row(EMERGENCY_CARD, id)?.isNew)
            assertEquals("dipirona", store.row(EMERGENCY_CARD, id)?.text("allergies"))

            engine.sync(house)

            val sent = house.pushed.single()
            assertEquals(EMERGENCY_CARD, sent.entity)
            assertEquals(cardId(DAVI), sent.entityId)
            assertEquals(setOf("person_id", "allergies", "emergency_contacts", "without_login"), sent.fields.keys)
            assertEquals(false, store.row(EMERGENCY_CARD, id)?.isNew)
        }

    @Test
    fun `contatos vazios e interruptor desligado seguem como lista e booleano, nunca nulos`() =
        runTest {
            engine.write(
                cardId(DAVI),
                mapOf("person_id" to text(DAVI), "without_login" to JsonPrimitive(false), "allergies" to text("x")),
                EMERGENCY_CARD,
            )
            engine.sync(house)
            val sent = house.pushed.single().fields
            assertEquals(JsonPrimitive(false), sent["without_login"])

            // Apagar os contatos que já existem manda a lista vazia.
            house.incoming +=
                upsert(
                    EMERGENCY_CARD,
                    cardId(DAVI),
                    "emergency_contacts" to contactsJson(listOf(Contact.Member("p-bruno"))),
                )
            engine.sync(house)
            engine.write(cardId(DAVI), mapOf("emergency_contacts" to JsonArray(emptyList())), EMERGENCY_CARD)
            assertEquals(JsonArray(emptyList()), store.pending(10).last().fields["emergency_contacts"])
        }

    @Test
    fun `a casa recusa o que e novo, a ficha e o profissional somem com um aviso`() =
        runTest {
            house.refuse = "forbidden"
            engine.write(cardId(DAVI), mapOf("person_id" to text(DAVI), "allergies" to text("x")), EMERGENCY_CARD)
            engine.write(
                null,
                mapOf("name" to text("Dra. Marta"), "person_ids" to JsonArray(listOf(text(DAVI)))),
                HEALTH_PROFESSIONAL,
            )
            engine.sync(house)

            assertNull(store.row(EMERGENCY_CARD, cardId(DAVI)))
            assertTrue(store.rows.values.none { it.entity == HEALTH_PROFESSIONAL })
            assertEquals(
                listOf("A ficha de emergência não entrou na casa.", "O profissional “Dra. Marta” não entrou na casa."),
                store.notices,
            )
        }
}
