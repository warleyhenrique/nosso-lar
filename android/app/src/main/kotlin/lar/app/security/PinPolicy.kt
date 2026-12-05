package lar.app.security

/** Espera depois de PIN errado (docs/06-seguranca.md). */
object PinPolicy {
    const val LENGTH = 6
    const val OFFER_EXIT_AT = 20

    /** No 5º erro, 30 s; cada nova série de 5 dobra. */
    fun waitMillis(failures: Int): Long =
        if (failures > 0 && failures % 5 == 0) 30_000L shl minOf(failures / 5 - 1, 10) else 0L

    fun isValid(pin: String) = pin.length == LENGTH && pin.all { it in '0'..'9' }
}

/** Trava o app quando ele volta depois de 1 min em segundo plano. Usa o tempo desde o boot. */
class LockTimer(
    private val elapsed: () -> Long,
) {
    private var stoppedAt: Long? = null

    fun onStop() {
        stoppedAt = elapsed()
    }

    /** Diz se é para travar. */
    fun onStart(): Boolean {
        val since = stoppedAt ?: return false
        stoppedAt = null
        return elapsed() - since >= LIMIT
    }

    private companion object {
        const val LIMIT = 60_000L
    }
}
