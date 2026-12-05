package lar.app.data

import android.content.Context
import android.util.Log
import lar.app.security.KeystoreCipher
import lar.app.security.Vault
import lar.app.security.VaultData
import lar.app.security.deleteKeys
import java.io.File
import java.util.Base64

interface LocalStore {
    fun load(): VaultData?

    fun save(data: VaultData)

    fun openDatabase(data: VaultData)

    /** Apaga o banco, os arquivos e as chaves (ADR 0028). */
    fun wipe()
}

class AndroidStore(
    private val context: Context,
) : LocalStore {
    private val vault = Vault(File(context.noBackupFilesDir, "lar.vault"), KeystoreCipher())
    private var database: LarDatabase? = null

    /** Cofre ausente ou que não abre: apaga o que sobrou, para nada ficar pela metade. */
    override fun load(): VaultData? =
        runCatching { vault.read() }
            // Só o tipo do erro: a mensagem pode trazer um trecho do cofre, com o token.
            .onFailure { Log.e("NossoLar", "cofre ilegível: ${it.javaClass.name}") }
            .getOrNull()
            .also { if (it == null) wipe() }

    override fun save(data: VaultData) = vault.write(data)

    @Synchronized
    override fun openDatabase(data: VaultData) {
        if (database == null) {
            database = LarDatabase.open(context, Base64.getDecoder().decode(data.databaseKey))
        }
    }

    @Synchronized
    override fun wipe() {
        database?.close()
        database = null
        context.deleteDatabase(LarDatabase.NAME)
        listOf(context.filesDir, context.noBackupFilesDir, context.cacheDir).forEach { directory ->
            directory.listFiles()?.forEach { it.deleteRecursively() }
        }
        deleteKeys()
    }
}
