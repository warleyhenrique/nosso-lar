package lar.app

import android.graphics.Bitmap
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.Surface
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isSelected
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithContentDescription
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTextInput
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.io.PlatformTestStorageRegistry
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonPrimitive
import lar.app.sync.LocalRow
import lar.app.ui.AppBottomBar
import lar.app.ui.ListActions
import lar.app.ui.ListsContent
import lar.app.ui.theme.LarTheme
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import kotlin.test.assertTrue

private fun row(
    id: String,
    vararg values: Pair<String, Any>,
) = LocalRow(
    id,
    values.associate { (field, value) ->
        val json: JsonElement =
            when (value) {
                is Boolean -> JsonPrimitive(value)
                is Number -> JsonPrimitive(value)
                else -> JsonPrimitive(value.toString())
            }
        field to json
    },
)

private fun item(
    list: String,
    text: String,
    position: Int,
    vararg more: Pair<String, Any>,
) = row("i-$text", "list_id" to list, "text" to text, "position" to position, *more)

/** A família de exemplo (docs/familia-de-exemplo.md), com o café já pego pelo Bruno. */
private val family =
    HomeState(
        people =
            listOf(
                row("p-ana", "nickname" to "Ana", "color" to "person.5"),
                row("p-bruno", "nickname" to "Bruno", "color" to "person.2"),
                row("p-clara", "nickname" to "Clara", "color" to "person.4"),
            ),
        groups = emptyList(),
        users = listOf(row("u-ana", "person_id" to "p-ana"), row("u-bruno", "person_id" to "p-bruno")),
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
                row("l-mercado", "name" to "Mercado", "icon" to "cart", "kind" to "shopping", "position" to 0),
                row("l-farmacia", "name" to "Farmácia", "icon" to "pill", "kind" to "shopping", "position" to 1),
            ),
        items =
            listOf(
                item("l-mercado", "leite", 0),
                item("l-mercado", "pão", 1),
                // A quantidade vai no texto (ADR 0045).
                item("l-mercado", "banana 6", 2),
                item("l-mercado", "iogurte", 3, "requested_by_person_id" to "p-clara"),
                item("l-mercado", "café", 4, "checked" to true, "checked_by" to "u-bruno"),
                item("l-farmacia", "protetor solar", 0),
            ),
        lastList = "l-mercado",
        favorites = listOf("leite", "pão", "ovos", "café").map { row("f-$it", "list_id" to "l-mercado", "text" to it) },
    )

private val nothing =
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

/** Desenha a tela de Listas num Android de verdade e guarda os PNGs para o Warley conferir. */
@RunWith(AndroidJUnit4::class)
class ListsScreenSampleTest {
    @get:Rule
    val compose = createComposeRule()

    private var dark = false

    private fun show(state: HomeState) {
        compose.setContent {
            LarTheme(dark) {
                Surface(Modifier.fillMaxSize()) {
                    Column {
                        Box(Modifier.weight(1f)) {
                            ListsContent(state, false, emptySet(), null, nothing)
                        }
                        AppBottomBar("lists") {}
                    }
                }
            }
        }
    }

    private fun png(name: String) {
        val bitmap = compose.onRoot().captureToImage().asAndroidBitmap()
        val storage = PlatformTestStorageRegistry.getInstance()
        assertTrue(storage.openOutputFile(name).use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) })
    }

    @Test
    fun listaDeMercado() {
        show(family)
        compose.onNodeWithText("4 para pegar, 1 pego.").assertIsDisplayed()
        compose.onNode(hasText("Mercado") and isSelected()).assertExists()
        compose.onNodeWithText("Farmácia").assertExists()
        compose.onNodeWithText("pedido por Clara", substring = true).assertExists()
        compose.onNodeWithContentDescription("Adicionar").assertIsDisplayed()
        compose.onNodeWithText("banana 6").assertExists()
        compose.onNodeWithText("Quantidade").assertDoesNotExist()
        // "Sempre compramos": o que não está aberto. O leite só aparece como item.
        compose.onNodeWithText("ovos").assertExists()
        compose.onNodeWithText("café").assertExists()
        compose.onAllNodesWithText("leite").assertCountEquals(1)
        png("listas.png")
    }

    @Test
    fun pegosAbertos() {
        show(family)
        compose.onNodeWithText("Pegos · 1").performScrollTo().performClick()
        // O café aparece no chip e no item pego, com quem pegou.
        compose.onAllNodesWithText("café").assertCountEquals(2)
        compose.onNodeWithText("Bruno").assertExists()
        compose.onAllNodesWithText("café")[1].performScrollTo()
        png("listas-pegos.png")
    }

    @Test
    fun itemRepetidoNaoEntra() {
        show(family)
        // O único campo da tela é o de adicionar, preso embaixo.
        compose.onNode(hasSetTextAction()).performTextInput("Leite")
        compose.onNodeWithContentDescription("Adicionar").performClick()
        compose.onNodeWithText("leite já está na lista").assertIsDisplayed()
        compose.onNodeWithText("Somar", substring = true).assertDoesNotExist()
        compose.onNodeWithText("Entendi").performClick()
        compose.onNodeWithText("leite já está na lista").assertDoesNotExist()
        // O texto fica no campo para quem quiser mudar.
        compose.onNode(hasSetTextAction() and hasText("Leite")).assertExists()
    }

    @Test
    fun semConexao() {
        show(family.copy(failed = true, pending = 2))
        compose.onNodeWithText("Sem conexão com a casa. 2 mudanças esperando a VPN.").assertIsDisplayed()
        png("listas-sem-conexao.png")
    }

    @Test
    fun criancaSoPede() {
        show(family.copy(role = "child", userId = "u-clara"))
        compose.onNodeWithContentDescription("Nova lista").assertDoesNotExist()
        compose.onNodeWithText("Limpar pegos").assertDoesNotExist()
        compose.onAllNodesWithContentDescription("Arrastar para mudar a ordem").assertCountEquals(0)
        compose.onNodeWithContentDescription("Adicionar").assertExists()
        png("listas-crianca.png")
    }

    @Test
    fun listasNoEscuro() {
        dark = true
        show(family)
        png("listas-escuro.png")
    }
}
