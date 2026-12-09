package lar.app.flow

import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import lar.api.model.HelloUser
import lar.app.data.LocalStore
import lar.app.health.HealthLock
import lar.app.network.House
import lar.app.network.HouseException
import lar.app.network.normalizeHost
import lar.app.security.PinHasher
import lar.app.security.PinPolicy
import lar.app.security.VaultData
import java.security.MessageDigest
import java.security.SecureRandom
import java.util.Base64

/** Uma tela por estado. */
sealed interface Screen {
    data object Loading : Screen

    data class Connect(
        val error: String = "",
    ) : Screen

    data class Who(
        val host: String,
        val homeName: String,
        val users: List<HelloUser>,
    ) : Screen

    data class Password(
        val who: Who,
        val user: HelloUser,
        val error: String = "",
    ) : Screen

    data class CreatePin(
        val error: String = "",
        /** Muda a cada recusa, para a tela limpar os campos. */
        val attempt: Int = 0,
    ) : Screen

    data object OfferBiometric : Screen

    data class Locked(
        val biometric: Boolean,
        val error: String = "",
        val offerExit: Boolean = false,
    ) : Screen

    /** `online` nulo: ainda perguntando. */
    data class Home(
        val userName: String,
        val homeName: String,
        val online: Boolean? = null,
    ) : Screen

    data class Disconnected(
        val message: String,
    ) : Screen
}

private const val DISCONNECTED = "Este celular foi desconectado da casa."

/** Conectar, parear, travar e destravar. Sem nada de Android, para testar na JVM. */
class AppFlow(
    private val house: House,
    private val store: LocalStore,
    private val pinHasher: PinHasher,
    /** Relógio que não volta nem muda com a hora do celular: a trava da saúde mede o tempo parado. */
    monotonic: () -> Long = { System.nanoTime() / 1_000_000 },
    // Por último, para os testes passarem o relógio como lambda final.
    private val clock: () -> Long = System::currentTimeMillis,
) {
    /** A saúde pede o PIN ou a digital de novo depois de 15 minutos parada. */
    val healthLock = HealthLock(monotonic)
    private val state = MutableStateFlow<Screen>(Screen.Loading)
    val screen: StateFlow<Screen> = state.asStateFlow()

    @Volatile
    private var data: VaultData? = null

    fun start() {
        val saved = store.load()
        data = saved
        state.value =
            when {
                saved == null && store.wasRevoked() -> Screen.Disconnected(DISCONNECTED)
                saved == null -> Screen.Connect()
                saved.pinHash == null -> Screen.CreatePin()
                else -> locked(saved)
            }
    }

    /**
     * Abre o banco enquanto a pessoa ainda digita o PIN, para a tela cheia aparecer na hora.
     * O PIN protege a interface; o disco já é protegido pelo Keystore (docs/06-seguranca.md),
     * e o sync em segundo plano abre o mesmo banco sem PIN. Chamar fora da thread principal.
     */
    fun warmUp(): Boolean {
        val saved = data ?: return false
        if (saved.pinHash == null || state.value !is Screen.Locked) return false
        store.openDatabase(saved)
        // Saiu da casa enquanto o banco abria: o que acabou de abrir é lixo de um cofre apagado.
        if (data == null) store.wipe()
        return data != null
    }

    suspend fun connect(address: String) {
        val host = normalizeHost(address)
        if (host.isEmpty()) {
            state.value = Screen.Connect("Digite o endereço da casa.")
            return
        }
        state.value =
            try {
                val hello = house.hello(host)
                Screen.Who(host, hello.homeName, hello.users)
            } catch (error: HouseException) {
                Screen.Connect(message(error))
            }
    }

    fun choose(
        who: Screen.Who,
        user: HelloUser,
    ) {
        state.value = Screen.Password(who, user)
    }

    fun back() {
        when (val current = state.value) {
            is Screen.Password -> state.value = current.who
            is Screen.Who -> state.value = Screen.Connect()
            else -> Unit
        }
    }

    suspend fun pair(
        password: String,
        deviceName: String,
    ) {
        val current = state.value as? Screen.Password ?: return
        val name = deviceName.trim().take(60).trim()
        if (password.isEmpty() || name.isEmpty()) {
            state.value = current.copy(error = "Digite a senha e o nome do celular.")
            return
        }
        try {
            val paired = house.pair(current.who.host, current.user.userId, password, name)
            val saved =
                VaultData(
                    host = current.who.host,
                    homeName = current.who.homeName,
                    deviceId = paired.deviceId.toString(),
                    userName = paired.me.name,
                    token = paired.token,
                    databaseKey = base64(random(32)),
                )
            keep(saved)
            store.openDatabase(saved)
            state.value = Screen.CreatePin()
        } catch (error: HouseException) {
            state.value = current.copy(error = message(error))
        }
    }

    fun createPin(
        pin: String,
        repeated: String,
    ) {
        val saved = data ?: return
        if (!PinPolicy.isValid(pin) || pin != repeated) {
            val attempt = ((state.value as? Screen.CreatePin)?.attempt ?: 0) + 1
            state.value = Screen.CreatePin("Os dois PINs precisam ser iguais, com 6 números.", attempt)
            return
        }
        val salt = random(16)
        keep(saved.copy(pinSalt = base64(salt), pinHash = base64(pinHasher.hash(salt + pin.encodeToByteArray()))))
        state.value = Screen.OfferBiometric
    }

    /** Resposta de "Usar a digital para abrir?"; celular sem digital passa `false`. */
    fun chooseBiometric(use: Boolean) {
        val saved = data ?: return
        keep(saved.copy(biometric = use))
        enter()
    }

    fun unlock(pin: String) {
        val saved = data ?: return
        val now = clock()
        if (saved.pinWaitUntil > now) {
            state.value = locked(saved, waitMessage(saved.pinWaitUntil - now))
            return
        }
        val salt = Base64.getDecoder().decode(saved.pinSalt)
        val expected = Base64.getDecoder().decode(saved.pinHash)
        if (MessageDigest.isEqual(pinHasher.hash(salt + pin.encodeToByteArray()), expected)) {
            unlocked()
            return
        }
        val failures = saved.pinFailures + 1
        val wait = PinPolicy.waitMillis(failures)
        val next = saved.copy(pinFailures = failures, pinWaitUntil = if (wait > 0) now + wait else 0)
        // Grava antes de responder: fechar o app não zera a contagem.
        keep(next)
        state.value = locked(next, if (wait > 0) waitMessage(wait) else "PIN errado.")
    }

    /**
     * O PIN pedido de novo para abrir a saúde: não muda de tela, mas conta os erros e a espera como
     * o desbloqueio. Devolve o que dizer, ou nulo se o PIN estava certo.
     */
    fun confirmHealth(pin: String): String? {
        val saved = data ?: return "Algo deu errado. Tente de novo."
        val now = clock()
        if (saved.pinWaitUntil > now) return waitMessage(saved.pinWaitUntil - now)
        val salt = Base64.getDecoder().decode(saved.pinSalt)
        val expected = Base64.getDecoder().decode(saved.pinHash)
        if (MessageDigest.isEqual(pinHasher.hash(salt + pin.encodeToByteArray()), expected)) {
            keep(saved.copy(pinFailures = 0, pinWaitUntil = 0))
            healthLock.confirm()
            return null
        }
        val failures = saved.pinFailures + 1
        val wait = PinPolicy.waitMillis(failures)
        keep(saved.copy(pinFailures = failures, pinWaitUntil = if (wait > 0) now + wait else 0))
        return if (wait > 0) waitMessage(wait) else "PIN errado."
    }

    /** A digital reconhecida para abrir a saúde. */
    fun confirmHealthByBiometric() = healthLock.confirm()

    fun biometricEnabled(): Boolean = data?.biometric == true

    /** PIN certo ou digital reconhecida. */
    fun unlocked() {
        val saved = data ?: return
        keep(saved.copy(pinFailures = 0, pinWaitUntil = 0))
        enter()
    }

    fun lock() {
        val saved = data ?: return
        healthLock.lock()
        if (saved.pinHash != null && state.value !is Screen.Disconnected) state.value = locked(saved)
    }

    /** Pergunta à casa se o celular continua conectado. */
    suspend fun checkDevice() {
        val saved = data ?: return
        if (state.value !is Screen.Home) return
        try {
            val hasPush = house.checkDevice(saved.host, saved.token)
            updateHome(true)
            if (!hasPush && data?.token == saved.token) store.houseHasNoPush()
        } catch (error: HouseException) {
            // A pessoa saiu enquanto a casa respondia.
            if (data?.token != saved.token) return
            when ((error as? HouseException.Refused)?.code) {
                "device_revoked" -> {
                    forget()
                    store.markRevoked()
                    state.value = Screen.Disconnected(DISCONNECTED)
                }
                // Não apaga sozinho: só quando a pessoa tocar em "Conectar de novo".
                "unauthenticated" -> state.value = Screen.Disconnected("A casa não reconhece mais este celular.")
                else -> updateHome(false)
            }
        }
    }

    fun reconnect() {
        forget()
        store.clearRevoked()
        state.value = Screen.Connect()
    }

    /** "Sair deste celular". Sem conexão, apaga do mesmo jeito. */
    suspend fun leave() {
        val saved = data ?: return
        // Apaga na hora; avisar a casa vem depois.
        reconnect()
        try {
            house.revoke(saved.host, saved.token, saved.deviceId)
        } catch (_: HouseException) {
            // O admin desconecta pela web.
        }
    }

    private fun enter() {
        val saved = data ?: return
        store.openDatabase(saved)
        // Destravar o app conta como confirmar a saúde.
        healthLock.confirm()
        state.value = Screen.Home(saved.userName, saved.homeName)
    }

    private fun updateHome(online: Boolean) {
        // Se travou enquanto a casa respondia, continua travado.
        val home = state.value as? Screen.Home ?: return
        state.value = home.copy(online = online)
    }

    private fun keep(next: VaultData) {
        store.save(next)
        data = next
    }

    private fun forget() {
        healthLock.lock()
        store.wipe()
        data = null
    }

    private fun locked(
        saved: VaultData,
        error: String = "",
    ) = Screen.Locked(saved.biometric, error, saved.pinFailures >= PinPolicy.OFFER_EXIT_AT)

    private fun waitMessage(millis: Long) = "Muitas tentativas. Tente de novo em ${(millis + 999) / 1000} s."

    private fun message(error: HouseException): String =
        when (error) {
            is HouseException.Offline -> "Não deu para falar com a casa. Confira se a VPN está ligada."
            is HouseException.WrongAddress -> "Esse endereço não é o da casa. Use o nome, como lar.<seu domínio>."
            is HouseException.Refused ->
                when (error.code) {
                    "invalid_credentials" -> "Senha não confere."
                    "too_many_attempts" ->
                        "Muitas tentativas. Tente de novo em ${((error.retryAfterSeconds ?: 60) + 59) / 60} min."
                    "password_change_required" -> "Troque a senha temporária no site e volte."
                    else -> "Algo deu errado. Tente de novo."
                }
        }

    private fun random(size: Int) = ByteArray(size).also { SecureRandom().nextBytes(it) }

    private fun base64(bytes: ByteArray) = Base64.getEncoder().encodeToString(bytes)
}
