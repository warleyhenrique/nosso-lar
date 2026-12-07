package lar.app.ui.kit

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import lar.app.R
import lar.app.ui.theme.LarIcon
import lar.app.ui.theme.LarTheme
import lar.app.ui.theme.PersonColors

/** As cores das pessoas (ou outras, em `colors`), em círculos. A escolhida tem a marca, não só a cor. */
@Composable
fun ColorPicker(
    tokens: List<String>,
    chosen: String,
    name: (String) -> String,
    onChoose: (String) -> Unit,
    colors: ((String) -> PersonColors)? = null,
) {
    Row(
        Modifier.selectableGroup(),
        horizontalArrangement = Arrangement.spacedBy(LarTheme.spacing.sm),
    ) {
        tokens.forEach { token ->
            val person = colors?.invoke(token) ?: LarTheme.colors.person(token)
            val label = name(token)
            Box(
                Modifier
                    .size(48.dp)
                    .selectable(selected = token == chosen, role = Role.RadioButton) { onChoose(token) }
                    .semantics { contentDescription = label }
                    .background(person.background, CircleShape)
                    .border(2.dp, person.ring, CircleShape),
                contentAlignment = Alignment.Center,
            ) {
                if (token == chosen) LarIcon(R.drawable.ms_check, null, tint = person.initial)
            }
        }
    }
}
