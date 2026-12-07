package lar.app

import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import lar.app.agenda.Operation
import lar.app.agenda.agendaEvent
import lar.app.agenda.perform
import lar.app.agenda.tagFields
import lar.app.sync.EVENT
import lar.app.sync.EVENT_EXCEPTION
import lar.app.sync.Incoming
import lar.app.sync.SyncEngine
import lar.app.sync.TAG
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertTrue

private fun text(vararg values: Pair<String, String>) =
    values.associate { (field, value) -> field to JsonPrimitive(value) }

private val SWIM =
    text(
        "title" to "Natação",
        "starts_at" to "2027-06-09T20:00:00.000Z",
        "ends_at" to "2027-06-09T21:00:00.000Z",
    )

class AgendaSyncTest {
    private val store = Store()
    private val engine = SyncEngine(store)

    @Test
    fun `o evento da casa chega pelo pull`() =
        runTest {
            val versions = SWIM.keys.associateWith { 1L }

            engine.sync(House(changes = listOf(Incoming("e", "upsert", JsonObject(SWIM), versions, EVENT))))

            assertNotNull(store.rows.getValue("e").agendaEvent())
        }

    @Test
    fun `cenario 16 - a segunda mudanca da mesma data some com aviso`() =
        runTest {
            val fields = text("event_id" to "e", "occurrence_date" to "2027-06-11", "title" to "Livre")
            engine.write(null, fields, EVENT_EXCEPTION)

            engine.sync(House(reason = "invalid"))

            assertTrue(store.rows.isEmpty())
            assertEquals(
                listOf("A mudança de um dia do evento não entrou: outra mudança desse dia chegou antes."),
                store.notices,
            )
        }

    @Test
    fun `cenario 18 - etiqueta criada aqui vai para a fila, e a repetida avisa`() =
        runTest {
            engine.write(null, tagFields("Natação", "pastel-sky"), TAG)
            assertEquals(
                JsonPrimitive("natação"),
                store.queue
                    .single()
                    .fields["name"],
            )

            engine.sync(House(reason = "invalid"))

            assertTrue(store.rows.isEmpty())
            assertEquals(1, store.notices.size)
        }

    @Test
    fun `mudar o horario leva o par e se e de dia todo`() =
        runTest {
            val id = engine.write(null, SWIM + ("all_day" to JsonPrimitive(false)), EVENT)
            engine.sync(House())

            val later = JsonPrimitive("2027-06-09T21:30:00.000Z")
            engine.write(
                id,
                SWIM + mapOf("all_day" to JsonPrimitive(false), "ends_at" to later),
                EVENT,
            )

            assertEquals(
                setOf("all_day", "starts_at", "ends_at"),
                store.queue
                    .single()
                    .fields.keys,
            )
        }

    @Test
    fun `este e os proximos entra na fila na ordem, com o id do evento novo`() {
        val exception = text("occurrence_date" to "2027-06-23", "event_id" to "new")

        perform(
            store,
            engine,
            listOf(
                Operation(EVENT, null, SWIM),
                Operation(EVENT_EXCEPTION, null, exception),
                Operation(EVENT, "antigo", mapOf("recurrence" to JsonNull)),
            ),
        )

        val (event, moved) = store.queue
        assertEquals(JsonPrimitive(event.entityId), moved.fields["event_id"])
    }
}
