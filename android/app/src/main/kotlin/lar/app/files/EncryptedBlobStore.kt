package lar.app.files

import lar.app.security.SecretCipher
import java.io.File

private val SHA = Regex("[0-9a-f]{64}")
private const val SETTLED_AFTER = 60 * 60_000L

/** Cada arquivo cifrado numa pasta interna do app (docs/06-seguranca.md). */
class EncryptedBlobStore(
    private val directory: File,
    private val cipher: SecretCipher,
    private val now: () -> Long = System::currentTimeMillis,
) : BlobStore {
    // O hash vem da casa: nunca vira caminho sem conferir.
    private fun file(sha256: String): File? = if (SHA.matches(sha256)) File(directory, sha256) else null

    override fun has(sha256: String) = file(sha256)?.exists() == true

    override fun read(sha256: String): ByteArray? {
        val file = file(sha256)?.takeIf { it.exists() } ?: return null
        // Arquivo que não abre é como se não existisse: o próximo sync baixa de novo.
        return runCatching { cipher.decrypt(file.readBytes()) }
            .onFailure { file.delete() }
            .getOrNull()
    }

    override fun write(
        sha256: String,
        content: ByteArray,
    ) {
        val target = file(sha256) ?: return
        directory.mkdirs()
        val temporary = File(directory, "$sha256.tmp")
        temporary.writeBytes(cipher.encrypt(content))
        check(temporary.renameTo(target)) { "não deu para guardar o arquivo" }
    }

    override fun settled(): List<String> =
        directory
            .listFiles()
            .orEmpty()
            .filter { SHA.matches(it.name) && now() - it.lastModified() >= SETTLED_AFTER }
            .map { it.name }

    override fun remove(sha256: String) {
        file(sha256)?.delete()
    }
}
