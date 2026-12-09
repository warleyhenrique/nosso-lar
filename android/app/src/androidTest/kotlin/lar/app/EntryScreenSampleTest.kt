package lar.app

import android.graphics.Bitmap
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.SemanticsNodeInteraction
import androidx.compose.ui.test.assert
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.hasAnyAncestor
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isDialog
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.text.AnnotatedString
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.io.PlatformTestStorageRegistry
import lar.app.flow.Screen
import lar.app.ui.DisconnectedContent
import lar.app.ui.EntryActions
import lar.app.ui.LockedContent
import lar.app.ui.theme.LarTheme
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/** Desenha as telas de entrada num Android de verdade e guarda os PNGs para o Warley conferir. */
@RunWith(AndroidJUnit4::class)
class EntryScreenSampleTest {
    @get:Rule
    val compose = createComposeRule()

    private var dark = false

    private val unlocked = mutableListOf<String>()
    private var leaves = 0
    private var reconnects = 0
    private val actions =
        EntryActions(unlock = { unlocked += it }, askBiometric = {}, leave = { leaves++ }, reconnect = { reconnects++ })

    private fun show(content: @Composable () -> Unit) {
        compose.setContent { LarTheme(dark) { content() } }
    }

    private fun locked(
        screen: Screen.Locked,
        canUseBiometric: Boolean = false,
    ) = show { LockedContent(screen, canUseBiometric, actions) }

    private fun png(
        name: String,
        node: SemanticsNodeInteraction = compose.onRoot(),
    ) {
        val bitmap = node.captureToImage().asAndroidBitmap()
        val storage = PlatformTestStorageRegistry.getInstance()
        assertTrue(storage.openOutputFile(name).use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) })
    }

    @Test
    fun pin() {
        locked(Screen.Locked(biometric = false))
        compose.onNodeWithText("Desbloquear").assertExists()
        compose.onNodeWithText("Esqueci o PIN").assertExists()
        compose.onNodeWithText("Usar a digital").assertDoesNotExist()
        png("entrar-pin.png")
    }

    @Test
    fun seisNumerosDestravamUmaVez() {
        locked(Screen.Locked(biometric = false))
        compose.onNode(hasSetTextAction()).performTextInput("12a3456")
        compose.runOnIdle { assertEquals(listOf("123456"), unlocked) }
        compose
            .onNode(hasSetTextAction())
            .assert(SemanticsMatcher.expectValue(SemanticsProperties.EditableText, AnnotatedString("")))
    }

    @Test
    fun pinErrado() {
        locked(Screen.Locked(biometric = false, error = "PIN errado."))
        compose.onNodeWithText("PIN errado.").assertExists()
        png("entrar-pin-erro.png")
    }

    @Test
    fun comDigital() {
        locked(Screen.Locked(biometric = true), canUseBiometric = true)
        compose.onNodeWithText("Usar a digital").assertExists()
        png("entrar-pin-digital.png")
    }

    @Test
    fun muitosErros() {
        locked(Screen.Locked(false, "Muitas tentativas. Tente de novo em 30 s.", offerExit = true))
        compose.onNodeWithText("Sair deste celular").assertExists()
        png("entrar-muitos-erros.png")
    }

    @Test
    fun sairPedeConfirmacao() {
        locked(Screen.Locked(biometric = false))
        compose.onNodeWithText("Esqueci o PIN").performClick()
        compose.onNodeWithText("Sair deste celular?").assertExists()
        png("entrar-sair.png", compose.onNode(isDialog()))
        compose.runOnIdle { assertEquals(0, leaves) }
        compose.onNode(hasText("Sair deste celular") and hasClickAction() and hasAnyAncestor(isDialog())).performClick()
        compose.runOnIdle { assertEquals(1, leaves) }
    }

    @Test
    fun desconectado() {
        show { DisconnectedContent(Screen.Disconnected("Este celular foi desconectado da casa."), actions) }
        compose.onNodeWithText("Conectar de novo").assertExists()
        png("desconectado.png")
        compose.onNodeWithText("Conectar de novo").performClick()
        compose.runOnIdle { assertEquals(1, reconnects) }
    }

    @Test
    fun pinNoEscuro() {
        dark = true
        locked(Screen.Locked(biometric = false))
        png("entrar-pin-escuro.png")
    }
}
