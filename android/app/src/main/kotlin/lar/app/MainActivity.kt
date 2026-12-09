package lar.app

import android.content.Intent
import android.os.Bundle
import android.view.WindowManager
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.viewModels
import androidx.biometric.BiometricManager
import androidx.biometric.BiometricManager.Authenticators.BIOMETRIC_STRONG
import androidx.biometric.BiometricPrompt
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.core.content.ContextCompat
import androidx.fragment.app.FragmentActivity
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import lar.app.flow.Screen
import lar.app.reminders.EXTRA_OPEN_DOCUMENT
import lar.app.reminders.EXTRA_OPEN_REMINDERS
import lar.app.ui.HealthBiometric
import lar.app.ui.LarScreen
import lar.app.ui.LocalHealthBiometric
import lar.app.ui.LocalScreenGuard
import lar.app.ui.theme.LarTheme

class MainActivity : FragmentActivity() {
    private val model: LarViewModel by viewModels()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        // Só na abertura de verdade: ao recriar a tela, o pedido já foi atendido.
        if (savedInstanceState == null) openFrom(intent)
        enableEdgeToEdge()
        val canUseBiometric =
            BiometricManager.from(this).canAuthenticate(BIOMETRIC_STRONG) == BiometricManager.BIOMETRIC_SUCCESS
        setContent {
            val screen by model.flow.screen.collectAsStateWithLifecycle()
            val busy by model.busy.collectAsStateWithLifecycle()
            val home by model.home.collectAsStateWithLifecycle()
            val refreshing by model.refreshing.collectAsStateWithLifecycle()
            BackHandler(enabled = screen is Screen.Who || screen is Screen.Password) { model.flow.back() }
            LarTheme {
                // A digital que abre a saúde de novo: só confirma a saúde, não destrava o app.
                val health = if (canUseBiometric) HealthBiometric(::askHealthBiometric) else null
                CompositionLocalProvider(
                    LocalScreenGuard provides ::guardScreen,
                    LocalHealthBiometric provides health,
                ) {
                    LarScreen(screen, busy, model, canUseBiometric, ::askBiometric, home, refreshing)
                }
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        openFrom(intent)
    }

    private fun openFrom(intent: Intent) {
        if (intent.getBooleanExtra(EXTRA_OPEN_REMINDERS, false)) model.askReminders()
        intent.getStringExtra(EXTRA_OPEN_DOCUMENT)?.let(model::askDocument)
    }

    /** Sem captura de tela nem prévia nos apps recentes enquanto um documento está à vista. */
    private fun guardScreen(on: Boolean) {
        if (on) {
            window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        } else {
            window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE)
        }
    }

    /** A digital pedida de novo para abrir a saúde: cancelar deixa a tela do PIN. */
    private fun askHealthBiometric(onSuccess: () -> Unit) {
        val prompt =
            BiometricPrompt(
                this,
                ContextCompat.getMainExecutor(this),
                object : BiometricPrompt.AuthenticationCallback() {
                    override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) = onSuccess()
                },
            )
        prompt.authenticate(
            BiometricPrompt.PromptInfo
                .Builder()
                .setTitle("Abrir a saúde")
                .setNegativeButtonText("Usar o PIN")
                .setAllowedAuthenticators(BIOMETRIC_STRONG)
                .build(),
        )
    }

    /** A digital só destrava a tela; cancelar volta para o PIN. */
    private fun askBiometric() {
        val prompt =
            BiometricPrompt(
                this,
                ContextCompat.getMainExecutor(this),
                object : BiometricPrompt.AuthenticationCallback() {
                    override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) {
                        model.flow.unlocked()
                        model.run { checkDevice() }
                    }
                },
            )
        prompt.authenticate(
            BiometricPrompt.PromptInfo
                .Builder()
                .setTitle("Abrir o Nosso Lar")
                .setNegativeButtonText("Usar o PIN")
                .setAllowedAuthenticators(BIOMETRIC_STRONG)
                .build(),
        )
    }
}
