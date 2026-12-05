package lar.app.push

import lar.app.network.HouseException

/** O app distribuidor que a família usa (docs/04-arquitetura.md). */
const val NTFY = "io.heckel.ntfy"

object PushKeys {
    /** O que o distribuidor entregou por último. */
    const val ADDRESS = "push.address"

    /** O que a casa já recebeu. */
    const val SENT = "push.sent"
    const val PROBLEM = "push.problem"
}

object PushProblem {
    const val NO_DISTRIBUTOR = "no_distributor"
    const val NOT_HOME = "not_home"
    const val ACTION_REQUIRED = "action_required"
}

/** Endereço de push e as chaves para a casa cifrar o aviso. */
data class PushAddress(
    val endpoint: String,
    val key: String,
    val auth: String,
) {
    fun encode() = "$endpoint $key $auth"

    companion object {
        fun decode(text: String): PushAddress {
            val (endpoint, key, auth) = text.split(' ')
            return PushAddress(endpoint, key, auth)
        }
    }
}

/** As chaves no formato que o contrato pede: base64url, sem "=". */
fun base64Url(text: String): String = text.trimEnd('=').replace('+', '-').replace('/', '_')

/** O que o app pede à casa sobre o push. Lança `HouseException`. */
interface PushTransport {
    suspend fun register(address: PushAddress)

    suspend fun unregister()
}

/** Onde o celular guarda a situação do push. Valor nulo apaga. */
interface PushMeta {
    fun read(key: String): String?

    fun write(
        key: String,
        value: String?,
    )
}

/** Conta à casa o endereço, se ele mudou desde a última vez. */
suspend fun reportPush(
    meta: PushMeta,
    transport: PushTransport,
) {
    val current = meta.read(PushKeys.ADDRESS)
    if (current == meta.read(PushKeys.SENT)) return
    try {
        if (current == null) {
            transport.unregister()
        } else {
            transport.register(PushAddress.decode(current))
            meta.write(PushKeys.PROBLEM, null)
        }
    } catch (error: HouseException.Refused) {
        if (error.code != "push_endpoint_not_allowed") throw error
        // Não insiste com o mesmo endereço: a casa pede de novo quando o app for aberto.
        meta.write(PushKeys.PROBLEM, PushProblem.NOT_HOME)
    }
    meta.write(PushKeys.SENT, current)
}

/** O distribuidor já escolhido, ou o ntfy. Nenhum outro é escolhido sozinho. */
fun chooseDistributor(
    saved: String?,
    installed: List<String>,
): String? = saved?.takeIf { it in installed } ?: NTFY.takeIf { it in installed }

fun pushHint(problem: String?): String? =
    when (problem) {
        PushProblem.NO_DISTRIBUTOR -> "Instale o app ntfy para as mudanças chegarem na hora."
        PushProblem.NOT_HOME -> "A casa não aceitou o endereço do ntfy. Confira o servidor no app ntfy."
        PushProblem.ACTION_REQUIRED -> "Abra o ntfy e entre com o usuário deste celular."
        else -> null
    }
