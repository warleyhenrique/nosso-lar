package lar.app

import android.view.KeyEvent
import androidx.activity.ComponentActivity
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.assert
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.StateRestorationTester
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.longClick
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.test.performTextReplacement
import androidx.compose.ui.test.performTouchInput
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import kotlinx.serialization.json.JsonPrimitive
import lar.app.agenda.EventDraft
import lar.app.reminders.ManualDraft
import lar.app.sync.LocalRow
import lar.app.ui.EventForm
import lar.app.ui.ListActions
import lar.app.ui.ListsContent
import lar.app.ui.ReminderForm
import lar.app.ui.kit.LarTextField
import lar.app.ui.kit.rememberDiscard
import lar.app.ui.theme.LarTheme
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime
import java.time.ZoneId
import kotlin.test.assertEquals

private const val ASKS = "Descartar as mudanças?"

private val state =
    HomeState(
        people = emptyList(),
        groups = emptyList(),
        users = emptyList(),
        role = "admin",
        userId = "u-ana",
        pending = 0,
        lastOk = 0,
        failed = false,
        notice = null,
        firstSync = false,
        pushHint = null,
        lists =
            listOf(
                LocalRow(
                    "l-mercado",
                    mapOf("name" to JsonPrimitive("Mercado"), "kind" to JsonPrimitive("shopping")),
                ),
            ),
        items =
            listOf(
                LocalRow(
                    "i-leite",
                    mapOf("list_id" to JsonPrimitive("l-mercado"), "text" to JsonPrimitive("leite")),
                ),
            ),
        lastList = "l-mercado",
    )

/** Formulário alterado pergunta antes de fechar; sem mudança, fecha direto (docs/design/componentes.md). */
@RunWith(AndroidJUnit4::class)
class DiscardFormTest {
    @get:Rule
    val compose = createAndroidComposeRule<ComponentActivity>()

    private var closed = 0

    private fun show(content: @Composable () -> Unit) {
        compose.setContent { LarTheme { content() } }
    }

    @Composable
    private fun Probe() {
        var text by rememberSaveable { mutableStateOf("") }
        rememberDiscard(listOf(text), back = true) { closed++ }
        LarTextField(text, { text = it }, "Nota")
    }

    private fun field(label: String) = compose.onNode(hasSetTextAction() and hasText(label))

    private fun back() {
        // Só depois de a tela se redesenhar, para o voltar já saber do que foi digitado.
        compose.runOnIdle { compose.activity.onBackPressedDispatcher.onBackPressed() }
        compose.waitForIdle()
    }

    private fun tap(text: String) = compose.onNodeWithText(text).performClick()

    private fun closedTimes(times: Int) = compose.runOnIdle { assertEquals(times, closed) }

    @Test
    fun semMudancaOVoltarFechaDireto() {
        show { Probe() }
        back()
        compose.onNodeWithText(ASKS).assertDoesNotExist()
        closedTimes(1)
    }

    @Test
    fun comMudancaOVoltarPergunta() {
        show { Probe() }
        field("Nota").performTextInput("touca")
        back()
        compose.onNodeWithText(ASKS).assertExists()
        closedTimes(0)
        tap("Continuar editando")
        compose.onNodeWithText(ASKS).assertDoesNotExist()
        field("Nota").assert(hasText("touca"))
        back()
        tap("Descartar")
        closedTimes(1)
    }

    @Test
    fun depoisDeRecriarATelaAindaSabeOQueMudou() {
        val restoration = StateRestorationTester(compose)
        restoration.setContent { LarTheme { Probe() } }
        field("Nota").performTextInput("touca")
        restoration.emulateSavedInstanceStateRestore()
        back()
        compose.onNodeWithText(ASKS).assertExists()
        closedTimes(0)
    }

    /** A folha do evento (ADR 0045): o fechar pergunta só se algo mudou. */
    @Test
    fun folhaDoEventoPerguntaSeMudou() {
        show {
            EventForm(
                state = state,
                title = "Novo evento",
                before = EventDraft(startDate = LocalDate.of(2027, 6, 11)),
                zone = ZoneId.of("America/Sao_Paulo"),
                saveTag = { _, _, _ -> },
                deleteTag = { _, _ -> },
                save = { _, _, _ -> },
                cancel = { closed++ },
            )
        }
        tapIcon("Fechar")
        compose.onNodeWithText(ASKS).assertDoesNotExist()
        closedTimes(1)
        compose.onNodeWithContentDescription("Título").performTextInput("Natação")
        tapIcon("Fechar")
        compose.onNodeWithText(ASKS).assertExists()
        closedTimes(1)
        tap("Continuar editando")
        compose.onNodeWithContentDescription("Título").assert(hasText("Natação"))
        tapIcon("Fechar")
        tap("Descartar")
        closedTimes(2)
    }

    /**
     * O voltar da folha (ADR 0045). A folha é uma janela própria, então o voltar vai como a tecla do aparelho,
     * e não pelo dispatcher da activity. "Dia todo" muda o evento sem abrir o teclado, que comeria o voltar.
     */
    @Test
    fun folhaDoEventoVoltarPerguntaSeMudou() {
        show {
            EventForm(
                state = state,
                title = "Novo evento",
                before = EventDraft(startDate = LocalDate.of(2027, 6, 11)),
                zone = ZoneId.of("America/Sao_Paulo"),
                saveTag = { _, _, _ -> },
                deleteTag = { _, _ -> },
                save = { _, _, _ -> },
                cancel = { closed++ },
            )
        }
        deviceBack()
        compose.onNodeWithText(ASKS).assertDoesNotExist()
        closedTimes(1)
        tap("Dia todo")
        deviceBack()
        compose.onNodeWithText(ASKS).assertExists()
        closedTimes(1)
    }

    private fun tapIcon(label: String) = compose.onNodeWithContentDescription(label).performClick()

    private fun deviceBack() {
        compose.waitForIdle()
        InstrumentationRegistry.getInstrumentation().sendKeyDownUpSync(KeyEvent.KEYCODE_BACK)
        compose.waitForIdle()
    }

    @Test
    fun lembreteSoPerguntaSeMudou() {
        show {
            ReminderForm(
                state,
                null,
                ManualDraft(date = LocalDate.of(2027, 6, 11), time = LocalTime.of(9, 0)),
                Instant.parse("2027-06-10T15:00:00Z"),
                {},
            ) { closed++ }
        }
        compose.onNodeWithText("Cancelar").performScrollTo().performClick()
        compose.onNodeWithText(ASKS).assertDoesNotExist()
        closedTimes(1)
        field("O que lembrar").performScrollTo().performTextInput("Levar touca")
        compose.onNodeWithText("Cancelar").performScrollTo().performClick()
        compose.onNodeWithText(ASKS).assertExists()
        closedTimes(1)
        tap("Descartar")
        closedTimes(2)
    }

    @Test
    fun janelaDoItemSoPerguntaSeMudou() {
        val nothing =
            ListActions(
                refresh = {},
                dismissNotice = {},
                openList = {},
                save = { _, _, _ -> },
                delete = { _, _ -> },
                mark = { _, _ -> },
                addFavorite = {},
                dismissSuggestion = {},
                clearChecked = {},
                undoClear = {},
            )
        show { ListsContent(state, false, emptySet(), null, nothing) }

        fun open() {
            compose.onNodeWithText("leite").performTouchInput { longClick() }
            tap("Editar")
        }

        open()
        tap("Cancelar")
        compose.onNodeWithText("Editar item").assertDoesNotExist()
        compose.onNodeWithText(ASKS).assertDoesNotExist()

        open()
        compose.onNode(hasSetTextAction() and hasText("leite")).performTextReplacement("leite integral")
        tap("Cancelar")
        compose.onNodeWithText(ASKS).assertExists()
        tap("Continuar editando")
        compose.onNode(hasSetTextAction() and hasText("leite integral")).assertExists()
        tap("Cancelar")
        tap("Descartar")
        compose.onNodeWithText("Editar item").assertDoesNotExist()
    }
}
