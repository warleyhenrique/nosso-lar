package lar.app

import kotlinx.coroutines.test.runTest
import lar.app.network.HouseException
import lar.app.push.NTFY
import lar.app.push.PushAddress
import lar.app.push.PushKeys
import lar.app.push.PushMeta
import lar.app.push.PushProblem
import lar.app.push.PushTransport
import lar.app.push.chooseDistributor
import lar.app.push.reportPush
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNull

private class MapMeta : PushMeta {
    val values = mutableMapOf<String, String>()

    override fun read(key: String) = values[key]

    override fun write(
        key: String,
        value: String?,
    ) {
        if (value == null) values.remove(key) else values[key] = value
    }
}

private class FakePush : PushTransport {
    val calls = mutableListOf<String>()
    var fail: Throwable? = null

    override suspend fun register(address: PushAddress) {
        fail?.let { throw it }
        calls += address.endpoint
    }

    override suspend fun unregister() {
        calls += "apagar"
    }
}

class PushReportTest {
    private val meta = MapMeta()
    private val house = FakePush()
    private val address = PushAddress("https://push.casa.example.test/upana", "chave", "segredo")

    @Test
    fun `manda o endereco uma vez e apaga quando ele some`() =
        runTest {
            reportPush(meta, house)
            meta.write(PushKeys.ADDRESS, address.encode())
            reportPush(meta, house)
            reportPush(meta, house)
            meta.write(PushKeys.ADDRESS, null)
            reportPush(meta, house)

            assertEquals(listOf(address.endpoint, "apagar"), house.calls)
        }

    @Test
    fun `sem casa, tenta de novo depois`() =
        runTest {
            meta.write(PushKeys.ADDRESS, address.encode())
            house.fail = HouseException.Offline(RuntimeException())

            assertFailsWith<HouseException.Offline> { reportPush(meta, house) }

            assertNull(meta.read(PushKeys.SENT))
        }

    @Test
    fun `endereco de fora vira aviso na tela e nao e repetido`() =
        runTest {
            meta.write(PushKeys.ADDRESS, address.encode())
            house.fail = HouseException.Refused("push_endpoint_not_allowed", null, RuntimeException())

            reportPush(meta, house)

            assertEquals(PushProblem.NOT_HOME, meta.read(PushKeys.PROBLEM))
            assertEquals(address.encode(), meta.read(PushKeys.SENT))
        }

    @Test
    fun `so escolhe sozinho o ntfy`() {
        assertEquals(NTFY, chooseDistributor(null, listOf("outro.app", NTFY)))
        assertEquals("outro.app", chooseDistributor("outro.app", listOf("outro.app", NTFY)))
        assertEquals(NTFY, chooseDistributor("desinstalado", listOf(NTFY)))
        assertNull(chooseDistributor(null, listOf("outro.app")))
    }
}
