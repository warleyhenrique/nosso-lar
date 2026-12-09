package lar.app

import kotlinx.coroutines.test.runTest
import lar.api.model.Hello
import lar.api.model.HelloUser
import lar.api.model.Me
import lar.api.model.PairResponse
import lar.api.model.Role
import lar.app.data.LocalStore
import lar.app.flow.AppFlow
import lar.app.flow.Screen
import lar.app.network.House
import lar.app.network.HouseException
import lar.app.security.PinHasher
import lar.app.security.VaultData
import java.util.UUID
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertIs
import kotlin.test.assertNotNull
import kotlin.test.assertNull

private val ANA = UUID.fromString("019c0000-0000-7000-8000-000000000001")

private class FakeStore : LocalStore {
    var data: VaultData? = null
    var opened = false
    var revoked = false
    var askedPush = 0

    override fun houseHasNoPush() {
        askedPush++
    }

    override fun load() = data

    override fun markRevoked() {
        revoked = true
    }

    override fun wasRevoked() = revoked

    override fun clearRevoked() {
        revoked = false
    }

    override fun save(data: VaultData) {
        this.data = data
    }

    override fun openDatabase(data: VaultData) {
        opened = true
    }

    override fun wipe() {
        data = null
        opened = false
    }
}

private class FakeHouse : House {
    var failure: HouseException? = null
    var hasPush = true

    private fun fail() {
        failure?.let { throw it }
    }

    override suspend fun hello(host: String): Hello {
        fail()
        val ana = HelloUser(userId = ANA, name = "Ana", initial = "A", color = "person.1", role = Role.admin)
        return Hello(homeName = "Casa Souza", users = listOf(ana))
    }

    override suspend fun pair(
        host: String,
        userId: UUID,
        password: String,
        deviceName: String,
    ): PairResponse {
        fail()
        val me =
            Me(
                userId = ANA,
                personId = ANA,
                login = "ana",
                name = "Ana",
                initial = "A",
                color = "person.1",
                role = Role.admin,
                mustChangePassword = false,
            )
        return PairResponse(deviceId = UUID.randomUUID(), token = "segredo", me = me)
    }

    override suspend fun checkDevice(
        host: String,
        token: String,
    ): Boolean {
        fail()
        return hasPush
    }

    override suspend fun revoke(
        host: String,
        token: String,
        deviceId: String,
    ) = fail()
}

class AppFlowTest {
    @Test
    fun `casa sem o endereco de push pede para mandar de novo`() =
        runTest {
            pair()
            flow.checkDevice()
            assertEquals(0, store.askedPush)

            house.hasPush = false
            flow.checkDevice()

            assertEquals(1, store.askedPush)
        }

    private val store = FakeStore()
    private val house = FakeHouse()
    private var now = 1_000_000L
    private var mono = 0L
    private val flow = AppFlow(house, store, PinHasher { it.reversedArray() }, monotonic = { mono }) { now }

    private fun refused(code: String) = HouseException.Refused(code, null, RuntimeException())

    private suspend fun pair() {
        flow.start()
        flow.connect("lar.exemplo.br")
        val who = assertIs<Screen.Who>(flow.screen.value)
        flow.choose(who, who.users.single())
        flow.pair("janela-verde-42", "Celular da Ana")
        flow.createPin("123456", "123456")
        flow.chooseBiometric(false)
    }

    @Test
    fun `travado abre o banco antes do PIN, e sem cofre nao abre`() =
        runTest {
            flow.start()
            assertEquals(false, flow.warmUp())
            assertEquals(false, store.opened)

            pair()
            store.opened = false
            flow.lock()
            assertIs<Screen.Locked>(flow.screen.value)

            assertEquals(true, flow.warmUp())
            assertEquals(true, store.opened)

            // Com o PIN certo depois do aquecimento, chega ao Home com o banco aberto.
            flow.unlock("123456")
            assertIs<Screen.Home>(flow.screen.value)
            assertEquals(true, store.opened)
            // Já no Home, não há o que aquecer.
            assertEquals(false, flow.warmUp())
        }

    @Test
    fun `pareia, cria o PIN e abre o banco`() =
        runTest {
            pair()
            assertIs<Screen.Home>(flow.screen.value)
            assertNotNull(store.data?.pinHash)
            assertEquals(true, store.opened)
        }

    @Test
    fun `senha temporaria manda para o site`() =
        runTest {
            flow.start()
            flow.connect("lar.exemplo.br")
            val who = assertIs<Screen.Who>(flow.screen.value)
            flow.choose(who, who.users.single())
            house.failure = refused("password_change_required")
            flow.pair("x", "Celular da Ana")
            assertEquals(
                "Troque a senha temporária no site e volte.",
                assertIs<Screen.Password>(flow.screen.value).error,
            )
            assertNull(store.data)
        }

    @Test
    fun `pede o PIN ao voltar e faz esperar depois de 5 erros`() =
        runTest {
            pair()
            flow.lock()
            repeat(5) { flow.unlock("000000") }
            flow.unlock("123456")
            assertIs<Screen.Locked>(flow.screen.value)
            now += 30_000
            flow.unlock("123456")
            assertIs<Screen.Home>(flow.screen.value)
            assertEquals(0, store.data?.pinFailures)
        }

    @Test
    fun `abrir de novo comeca travado e oferece sair depois de 20 erros`() =
        runTest {
            pair()
            repeat(20) {
                now += 300_000
                flow.lock()
                flow.unlock("000000")
            }
            flow.start()
            assertEquals(true, assertIs<Screen.Locked>(flow.screen.value).offerExit)
        }

    @Test
    fun `a saude pede o PIN de novo depois de 15 minutos, e destravar o app conta como confirmacao`() =
        runTest {
            pair()
            // Entrar no app confirma a saúde.
            assertEquals(false, flow.healthLock.isLocked())
            mono += 15 * 60_000L - 1
            assertEquals(false, flow.healthLock.isLocked())
            mono += 1
            assertEquals(true, flow.healthLock.isLocked())

            assertEquals("PIN errado.", flow.confirmHealth("000000"))
            assertEquals(true, flow.healthLock.isLocked())
            // Não muda de tela: segue no Home.
            assertIs<Screen.Home>(flow.screen.value)
            assertNull(flow.confirmHealth("123456"))
            assertEquals(false, flow.healthLock.isLocked())

            // Travar o app trava a saúde; destravar a confirma.
            flow.lock()
            assertEquals(true, flow.healthLock.isLocked())
            flow.unlock("123456")
            assertEquals(false, flow.healthLock.isLocked())
        }

    @Test
    fun `os erros do PIN da saude contam e fazem esperar como no desbloqueio`() =
        runTest {
            pair()
            repeat(4) { assertEquals("PIN errado.", flow.confirmHealth("000000")) }
            assertEquals("Muitas tentativas. Tente de novo em 30 s.", flow.confirmHealth("000000"))
            // Na espera, nem o PIN certo vale.
            assertEquals("Muitas tentativas. Tente de novo em 30 s.", flow.confirmHealth("123456"))
            now += 30_000
            assertNull(flow.confirmHealth("123456"))
            assertEquals(0, store.data?.pinFailures)
        }

    @Test
    fun `desconectado pela web apaga tudo`() =
        runTest {
            pair()
            house.failure = refused("device_revoked")
            flow.checkDevice()
            assertIs<Screen.Disconnected>(flow.screen.value)
            assertNull(store.data)

            // Fechar e abrir o app continua explicando o que houve.
            flow.start()
            assertIs<Screen.Disconnected>(flow.screen.value)
            flow.reconnect()
            flow.start()
            assertIs<Screen.Connect>(flow.screen.value)
        }

    @Test
    fun `casa que nao reconhece so apaga quando a pessoa manda`() =
        runTest {
            pair()
            house.failure = refused("unauthenticated")
            flow.checkDevice()
            assertIs<Screen.Disconnected>(flow.screen.value)
            assertNotNull(store.data)
            flow.reconnect()
            assertNull(store.data)
        }

    @Test
    fun `sem conexao continua no Inicio, e sair apaga do mesmo jeito`() =
        runTest {
            pair()
            house.failure = HouseException.Offline(RuntimeException())
            flow.checkDevice()
            assertEquals(false, assertIs<Screen.Home>(flow.screen.value).online)
            flow.leave()
            assertIs<Screen.Connect>(flow.screen.value)
            assertNull(store.data)
        }
}
