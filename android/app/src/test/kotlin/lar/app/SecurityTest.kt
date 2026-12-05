package lar.app

import lar.app.network.normalizeHost
import lar.app.security.LockTimer
import lar.app.security.PinPolicy
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class SecurityTest {
    @Test
    fun `espera dobra a cada serie de 5 erros`() {
        assertEquals(
            listOf(0L, 30_000L, 60_000L, 120_000L, 240_000L),
            listOf(4, 5, 10, 15, 20).map(PinPolicy::waitMillis),
        )
    }

    @Test
    fun `trava so depois de 1 minuto fora`() {
        var now = 0L
        val timer = LockTimer { now }
        assertFalse(timer.onStart())
        timer.onStop()
        now += 59_000
        assertFalse(timer.onStart())
        timer.onStop()
        now += 60_000
        assertTrue(timer.onStart())
    }

    @Test
    fun `endereco digitado vira so o nome`() {
        assertEquals("lar.exemplo.br", normalizeHost(" https://Lar.Exemplo.br/familia "))
    }
}
