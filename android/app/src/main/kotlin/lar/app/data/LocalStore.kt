package lar.app.data

import android.annotation.SuppressLint
import android.content.Context
import android.util.Log
import lar.app.files.Photos
import lar.app.push.PushKeys
import lar.app.push.PushSetup
import lar.app.reminders.AlarmCenter
import lar.app.security.KeystoreCipher
import lar.app.security.Vault
import lar.app.security.VaultData
import lar.app.security.deleteKeys
import lar.app.sync.SyncScheduler
import org.unifiedpush.android.connector.UnifiedPush
import java.io.File
import java.util.Base64

private const val REVOKED_MARK = "lar.revoked"

interface LocalStore {
    fun load(): VaultData?

    fun save(data: VaultData)

    fun openDatabase(data: VaultData)

    /** Apaga o banco, os arquivos e as chaves (ADR 0028). */
    fun wipe()

    /** Marca que a casa desconectou o celular, para a tela explicar quando for aberta. */
    fun markRevoked() = Unit

    fun wasRevoked(): Boolean = false

    fun clearRevoked() = Unit

    /** A casa não tem o endereço de push: se o celular tem um, manda de novo. */
    fun houseHasNoPush() = Unit
}

/** Um cofre e um banco só por processo, divididos entre a tela e o sync em segundo plano. */
object Local {
    @SuppressLint("StaticFieldLeak") // Só guarda o contexto da aplicação.
    private var instance: AndroidStore? = null

    @Synchronized
    fun store(context: Context): AndroidStore =
        instance ?: AndroidStore(context.applicationContext).also { instance = it }
}

class AndroidStore(
    private val context: Context,
) : LocalStore {
    private val vault = Vault(File(context.noBackupFilesDir, "lar.vault"), KeystoreCipher())
    private val revokedMark = File(context.noBackupFilesDir, REVOKED_MARK)
    private var opened: LarDatabase? = null

    /** Cofre ausente ou que não abre: apaga o que sobrou, para nada ficar pela metade. */
    override fun load(): VaultData? = peek().also { if (it == null) wipe() }

    /** Lê o cofre sem apagar nada. */
    fun peek(): VaultData? =
        runCatching { vault.read() }
            // Só o tipo do erro: a mensagem pode trazer um trecho do cofre, com o token.
            .onFailure { Log.e("NossoLar", "cofre ilegível: ${it.javaClass.name}") }
            .getOrNull()

    override fun save(data: VaultData) = vault.write(data)

    override fun openDatabase(data: VaultData) {
        database(data)
    }

    @Synchronized
    fun database(data: VaultData): LarDatabase =
        opened ?: LarDatabase.open(context, Base64.getDecoder().decode(data.databaseKey)).also { opened = it }

    /** Cofre e banco numa operação só, para um apagamento não passar no meio. */
    @Synchronized
    fun openPaired(): Pair<VaultData, LarDatabase>? = peek()?.let { it to database(it) }

    /** O banco, se já foi aberto. */
    @Synchronized
    fun current(): LarDatabase? = opened

    @Synchronized
    override fun wipe() {
        // Quem sai da casa para de receber push. O conector não guarda nada nas pastas apagadas abaixo.
        runCatching { UnifiedPush.unregister(context) }
            .onFailure { Log.e("NossoLar", "push falhou: ${it.javaClass.name}") }
        // Nada da família fica tocando nem na tela.
        runCatching { AlarmCenter.stop(context) }
            .onFailure { Log.e("NossoLar", "alarmes: ${it.javaClass.name}") }
        opened?.close()
        opened = null
        context.deleteDatabase(LarDatabase.NAME)
        listOf(context.filesDir, context.noBackupFilesDir, context.cacheDir).forEach { directory ->
            directory
                .listFiles()
                // O banco do WorkManager mora aqui e não guarda dado da família.
                ?.filterNot { it.name.startsWith("androidx.work") || it.name == REVOKED_MARK }
                ?.forEach { it.deleteRecursively() }
        }
        deleteKeys()
        Photos.forget()
    }

    override fun houseHasNoPush() =
        PushSetup.onPaired(context) { meta ->
            if (meta.read(PushKeys.ADDRESS) != null) {
                meta.write(PushKeys.SENT, null)
                SyncScheduler.afterWrite(context)
            }
        }

    override fun markRevoked() {
        revokedMark.createNewFile()
    }

    override fun wasRevoked(): Boolean = revokedMark.exists()

    override fun clearRevoked() {
        revokedMark.delete()
    }
}
