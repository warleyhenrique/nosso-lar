package lar.app

import androidx.room.Room
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import kotlinx.serialization.json.JsonPrimitive
import lar.app.data.LarDatabase
import lar.app.data.LocalMeta
import lar.app.data.MetaKeys
import lar.app.data.RoomSyncStore
import lar.app.data.keepRole
import lar.app.sync.DOCUMENT
import lar.app.sync.SyncEngine
import org.junit.After
import org.junit.Test
import org.junit.runner.RunWith
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** A criança não vê documentos, nem os que o celular guardou quando era membro. */
@RunWith(AndroidJUnit4::class)
class RoleChangeTest {
    private val context = InstrumentationRegistry.getInstrumentation().targetContext
    private val database = Room.inMemoryDatabaseBuilder(context, LarDatabase::class.java).build()

    @After
    fun close() = database.close()

    @Test
    fun virarCriancaApagaOsDocumentosEVoltarPedeACasaDeNovo() {
        val dao = database.sync()
        database.keepRole("member")
        SyncEngine(RoomSyncStore(database)).write(
            null,
            mapOf("person_id" to JsonPrimitive("p-ana"), "type_id" to JsonPrimitive("rg")),
            DOCUMENT,
        )
        dao.put(LocalMeta(MetaKeys.CURSOR, "42"))

        database.keepRole("child")

        assertTrue(dao.documents().isEmpty())
        assertTrue(dao.pending(10).isEmpty())
        assertEquals("42", dao.meta(MetaKeys.CURSOR))

        database.keepRole("member")

        assertNull(dao.meta(MetaKeys.CURSOR))
    }
}
