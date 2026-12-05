package lar.app.push

import android.util.Log
import lar.app.sync.SyncScheduler
import org.unifiedpush.android.connector.FailedReason
import org.unifiedpush.android.connector.PushService
import org.unifiedpush.android.connector.data.PushEndpoint
import org.unifiedpush.android.connector.data.PushMessage

/** O que o ntfy entrega ao app. O push só acorda: o conteúdo é ignorado (ADR 0026). */
class LarPushService : PushService() {
    override fun onNewEndpoint(
        endpoint: PushEndpoint,
        instance: String,
    ) {
        val keys = endpoint.pubKeySet ?: return
        val address = PushAddress(endpoint.url, keys.pubKey, keys.auth)
        val context = applicationContext
        PushSetup.onPaired(context) { meta ->
            meta.write(PushKeys.ADDRESS, address.encode())
            SyncScheduler.now(context)
        }
    }

    override fun onMessage(
        message: PushMessage,
        instance: String,
    ) {
        Log.i("NossoLar", "push recebido")
        SyncScheduler.now(applicationContext)
    }

    override fun onRegistrationFailed(
        reason: FailedReason,
        instance: String,
    ) {
        Log.w("NossoLar", "registro de push falhou: ${reason.name}")
        if (reason != FailedReason.ACTION_REQUIRED) return
        PushSetup.onPaired(applicationContext) { it.write(PushKeys.PROBLEM, PushProblem.ACTION_REQUIRED) }
    }

    override fun onUnregistered(instance: String) {
        val context = applicationContext
        PushSetup.onPaired(context) { meta ->
            meta.write(PushKeys.ADDRESS, null)
            SyncScheduler.now(context)
        }
    }
}
