package lar.app.health

/** Quanto tempo parado na saúde antes de pedir o PIN ou a digital de novo (docs/06-seguranca.md). */
const val HEALTH_LOCK_MILLIS = 15 * 60_000L

/**
 * A trava da saúde: depois de 15 minutos sem mexer nela, o app pede o PIN ou a digital. Cada toque
 * renova o prazo. Destravar o app conta como confirmação. O relógio é injetado (o do app é o
 * monotônico, que não muda com a hora do celular).
 */
class HealthLock(
    private val clock: () -> Long,
    private val limit: Long = HEALTH_LOCK_MILLIS,
) {
    private var lastTouch: Long? = null

    @Synchronized
    fun isLocked(): Boolean {
        val last = lastTouch ?: return true
        return clock() - last >= limit
    }

    /** PIN ou digital reconhecidos, ou o app destravado. */
    @Synchronized
    fun confirm() {
        lastTouch = clock()
    }

    /** Um toque na saúde renova o prazo; com a trava fechada, não abre nada. */
    @Synchronized
    fun touch() {
        if (lastTouch != null && !isLocked()) lastTouch = clock()
    }

    @Synchronized
    fun lock() {
        lastTouch = null
    }
}
