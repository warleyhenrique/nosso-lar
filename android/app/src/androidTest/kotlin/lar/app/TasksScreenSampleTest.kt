package lar.app

import android.graphics.Bitmap
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.Surface
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.io.PlatformTestStorageRegistry
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import lar.app.people.idList
import lar.app.sync.LocalRow
import lar.app.ui.AppBottomBar
import lar.app.ui.TaskActions
import lar.app.ui.TasksContent
import lar.app.ui.theme.LarTheme
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import java.time.Instant
import kotlin.test.assertTrue

/** Quinta, 10/06/2027, 12:00 na casa. */
private val NOW = Instant.parse("2027-06-10T15:00:00Z")

private fun row(
    id: String,
    vararg values: Pair<String, String>,
) = LocalRow(id, values.associate { (field, value) -> field to JsonPrimitive(value) })

private fun task(
    title: String,
    tag: String,
    vararg values: Pair<String, String>,
): LocalRow {
    val fields = mutableMapOf<String, JsonElement>("title" to JsonPrimitive(title), "tag_ids" to idList(listOf(tag)))
    values.forEach { (field, value) -> fields[field] = JsonPrimitive(value) }
    return LocalRow("t-$title", fields)
}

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
        users = listOf(row("u-ana", "person_id" to "p-ana"), row("u-bruno", "person_id" to "p-bruno")),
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
        tasks =
            listOf(
                task(
                    "Levar o lixo reciclável",
                    "e-casa",
                    "assignee_person_id" to "p-bruno",
                    "due_date" to "2027-06-10",
                    "due_time" to "18:00",
                ),
                task(
                    "Assinar a agenda escolar",
                    "e-escola",
                    "assignee_person_id" to "p-ana",
                    "due_date" to "2027-06-09",
                ),
                task("Arrumar a mochila", "e-escola", "assignee_person_id" to "p-clara", "due_date" to "2027-06-11"),
                task(
                    "Dar comida ao cachorro",
                    "e-casa",
                    "assignee_group_id" to "g-filhos",
                    "due_date" to "2027-06-10",
                    "done_at" to "2027-06-10T11:00:00Z",
                    "done_by" to "u-ana",
                ),
            ),
    )

private val nothing =
    TaskActions(
        refresh = {},
        dismissNotice = {},
        save = { _, _, _ -> },
        delete = { _, _ -> },
        mark = { _, _ -> },
        skip = {},
        unmark = {},
    )

/** Desenha a tela de Tarefas num Android de verdade e guarda os PNGs para o Warley conferir. */
@RunWith(AndroidJUnit4::class)
class TasksScreenSampleTest {
    @get:Rule
    val compose = createComposeRule()

    private var dark = false

    private fun show(state: HomeState) {
        compose.setContent {
            LarTheme(dark) {
                Surface(Modifier.fillMaxSize()) {
                    Column {
                        Box(Modifier.weight(1f)) {
                            TasksContent(state, false, NOW, nothing)
                        }
                        AppBottomBar("tasks") {}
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
    fun porPessoa() {
        show(family)
        compose.onNodeWithText("3 abertas").assertIsDisplayed()
        compose.onNodeWithText("Atrasada: ontem").assertExists()
        compose.onNodeWithContentDescription("Nova tarefa").assertExists()
        compose.onNodeWithContentDescription("Feita: Levar o lixo reciclável").assertExists()
        png("tarefas.png")
        compose.onNodeWithText("Feitas (1)").performScrollTo().performClick()
        compose.onNodeWithText("feito por Ana").performScrollTo().assertIsDisplayed()
        png("tarefas-feitas.png")
    }

    @Test
    fun porData() {
        show(family)
        compose.onNodeWithText("Por data").performClick()
        compose.onNodeWithText("Atrasadas").assertExists()
        compose.onNodeWithText("Amanhã").assertExists()
        png("tarefas-por-data.png")
    }

    @Test
    fun detalheENovaTarefa() {
        show(family)
        compose.onNodeWithText("Assinar a agenda escolar").performClick()
        compose.onNodeWithText("Quem faz: Ana").assertIsDisplayed()
        compose.onNodeWithText("Fechar").performClick()
        compose.onNodeWithContentDescription("Nova tarefa").performClick()
        compose.onNodeWithText("O que fazer").assertExists()
        compose.onNodeWithText("Ninguém").assertExists()
        compose.onNodeWithText("Escolher data").assertExists()
        png("tarefas-nova.png")
    }

    @Test
    fun novaPeloHojeNaoHerdaAEdicao() {
        var startNew by mutableStateOf(false)
        compose.setContent {
            LarTheme { TasksContent(family, false, NOW, nothing, startNew = startNew, started = { startNew = false }) }
        }
        compose.onNodeWithText("Assinar a agenda escolar").performClick()
        compose.onNodeWithText("Editar").performClick()
        compose.onNodeWithText("Editar tarefa").assertExists()
        startNew = true
        compose.onNodeWithText("Nova tarefa").assertExists()
        compose.onNodeWithText("Assinar a agenda escolar").assertDoesNotExist()
    }

    @Test
    fun criancaSoMarca() {
        show(family.copy(role = "child", userId = "u-clara", tasks = family.tasks.drop(2)))
        compose.onNodeWithContentDescription("Nova tarefa").assertDoesNotExist()
        compose.onAllNodesWithText("Nada com Ana.").assertCountEquals(0)
        png("tarefas-crianca.png")
    }

    @Test
    fun comRepeticao() {
        val weekly = JsonObject(mapOf("freq" to JsonPrimitive("weekly"), "interval" to JsonPrimitive(1)))
        val trash =
            task("Levar o lixo reciclável", "e-casa", "due_date" to "2027-06-03")
                .let { it.copy(values = it.values + ("recurrence" to weekly)) }
        val done =
            row(
                "c-1",
                "task_id" to trash.id,
                "occurrence_date" to "2027-06-03",
                "skipped" to "false",
                "done_at" to "2027-06-10T11:00:00Z",
                "done_by" to "u-ana",
            )
        show(family.copy(tasks = listOf(trash), completions = listOf(done)))
        compose.onNodeWithText("Toda semana").assertExists()
        compose.onNodeWithText("Feitas (1)").performScrollTo().performClick()
        compose.onNodeWithText("qui, 03/06 · feito por Ana").performScrollTo().assertIsDisplayed()
        png("tarefas-repeticao.png")
        compose.onNodeWithContentDescription("Nova tarefa").performScrollTo().performClick()
        compose.onNodeWithText("Toda semana").performScrollTo().performClick()
        compose.onNodeWithText("Personalizar").performScrollTo().assertIsDisplayed()
        png("tarefas-repetir.png")
    }

    @Test
    fun detalheDaQueRepete() {
        val daily = JsonObject(mapOf("freq" to JsonPrimitive("daily"), "interval" to JsonPrimitive(1)))
        val dog =
            task("Dar comida ao cachorro", "e-casa", "due_date" to "2027-06-09")
                .let { it.copy(values = it.values + ("recurrence" to daily)) }
        show(family.copy(tasks = listOf(dog)))
        compose.onNodeWithText("Dar comida ao cachorro").performClick()
        compose.onNodeWithText("Repetição: Todo dia").assertIsDisplayed()
        compose.onNodeWithText("Pular esta").assertIsDisplayed()
    }

    @Test
    fun semNadaAberto() {
        // Feita há mais de 7 dias: não está aberta nem entre as recentes.
        show(family.copy(tasks = listOf(task("Arrumar a mochila", "e-escola", "done_at" to "2027-06-01T13:00:00Z"))))
        compose.onNodeWithText("Por data").performClick()
        compose.onNodeWithText("Nenhuma tarefa aberta.").assertIsDisplayed()
    }

    @Test
    fun semNenhuma() {
        show(family.copy(tasks = emptyList()))
        compose.onNodeWithText("Comece pelo que se repete: lixo, contas, mochila.").assertIsDisplayed()
        png("tarefas-vazia.png")
    }

    @Test
    fun tarefasNoEscuro() {
        dark = true
        show(family)
        png("tarefas-escuro.png")
    }
}
