package lar.app.security

import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.Mac
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

interface SecretCipher {
    fun encrypt(plain: ByteArray): ByteArray

    fun decrypt(data: ByteArray): ByteArray
}

fun interface PinHasher {
    fun hash(data: ByteArray): ByteArray
}

private const val PROVIDER = "AndroidKeyStore"
private const val IV_LENGTH = 12

private fun keystore() = KeyStore.getInstance(PROVIDER).apply { load(null) }

/**
 * AES-256-GCM com chave que não sai do Keystore. Não exige autenticação a cada uso: o sync e os
 * alarmes rodam com a tela travada (docs/06-seguranca.md).
 */
class KeystoreCipher(
    private val alias: String = VAULT_ALIAS,
) : SecretCipher {
    override fun encrypt(plain: ByteArray): ByteArray {
        val cipher = Cipher.getInstance(TRANSFORMATION)
        cipher.init(Cipher.ENCRYPT_MODE, key())
        return cipher.iv + cipher.doFinal(plain)
    }

    override fun decrypt(data: ByteArray): ByteArray {
        val cipher = Cipher.getInstance(TRANSFORMATION)
        val existing = keystore().getKey(alias, null) as SecretKey
        cipher.init(Cipher.DECRYPT_MODE, existing, GCMParameterSpec(128, data, 0, IV_LENGTH))
        return cipher.doFinal(data, IV_LENGTH, data.size - IV_LENGTH)
    }

    private fun key(): SecretKey {
        (keystore().getKey(alias, null) as SecretKey?)?.let { return it }
        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, PROVIDER)
        generator.init(
            KeyGenParameterSpec
                .Builder(alias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build(),
        )
        return generator.generateKey()
    }

    private companion object {
        const val TRANSFORMATION = "AES/GCM/NoPadding"
    }
}

/** HMAC com chave do Keystore: o PIN só pode ser testado neste celular. */
class KeystorePinHasher(
    private val alias: String = PIN_ALIAS,
) : PinHasher {
    override fun hash(data: ByteArray): ByteArray {
        val mac = Mac.getInstance(KeyProperties.KEY_ALGORITHM_HMAC_SHA256)
        mac.init(key())
        return mac.doFinal(data)
    }

    private fun key(): SecretKey {
        (keystore().getKey(alias, null) as SecretKey?)?.let { return it }
        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_HMAC_SHA256, PROVIDER)
        generator.init(KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_SIGN).build())
        return generator.generateKey()
    }
}

const val VAULT_ALIAS = "lar_vault"
const val PIN_ALIAS = "lar_pin"
const val FILES_ALIAS = "lar_files"

/** A chave da cópia da ficha de emergência: à parte, para o arquivo não depender de mais nada. */
const val EMERGENCY_ALIAS = "lar_emergency"

fun deleteKeys() {
    val store = keystore()
    listOf(VAULT_ALIAS, PIN_ALIAS, FILES_ALIAS, EMERGENCY_ALIAS).forEach {
        if (store.containsAlias(it)) store.deleteEntry(it)
    }
}
