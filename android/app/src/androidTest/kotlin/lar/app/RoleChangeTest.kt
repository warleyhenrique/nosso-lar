package lar.app

import androidx.room.Room
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonPrimitive
import lar.app.data.LarDatabase
import lar.app.data.LocalMeta
import lar.app.data.MetaKeys
import lar.app.data.RoomSyncStore
import lar.app.data.keepRole
import lar.app.sync.ATTACHMENT
import lar.app.sync.DOCUMENT
import lar.app.sync.KEEP_OFFLINE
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
    fun quemDeixaDeSerAdminNaoGuardaASituacaoDoServidor() {
        val dao = database.sync()
        database.keepRole("admin")
        dao.put(LocalMeta(MetaKeys.SERVER_STATUS, "[]"))
        dao.put(LocalMeta(MetaKeys.SERVER_STATUS_AT, "1"))
        dao.put(LocalMeta(MetaKeys.SERVER_BACKUP, "{}"))

        database.keepRole("member")

        assertNull(dao.meta(MetaKeys.SERVER_STATUS))
        assertNull(dao.meta(MetaKeys.SERVER_STATUS_AT))
        assertNull(dao.meta(MetaKeys.SERVER_BACKUP))
    }

    @Test
    fun virarCriancaApagaOsDocumentosEVoltarPedeACasaDeNovo() {
        val dao = database.sync()
        database.keepRole("member")
        SyncEngine(RoomSyncStore(database)).write(
            null,
            mapOf("person_ids" to JsonArray(listOf(JsonPrimitive("p-ana"))), "type_id" to JsonPrimitive("rg")),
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

    @Test
    fun apagarODocumentoLevaOsAnexosAsMarcasEAsPendencias() {
        val store = RoomSyncStore(database)
        val engine = SyncEngine(store)
        val document = engine.write(null, mapOf("person_ids" to JsonArray(listOf(JsonPrimitive("p-ana")))), DOCUMENT)
        val attachment =
            engine.write(
                null,
                mapOf("owner_id" to JsonPrimitive(document), "blob_id" to JsonPrimitive("abc")),
                ATTACHMENT,
            )
        engine.write(null, mapOf("attachment_id" to JsonPrimitive(attachment)), KEEP_OFFLINE)

        store.drop(DOCUMENT, document)

        assertTrue(database.attachments().attachments().isEmpty())
        assertTrue(database.attachments().marks().isEmpty())
        assertTrue(database.sync().pending(10).isEmpty())
    }
}
