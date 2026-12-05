package lar.app

import androidx.sqlite.db.SupportSQLiteDatabase
import androidx.sqlite.db.SupportSQLiteOpenHelper
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import kotlinx.serialization.json.JsonPrimitive
import lar.app.data.AndroidStore
import lar.app.data.LarDatabase
import lar.app.data.RoomSyncStore
import lar.app.security.KeystorePinHasher
import lar.app.security.VAULT_ALIAS
import lar.app.security.VaultData
import lar.app.sync.SyncEngine
import net.zetetic.database.sqlcipher.SupportOpenHelperFactory
import org.junit.After
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File
import java.security.KeyStore
import java.util.Base64
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertFails
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** Keystore e SQLCipher de verdade: só rodam num Android. */
@RunWith(AndroidJUnit4::class)
class LocalSecurityTest {
    private val context = InstrumentationRegistry.getInstrumentation().targetContext
    private val store = AndroidStore(context)
    private val vaultFile = File(context.noBackupFilesDir, "lar.vault")

    private val data =
        VaultData(
            host = "lar.exemplo.br",
            homeName = "Casa Souza",
            deviceId = "019c0000-0000-7000-8000-0000000000a1",
            userName = "Ana",
            token = "token-secreto-do-celular",
            databaseKey = Base64.getEncoder().encodeToString(ByteArray(32) { it.toByte() }),
        )

    @After
    fun clean() = store.wipe()

    @Test
    fun cofreVaiCifradoParaODisco() {
        store.save(data)
        assertFalse(vaultFile.readBytes().decodeToString().contains(data.token))
        assertEquals(data, AndroidStore(context).load())
    }

    @Test
    fun bancoFicaCifradoEChaveErradaNaoAbre() {
        store.openDatabase(data)
        val header =
            context
                .getDatabasePath(LarDatabase.NAME)
                .readBytes()
                .copyOf(15)
                .decodeToString()
        assertFalse(header.startsWith("SQLite format 3"))
        assertFails { LarDatabase.open(context, ByteArray(32) { 9 }) }
    }

    @Test
    fun apagarNaoDeixaArquivoNemChave() {
        store.save(data)
        store.openDatabase(data)
        store.wipe()
        assertFalse(vaultFile.exists())
        assertFalse(context.getDatabasePath(LarDatabase.NAME).exists())
        assertFalse(KeyStore.getInstance("AndroidKeyStore").apply { load(null) }.containsAlias(VAULT_ALIAS))
        assertNull(store.load())
    }

    @Test
    fun apagarPreservaOBancoDoWorkManagerEAMarcaDeDesconectado() {
        val work = File(context.noBackupFilesDir, "androidx.work.workdb").apply { createNewFile() }
        store.markRevoked()
        store.wipe()
        assertTrue(work.exists())
        assertTrue(store.wasRevoked())
        store.clearRevoked()
        assertFalse(store.wasRevoked())
    }

    @Test
    fun migraOBancoDaVersao1SemPerderDados() {
        System.loadLibrary("sqlcipher")
        val key = Base64.getDecoder().decode(data.databaseKey)
        context.deleteDatabase(LarDatabase.NAME)
        // O banco como a F0.4 o criava (schemas/lar.app.data.LarDatabase/1.json).
        val version1 =
            object : SupportSQLiteOpenHelper.Callback(1) {
                override fun onCreate(db: SupportSQLiteDatabase) {
                    db.execSQL(
                        "CREATE TABLE local_meta (`key` TEXT NOT NULL, `value` TEXT NOT NULL, PRIMARY KEY(`key`))",
                    )
                    db.execSQL("CREATE TABLE room_master_table (id INTEGER PRIMARY KEY,identity_hash TEXT)")
                    db.execSQL("INSERT INTO room_master_table VALUES(42, '447ab5c7efaf64d49e8d0925efef9a03')")
                    db.execSQL("INSERT INTO local_meta VALUES('sync.cursor', '7')")
                }

                override fun onUpgrade(
                    db: SupportSQLiteDatabase,
                    oldVersion: Int,
                    newVersion: Int,
                ) = Unit
            }
        val helper =
            SupportOpenHelperFactory(key.copyOf()).create(
                SupportSQLiteOpenHelper.Configuration
                    .builder(context)
                    .name(LarDatabase.NAME)
                    .callback(version1)
                    .build(),
            )
        helper.writableDatabase
        helper.close()

        // O Room confere o esquema ao abrir: uma migração errada lança aqui.
        val database = LarDatabase.open(context, key)
        try {
            val sync = RoomSyncStore(database)
            // As migrações para as versões 4 e 5 zeram o cursor, para o sync trazer fotos e listas.
            assertEquals(0, sync.cursor)
            val engine = SyncEngine(sync)
            val id = engine.write(null, mapOf("name" to JsonPrimitive("Helena Prado")))
            assertEquals("Helena Prado", sync.row("person", id)?.text("name"))
            assertEquals(listOf(id), sync.pending(10).map { it.entityId })
        } finally {
            database.close()
        }
    }

    @Test
    fun verificadorDoPinRepeteComAMesmaChave() {
        val hasher = KeystorePinHasher()
        val pin = "123456".encodeToByteArray()
        assertContentEquals(hasher.hash(pin), hasher.hash(pin))
        assertEquals(32, hasher.hash(pin).size)
    }
}
