package lar.app

import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import lar.app.data.AndroidStore
import lar.app.data.LarDatabase
import lar.app.security.KeystorePinHasher
import lar.app.security.VAULT_ALIAS
import lar.app.security.VaultData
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
    fun verificadorDoPinRepeteComAMesmaChave() {
        val hasher = KeystorePinHasher()
        val pin = "123456".encodeToByteArray()
        assertContentEquals(hasher.hash(pin), hasher.hash(pin))
        assertEquals(32, hasher.hash(pin).size)
    }
}
