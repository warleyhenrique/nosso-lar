package lar.app.security

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import java.io.File
import java.nio.file.Files
import java.nio.file.StandardCopyOption

/** Tudo o que o celular guarda sobre o pareamento. Só vai para o disco cifrado. */
@Serializable
data class VaultData(
    val host: String,
    val homeName: String,
    val deviceId: String,
    val userName: String,
    val token: String,
    /** Chave do banco local, em Base64. */
    val databaseKey: String,
    val pinSalt: String? = null,
    val pinHash: String? = null,
    val biometric: Boolean = false,
    val pinFailures: Int = 0,
    val pinWaitUntil: Long = 0,
) {
    override fun toString() = "VaultData(host=$host)"
}

class Vault(
    private val file: File,
    private val cipher: SecretCipher,
) {
    /** Null quando não há pareamento. Lança se o arquivo existe e não abre. */
    fun read(): VaultData? {
        if (!file.exists()) return null
        return Json.decodeFromString(VaultData.serializer(), cipher.decrypt(file.readBytes()).decodeToString())
    }

    /** Grava num arquivo ao lado e troca de uma vez: nunca fica pela metade. */
    fun write(data: VaultData) {
        val next = File(file.path + ".new")
        next.outputStream().use { out ->
            out.write(cipher.encrypt(Json.encodeToString(VaultData.serializer(), data).encodeToByteArray()))
            out.fd.sync()
        }
        Files.move(next.toPath(), file.toPath(), StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING)
    }
}
