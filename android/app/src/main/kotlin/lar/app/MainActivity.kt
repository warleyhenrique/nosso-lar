package lar.app

import android.os.Bundle
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.viewModels
import androidx.biometric.BiometricManager
import androidx.biometric.BiometricManager.Authenticators.BIOMETRIC_STRONG
import androidx.biometric.BiometricPrompt
import androidx.compose.runtime.getValue
import androidx.core.content.ContextCompat
import androidx.fragment.app.FragmentActivity
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import lar.app.flow.Screen
import lar.app.ui.LarScreen
import lar.app.ui.theme.LarTheme

class MainActivity : FragmentActivity() {
    private val model: LarViewModel by viewModels()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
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
                LarScreen(screen, busy, model, canUseBiometric, ::askBiometric, home, refreshing)
            }
        }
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
