package lar.app

import lar.app.health.HEALTH_LOCK_MILLIS
import lar.app.health.HealthLock
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

private const val MINUTE = 60_000L

class HealthLockTest {
    private var now = 5 * MINUTE
    private val lock = HealthLock({ now })

    @Test
    fun `comeca travada ate alguem confirmar`() {
        assertTrue(lock.isLocked())
        lock.touch()
        assertTrue(lock.isLocked())
        lock.confirm()
        assertFalse(lock.isLocked())
    }

    @Test
    fun `15 minutos sem mexer travam, e 16 pedem de novo`() {
        lock.confirm()
        now += 15 * MINUTE - 1
        assertFalse(lock.isLocked())
        now += 1
        assertTrue(lock.isLocked())
        // Travada, um toque não a abre.
        lock.touch()
        assertTrue(lock.isLocked())
    }

    @Test
    fun `cada toque renova o prazo`() {
        lock.confirm()
        repeat(4) {
            now += 10 * MINUTE
            assertFalse(lock.isLocked())
            lock.touch()
        }
        now += 16 * MINUTE
        assertTrue(lock.isLocked())
    }

    @Test
    fun `travar na mao e confirmar de novo`() {
        lock.confirm()
        lock.lock()
        assertTrue(lock.isLocked())
        lock.confirm()
        assertFalse(lock.isLocked())
        assertEquals(15 * MINUTE, HEALTH_LOCK_MILLIS)
    }
}
