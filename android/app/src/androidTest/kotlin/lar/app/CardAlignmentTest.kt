package lar.app

import androidx.compose.foundation.layout.Column
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.getBoundsInRoot
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.test.ext.junit.runners.AndroidJUnit4
import lar.app.ui.kit.LarButton
import lar.app.ui.kit.LarButtonSize
import lar.app.ui.kit.LarButtonVariant
import lar.app.ui.kit.LarCard
import lar.app.ui.kit.LarCheckbox
import lar.app.ui.kit.ListRow
import lar.app.ui.kit.ghostEdge
import lar.app.ui.theme.LarIcon
import lar.app.ui.theme.LarTheme
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import kotlin.test.assertTrue

/** docs/design/componentes.md: dentro do cartão, tudo na mesma margem e na mesma coluna. */
@RunWith(AndroidJUnit4::class)
class CardAlignmentTest {
    @get:Rule
    val compose = createComposeRule()

    private fun assertNear(
        expected: Dp,
        actual: Dp,
        what: String,
        slack: Dp = 1.dp,
    ) = assertTrue(actual - expected <= slack && expected - actual <= slack, "$what: $actual, não $expected")

    @Test
    fun asLinhasAlinham() {
        compose.setContent {
            LarTheme {
                Column {
                    LarCard(Modifier.testTag("cartao")) {
                        ListRow("Sem nada")
                        ListRow("Com ícone", leading = { LarIcon(R.drawable.ms_description, null) })
                        ListRow("Com caixa", control = true, leading = { LarCheckbox(false, {}) })
                        ListRow(
                            "Com botão",
                            trailing = {
                                LarButton(
                                    "Ver",
                                    {},
                                    Modifier.ghostEdge(atEnd = true).testTag("ver"),
                                    variant = LarButtonVariant.Ghost,
                                    size = LarButtonSize.Sm,
                                )
                            },
                        )
                    }
                    ListRow("Fora do cartão")
                }
            }
        }
        val card = compose.onNodeWithTag("cartao").getBoundsInRoot()

        fun left(text: String) = compose.onNodeWithText(text, useUnmergedTree = true).getBoundsInRoot().left

        assertNear(16.dp, left("Sem nada") - card.left, "sem nada")
        assertNear(56.dp, left("Com ícone") - card.left, "com ícone")
        assertNear(56.dp, left("Com caixa") - card.left, "com caixa")
        assertNear(0.dp, left("Fora do cartão") - card.left, "fora do cartão")
        val label = compose.onNodeWithText("Ver", useUnmergedTree = true).getBoundsInRoot()
        // O Material dá largura mínima ao botão: o rótulo curto sobra um pouco para dentro.
        assertNear(16.dp, card.right - label.right, "fim do botão", slack = 4.dp)
    }
}
