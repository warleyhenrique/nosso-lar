package lar.app.ui.kit

import androidx.annotation.DrawableRes
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import lar.app.ui.theme.LarIcon
import lar.app.ui.theme.LarTheme

enum class LarButtonVariant { Primary, Secondary, Ghost, Danger }

/** `Lg` é o botão principal de formulário e de folha, embaixo e na largura toda (ADR 0045). */
enum class LarButtonSize { Md, Sm, Lg }

private val ButtonPadding = LarTheme.spacing.md

/** Ghost na beira do conteúdo: o rótulo cai na linha do texto, e só o fundo do toque avança na margem. */
fun Modifier.ghostEdge(atEnd: Boolean = false): Modifier = offset(x = if (atEnd) ButtonPadding else -ButtonPadding)

/** docs/design/componentes.md, Botão: pílula; `Sm` só dentro de linha. */
@Composable
fun LarButton(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    variant: LarButtonVariant = LarButtonVariant.Primary,
    size: LarButtonSize = LarButtonSize.Md,
    enabled: Boolean = true,
    @DrawableRes icon: Int? = null,
) {
    val scheme = MaterialTheme.colorScheme
    val (container, content) =
        when (variant) {
            LarButtonVariant.Primary -> scheme.primary to scheme.onPrimary
            LarButtonVariant.Secondary -> scheme.secondaryContainer to scheme.onSecondaryContainer
            LarButtonVariant.Ghost -> Color.Transparent to scheme.primary
            LarButtonVariant.Danger -> scheme.errorContainer to scheme.onErrorContainer
        }
    Button(
        onClick = onClick,
        modifier =
            modifier.heightIn(
                min =
                    when (size) {
                        LarButtonSize.Lg -> 52.dp
                        LarButtonSize.Md -> 48.dp
                        LarButtonSize.Sm -> 36.dp
                    },
            ),
        enabled = enabled,
        shape = CircleShape,
        colors =
            ButtonDefaults.buttonColors(
                containerColor = container,
                contentColor = content,
                disabledContainerColor =
                    if (container ==
                        Color.Transparent
                    ) {
                        container
                    } else {
                        container.copy(alpha = 0.5f)
                    },
                disabledContentColor = content.copy(alpha = 0.5f),
            ),
        contentPadding = PaddingValues(horizontal = ButtonPadding),
    ) {
        if (icon != null) {
            LarIcon(icon, null, Modifier.size(20.dp))
            Spacer(Modifier.width(LarTheme.spacing.sm))
        }
        Text(text, style = MaterialTheme.typography.labelLarge)
    }
}
