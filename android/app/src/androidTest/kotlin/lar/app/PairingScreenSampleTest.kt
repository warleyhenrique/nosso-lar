package lar.app

import android.graphics.Bitmap
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.SemanticsNodeInteraction
import androidx.compose.ui.test.assert
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.StateRestorationTester
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.test.performTextReplacement
import androidx.compose.ui.text.AnnotatedString
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.io.PlatformTestStorageRegistry
import lar.api.model.HelloUser
import lar.api.model.Role
import lar.app.flow.Screen
import lar.app.ui.ConnectContent
import lar.app.ui.CreatePinContent
import lar.app.ui.OfferBiometricContent
import lar.app.ui.PairingActions
import lar.app.ui.PasswordContent
import lar.app.ui.WhoContent
import lar.app.ui.theme.LarTheme
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import java.util.UUID
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/** Desenha as telas de pareamento num Android de verdade e guarda os PNGs para o Warley conferir. */
@RunWith(AndroidJUnit4::class)
class PairingScreenSampleTest {
    @get:Rule
    val compose = createComposeRule()

    private var dark = false

    private val ana = person(1, "Ana", "A", "person.1", Role.admin)
    private val bruno = person(2, "Bruno", "B", "person.2", Role.member)
    private val who = Screen.Who("lar.exemplo.com", "Casa Souza", listOf(ana, bruno))

    private val calls = mutableListOf<String>()
    private val actions =
        PairingActions(
            connect = { calls += "connect $it" },
            choose = { _, user -> calls += "choose ${user.name}" },
            back = { calls += "back" },
            pair = { password, name -> calls += "pair $password $name" },
            createPin = { pin, repeated -> calls += "createPin $pin $repeated" },
            chooseBiometric = { calls += "biometric $it" },
        )

    private fun person(
        number: Int,
        name: String,
        initial: String,
        color: String,
        role: Role,
    ) = HelloUser(
        userId = UUID.fromString("019c0000-0000-7000-8000-00000000000$number"),
        name = name,
        initial = initial,
        color = color,
        role = role,
    )

    private fun show(content: @Composable () -> Unit) {
        compose.setContent { LarTheme(dark) { content() } }
    }

    private fun png(name: String) {
        val bitmap = compose.onRoot().captureToImage().asAndroidBitmap()
        val storage = PlatformTestStorageRegistry.getInstance()
        assertTrue(storage.openOutputFile(name).use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) })
    }

    private fun field(label: String) = compose.onNode(hasSetTextAction() and hasText(label))

    private fun SemanticsNodeInteraction.assertShows(text: String) =
        assert(SemanticsMatcher.expectValue(SemanticsProperties.EditableText, AnnotatedString(text)))

    private fun tap(text: String) = compose.onNodeWithText(text).performScrollTo().performClick()

    private fun called(vararg expected: String) {
        compose.runOnIdle { assertEquals(expected.toList(), calls) }
    }

    private fun dots(count: Int) = "•".repeat(count)

    @Test
    fun endereco() {
        show { ConnectContent(Screen.Connect(), false, actions) }
        compose.onNodeWithText("Conectar à casa").assertExists()
        compose.onNodeWithText("Servidor da casa").assertExists()
        png("parear-endereco.png")
        field("Endereço da casa").performTextInput("lar.exemplo.com")
        tap("Conectar")
        called("connect lar.exemplo.com")
    }

    @Test
    fun enderecoComErro() {
        val error = "Não deu para falar com a casa. Confira se a VPN está ligada."
        show { ConnectContent(Screen.Connect(error), false, actions) }
        compose.onNodeWithText(error).assertExists()
        png("parear-endereco-erro.png")
    }

    @Test
    fun ocupadoNaoConectaDeNovo() {
        show { ConnectContent(Screen.Connect(), true, actions) }
        compose.onNodeWithText("Conectar").assertIsNotEnabled()
    }

    @Test
    fun enderecoVoltaDepoisDoSistemaRecriarATela() {
        val restoration = StateRestorationTester(compose)
        restoration.setContent { LarTheme { ConnectContent(Screen.Connect(), false, actions) } }
        field("Endereço da casa").performTextInput("lar.exemplo.com")
        restoration.emulateSavedInstanceStateRestore()
        field("Endereço da casa").assertShows("lar.exemplo.com")
    }

    @Test
    fun quem() {
        show { WhoContent(who, actions) }
        compose.onNodeWithText("Casa Souza").assertExists()
        compose.onNodeWithText("Admin").assertExists()
        compose.onNodeWithText("Membro").assertExists()
        png("parear-quem.png")
        tap("Bruno")
        tap("Voltar")
        called("choose Bruno", "back")
    }

    @Test
    fun ninguemComAcesso() {
        show { WhoContent(who.copy(users = emptyList()), actions) }
        compose.onNodeWithText("Ninguém tem acesso ainda. Peça ao admin para criar seu usuário.").assertExists()
        png("parear-quem-vazio.png")
    }

    @Test
    fun senha() {
        show { PasswordContent(Screen.Password(who, ana), false, actions) }
        compose.onNodeWithText("Senha de Ana").assertExists()
        field("Nome deste celular").assertShows("Celular de Ana")
        png("parear-senha.png")
        field("Senha").performTextInput("segredo")
        tap("Conectar")
        tap("Voltar")
        called("pair segredo Celular de Ana", "back")
    }

    @Test
    fun senhaErrada() {
        show { PasswordContent(Screen.Password(who, ana, "Senha não confere."), false, actions) }
        compose.onNodeWithText("Senha não confere.").assertExists()
        png("parear-senha-erro.png")
    }

    @Test
    fun mostrarEEsconderASenha() {
        show { PasswordContent(Screen.Password(who, ana), false, actions) }
        field("Senha").performTextInput("segredo")
        field("Senha").assertShows(dots(7))
        tap("Mostrar")
        field("Senha").assertShows("segredo")
        tap("Esconder")
        field("Senha").assertShows(dots(7))
    }

    @Test
    fun senhaNaoVoltaMasONomeVolta() {
        val restoration = StateRestorationTester(compose)
        restoration.setContent { LarTheme { PasswordContent(Screen.Password(who, ana), false, actions) } }
        field("Senha").performTextInput("segredo")
        field("Nome deste celular").performTextReplacement("Tablet da sala")
        restoration.emulateSavedInstanceStateRestore()
        field("Senha").assertShows("")
        field("Nome deste celular").assertShows("Tablet da sala")
    }

    @Test
    fun criarPin() {
        show { CreatePinContent(Screen.CreatePin(), actions) }
        compose.onNodeWithText("Crie um PIN").assertExists()
        compose.onNodeWithText("Mostrar").assertDoesNotExist()
        png("parear-pin.png")
        field("PIN").performTextInput("12a3456")
        compose.onNodeWithText("Salvar PIN").assertIsNotEnabled()
        field("Repetir o PIN").performTextInput("123456")
        compose.onNodeWithText("Salvar PIN").assertIsEnabled()
        field("PIN").assertShows(dots(6))
        tap("Salvar PIN")
        called("createPin 123456 123456")
    }

    @Test
    fun pinRecusadoEsvaziaOsCampos() {
        var screen by mutableStateOf(Screen.CreatePin())
        show { CreatePinContent(screen, actions) }
        field("PIN").performTextInput("123456")
        field("Repetir o PIN").performTextInput("654321")
        screen = Screen.CreatePin("Os dois PINs precisam ser iguais, com 6 números.", 1)
        field("PIN").assertShows("")
        field("Repetir o PIN").assertShows("")
        compose.onNodeWithText("Os dois PINs precisam ser iguais, com 6 números.").assertExists()
        png("parear-pin-erro.png")
    }

    @Test
    fun pinNaoVoltaDepoisDoSistemaRecriarATela() {
        val restoration = StateRestorationTester(compose)
        restoration.setContent { LarTheme { CreatePinContent(Screen.CreatePin(), actions) } }
        field("PIN").performTextInput("123456")
        restoration.emulateSavedInstanceStateRestore()
        field("PIN").assertShows("")
    }

    @Test
    fun digital() {
        show { OfferBiometricContent(true, actions) }
        compose.onNodeWithText("Usar a digital para abrir?").assertExists()
        png("parear-digital.png")
        tap("Usar a digital")
        tap("Só o PIN")
        called("biometric true", "biometric false")
    }

    @Test
    fun semDigitalSegueSozinho() {
        show { OfferBiometricContent(false, actions) }
        compose.onNodeWithText("Usar a digital").assertDoesNotExist()
        called("biometric false")
    }

    @Test
    fun enderecoNoEscuro() {
        dark = true
        show { ConnectContent(Screen.Connect(), false, actions) }
        png("parear-endereco-escuro.png")
    }
}
