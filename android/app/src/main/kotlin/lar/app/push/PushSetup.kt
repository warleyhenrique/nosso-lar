package lar.app.push

import android.content.Context
import android.util.Log
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import lar.app.data.LarDatabase
import lar.app.data.Local
import lar.app.data.LocalMeta
import org.unifiedpush.android.connector.UnifiedPush

class RoomPushMeta(
    database: LarDatabase,
) : PushMeta {
    private val dao = database.sync()

    override fun read(key: String): String? = dao.meta(key)

    override fun write(
        key: String,
        value: String?,
    ) {
        if (value == null) dao.clear(key) else dao.put(LocalMeta(key, value))
    }
}

/** O registro no distribuidor. Tudo fora da thread da tela. */
object PushSetup {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    /** Registra no ntfy. Pode ser chamado a cada abertura do app. */
    fun ensure(context: Context) =
        onPaired(context) { meta ->
            val context = context.applicationContext
            val saved = UnifiedPush.getSavedDistributor(context)
            val chosen = chooseDistributor(saved, UnifiedPush.getDistributors(context))
            if (chosen == null) {
                meta.write(PushKeys.PROBLEM, PushProblem.NO_DISTRIBUTOR)
                return@onPaired
            }
            if (meta.read(PushKeys.PROBLEM) == PushProblem.NO_DISTRIBUTOR) meta.write(PushKeys.PROBLEM, null)
            if (meta.read(PushKeys.PROBLEM) == PushProblem.NOT_HOME) {
                // O endereço antigo é de outro servidor: só um registro novo traz o da casa.
                UnifiedPush.unregister(context)
                meta.write(PushKeys.ADDRESS, null)
                meta.write(PushKeys.SENT, null)
            }
            UnifiedPush.saveDistributor(context, chosen)
            UnifiedPush.register(context, messageForDistributor = "Nosso Lar")
        }

    /** Mexe no banco de um celular pareado. Sem pareamento, desfaz o registro. */
    fun onPaired(
        context: Context,
        work: (PushMeta) -> Unit,
    ) {
        val app = context.applicationContext
        scope.launch {
            // O banco pode fechar no meio, se a casa desconectar o celular.
            runCatching {
                val paired = Local.store(app).openPaired()
                if (paired == null) UnifiedPush.unregister(app) else work(RoomPushMeta(paired.second))
            }.onFailure { Log.e("NossoLar", "push falhou: ${it.javaClass.name}") }
        }
    }
}
