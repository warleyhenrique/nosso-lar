package lar.app

import android.app.Application
import android.os.SystemClock
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.DefaultLifecycleObserver
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.ProcessLifecycleOwner
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import lar.app.data.AndroidStore
import lar.app.flow.AppFlow
import lar.app.network.HttpHouse
import lar.app.security.KeystorePinHasher
import lar.app.security.LockTimer

class LarViewModel(
    application: Application,
) : AndroidViewModel(application),
    DefaultLifecycleObserver {
    val flow =
        AppFlow(
            HttpHouse("${BuildConfig.VERSION_NAME} (${BuildConfig.VERSION_CODE})"),
            AndroidStore(application),
            KeystorePinHasher(),
        )
    private val timer = LockTimer(SystemClock::elapsedRealtime)
    private val working = MutableStateFlow(false)
    val busy = working.asStateFlow()

    init {
        flow.start()
        ProcessLifecycleOwner.get().lifecycle.addObserver(this)
    }

    override fun onStop(owner: LifecycleOwner) = timer.onStop()

    override fun onStart(owner: LifecycleOwner) {
        if (timer.onStart()) flow.lock()
        // Voltou sem travar: a casa pode ter desconectado o celular nesse meio-tempo.
        run { checkDevice() }
    }

    override fun onCleared() = ProcessLifecycleOwner.get().lifecycle.removeObserver(this)

    /** Não espera o pedido em andamento: sair nunca é ignorado. */
    fun leave() {
        viewModelScope.launch { flow.leave() }
    }

    /** Um pedido à casa por vez: dois toques não pareiam dois celulares. */
    fun run(action: suspend AppFlow.() -> Unit) {
        if (working.value) return
        working.value = true
        viewModelScope.launch {
            try {
                flow.action()
            } finally {
                working.value = false
            }
        }
    }
}
