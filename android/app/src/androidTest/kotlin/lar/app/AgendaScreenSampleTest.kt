package lar.app

import android.graphics.Bitmap
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.Surface
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.hasAnyAncestor
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isDialog
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTextInput
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.platform.io.PlatformTestStorageRegistry
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import lar.app.agenda.AgendaFilter
import lar.app.people.idList
import lar.app.sync.EVENT
import lar.app.sync.LocalRow
import lar.app.ui.AgendaActions
import lar.app.ui.AgendaContent
import lar.app.ui.AppBottomBar
import lar.app.ui.kit.FORM_SHEET
import lar.app.ui.theme.LarTheme
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import java.time.Instant
import java.time.ZoneId
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertTrue

/** Quinta, 10/06/2027, 12:00 na casa. */
private val NOW = Instant.parse("2027-06-10T15:00:00Z")

private fun row(
    id: String,
    vararg values: Pair<String, String>,
) = LocalRow(id, values.associate { (field, value) -> field to JsonPrimitive(value) })

private fun event(
    title: String,
    start: String,
    end: String,
    who: List<String>,
    tags: List<String> = emptyList(),
    rule: JsonObject? = null,
): LocalRow {
    val fields =
        mutableMapOf<String, JsonElement>(
            "title" to JsonPrimitive(title),
            "starts_at" to JsonPrimitive(start),
            "ends_at" to JsonPrimitive(end),
            "participant_ids" to idList(who),
            "tag_ids" to idList(tags),
        )
    rule?.let { fields["recurrence"] = it }
    return LocalRow("ev-$title", fields, entity = EVENT)
}

private val weekly = JsonObject(mapOf("freq" to JsonPrimitive("weekly"), "interval" to JsonPrimitive(1)))

/** A família de exemplo (docs/familia-de-exemplo.md). */
private val family =
    HomeState(
        people =
            listOf(
                row("p-ana", "nickname" to "Ana", "color" to "person.5"),
                row("p-bruno", "nickname" to "Bruno", "color" to "person.2"),
                row("p-clara", "nickname" to "Clara", "color" to "person.4"),
            ),
        groups = listOf(row("g-filhos", "name" to "filhos", "color" to "person.3")),
        users = listOf(row("u-ana", "person_id" to "p-ana")),
        role = "admin",
        userId = "u-ana",
        pending = 0,
        lastOk = 0,
        failed = false,
        notice = null,
        firstSync = false,
        pushHint = null,
        tags =
            listOf(
                row("e-casa", "name" to "casa", "color" to "pastel-sage"),
                row("e-escola", "name" to "escola", "color" to "pastel-peach"),
            ),
        events =
            listOf(
                event(
                    "Natação da Clara",
                    "2027-06-09T20:00:00.000Z",
                    "2027-06-09T21:00:00.000Z",
                    listOf("p-clara"),
                    rule = weekly,
                ),
                event(
                    "Reunião de pais",
                    "2027-06-10T22:00:00.000Z",
                    "2027-06-10T23:00:00.000Z",
                    listOf("p-ana", "p-bruno"),
                    listOf("e-escola"),
                ),
                event("Jantar na avó", "2027-06-12T22:00:00.000Z", "2027-06-13T00:00:00.000Z", emptyList()),
            ),
    )

private val nothing =
    AgendaActions(
        refresh = {},
        dismissNotice = {},
        saveEvents = {},
        filter = {},
        saveTag = { _, _, _ -> },
        deleteTag = { _, _ -> },
    )

/** Desenha a Agenda num Android de verdade e guarda os PNGs para o Warley conferir. */
@RunWith(AndroidJUnit4::class)
class AgendaScreenSampleTest {
    @get:Rule
    val compose = createComposeRule()

    private var dark = false

    private fun show(
        state: HomeState,
        now: Instant = NOW,
    ) {
        compose.setContent {
            LarTheme(dark) {
                Surface(Modifier.fillMaxSize()) {
                    Column {
                        Box(Modifier.weight(1f)) {
                            AgendaContent(state, false, now, ZoneId.of("America/Sao_Paulo"), nothing)
                        }
                        AppBottomBar("agenda") {}
                    }
                }
            }
        }
    }

    /** Com um diálogo aberto há duas raízes: a imagem é a do diálogo. */
    private fun png(
        name: String,
        dialog: Boolean = false,
    ) {
        val node = if (dialog) compose.onNode(isDialog()) else compose.onRoot()
        val bitmap = node.captureToImage().asAndroidBitmap()
        val storage = PlatformTestStorageRegistry.getInstance()
        assertTrue(storage.openOutputFile(name).use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) })
    }

    @Test
    fun semanaDiaEMes() {
        show(family)
        compose.onNodeWithText("Semana de 07/06").assertIsDisplayed()
        compose.onNodeWithText("Natação da Clara").assertExists()
        png("agenda-semana.png")
        compose.onNodeWithText("Dia").performClick()
        compose.onNodeWithText("Reunião de pais").assertIsDisplayed()
        png("agenda-dia.png")
        compose.onNodeWithText("Mês").performClick()
        compose.onNodeWithText("Junho de 2027").assertIsDisplayed()
        png("agenda-mes.png")
    }

    @Test
    fun detalhePerguntaQuais() {
        show(family)
        compose.onAllNodesWithText("Natação da Clara").onFirst().performClick()
        compose.onNodeWithText("Quem: Clara").assertIsDisplayed()
        png("agenda-detalhe.png", dialog = true)
        compose.onNodeWithText("Apagar").performClick()
        compose.onNodeWithText("Apagar quais?").assertIsDisplayed()
        compose.onNodeWithText("Só este").assertIsDisplayed()
        png("agenda-quais.png", dialog = true)
    }

    /** A folha é outra janela: a imagem é a da tela inteira, com a Agenda embaixo. */
    private fun screen(name: String) {
        compose.waitForIdle()
        val bitmap = InstrumentationRegistry.getInstrumentation().uiAutomation.takeScreenshot()
        assertNotNull(bitmap)
        val storage = PlatformTestStorageRegistry.getInstance()
        assertTrue(storage.openOutputFile(name).use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) })
    }

    private fun inSheet(text: String) = compose.onNode(hasText(text) and hasAnyAncestor(hasTestTag(FORM_SHEET)))

    /** ADR 0045: o "Novo evento" sobe numa folha, com o "Salvar" embaixo na largura toda. */
    @Test
    fun novoEvento() {
        show(family)
        compose.onNodeWithContentDescription("Novo evento").performClick()
        compose.onNodeWithTag(FORM_SHEET).assertExists()
        compose.onNodeWithText("Ex.: natação da Clara").assertExists()
        inSheet("Quando").assertExists()
        inSheet("Todos").assertExists()
        inSheet("Salvar").assertIsDisplayed()
        // A Agenda continua embaixo da folha.
        compose.onNodeWithText("Semana de 07/06").assertExists()
        screen("agenda-novo.png")
        compose.onNodeWithContentDescription("Título").performTextInput("Natação da Clara")
        compose.onNodeWithText("Repetição").performScrollTo().performClick()
        compose.onNodeWithText("Local e notas (opcional)").performScrollTo().performClick()
        compose.onNodeWithText("Ex.: natação da Clara").assertDoesNotExist()
        screen("agenda-novo-preenchido.png")
    }

    @Test
    fun novoEventoNoEscuro() {
        dark = true
        show(family)
        compose.onNodeWithContentDescription("Novo evento").performClick()
        inSheet("Salvar").assertIsDisplayed()
        screen("agenda-novo-escuro.png")
    }

    @Test
    fun salvarSemTituloAvisa() {
        show(family)
        compose.onNodeWithContentDescription("Novo evento").performClick()
        inSheet("Salvar").performClick()
        // Sem título não salva: a folha fica aberta e diz o que falta.
        compose.onNodeWithTag(FORM_SHEET).assertExists()
        inSheet("Dê um título ao evento.").assertIsDisplayed()
    }

    /** Segunda, 19/07/2027: o aniversário da Clara cai na quarta, junto com a natação. */
    @Test
    fun aniversario() {
        val born =
            family.people.map {
                if (it.id ==
                    "p-clara"
                ) {
                    it.copy(values = it.values + ("birth_date" to JsonPrimitive("2017-07-21")))
                } else {
                    it
                }
            }
        show(family.copy(people = born), Instant.parse("2027-07-19T15:00:00Z"))
        compose.onNodeWithText("Aniversário de Clara · 10 anos").assertExists()
        png("agenda-aniversario.png")
        compose.onNodeWithText("Aniversário de Clara · 10 anos").performScrollTo().performClick()
        compose.onNodeWithText("Calculado do nascimento. Para mudar, edite Clara em Família.").assertIsDisplayed()
        png("agenda-aniversario-detalhe.png", dialog = true)
        compose.onNodeWithText("Fechar").performClick()
        compose.onNodeWithText("Mês").performScrollTo().performClick()
        compose.onNodeWithText("Julho de 2027").assertExists()
        compose.onNodeWithContentDescription("quarta, 21/07, 2 eventos").performScrollTo().performClick()
        png("agenda-aniversario-mes.png")
    }

    /** Vindo de Pessoa: abre o Dia pedido e tira o filtro, que podia esconder o que foi tocado. */
    @Test
    fun saltoParaODia() {
        var filter: AgendaFilter? = null
        var jumped = false
        val actions =
            AgendaActions(
                refresh = {},
                dismissNotice = {},
                saveEvents = {},
                filter = { filter = it },
                saveTag = { _, _, _ -> },
                deleteTag = { _, _ -> },
            )
        compose.setContent {
            LarTheme {
                AgendaContent(
                    family,
                    false,
                    NOW,
                    ZoneId.of("America/Sao_Paulo"),
                    actions,
                    jumpTo = "2027-06-12",
                    jumped = { jumped = true },
                )
            }
        }
        compose.onNodeWithText("Jantar na avó").assertIsDisplayed()
        // A natação é de quarta: na Semana apareceria, no Dia 12 não.
        compose.onNodeWithText("Natação da Clara").assertDoesNotExist()
        compose.runOnIdle {
            assertEquals(AgendaFilter(), filter)
            assertTrue(jumped)
        }
    }

    @Test
    fun semNada() {
        show(family.copy(events = emptyList()))
        compose.onNodeWithText("Comece pelo que se repete: aulas, consultas, reuniões.").assertIsDisplayed()
        png("agenda-vazia.png")
    }

    @Test
    fun agendaNoEscuro() {
        dark = true
        show(family)
        png("agenda-semana-escuro.png")
    }
}
