package lar.app.ui.kit

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.minimumInteractiveComponentSize
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp
import lar.app.ui.theme.LarTheme

/** Filtro (grupos da Família, papel): o escolhido fica em `primary`. */
@Composable
fun LarFilterChip(
    text: String,
    selected: Boolean,
    onClick: () -> Unit,
    /** `Checkbox` quando dá para marcar mais de um. */
    role: Role = Role.RadioButton,
) {
    val scheme = MaterialTheme.colorScheme
    Surface(
        modifier =
            Modifier
                .minimumInteractiveComponentSize()
                .clip(CircleShape)
                .selectable(selected = selected, role = role, onClick = onClick),
        shape = CircleShape,
        color = if (selected) scheme.primary else scheme.surfaceContainer,
        contentColor = if (selected) scheme.onPrimary else scheme.onSurface,
    ) {
        Box(
            Modifier.heightIn(min = 36.dp).padding(horizontal = LarTheme.spacing.md),
            contentAlignment = Alignment.Center,
        ) {
            Text(text, style = MaterialTheme.typography.labelMedium)
        }
    }
}
