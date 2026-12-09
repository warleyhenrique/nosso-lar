package lar.app.ui.kit

import androidx.annotation.DrawableRes
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.RowScope
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationBarItemDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import lar.app.ui.theme.LarIcon
import lar.app.ui.theme.LarTheme

/** A barra de baixo do app. */
@Composable
fun BottomBar(content: @Composable RowScope.() -> Unit) {
    NavigationBar(containerColor = MaterialTheme.colorScheme.surfaceBright, content = content)
}

/** `soon`: o módulo ainda não tem tela (ADR 0039) e o item não responde. */
@Composable
fun RowScope.NavItem(
    @DrawableRes symbol: Int,
    label: String,
    selected: Boolean = false,
    soon: Boolean = false,
    onClick: () -> Unit = {},
) {
    val scheme = MaterialTheme.colorScheme
    NavigationBarItem(
        selected = selected,
        onClick = onClick,
        enabled = !soon,
        // O nome vem do rótulo.
        icon = { LarIcon(symbol, null) },
        label = {
            Column(horizontalAlignment = Alignment.CenterHorizontally) {
                Text(label, style = MaterialTheme.typography.labelSmall)
                if (soon) Text("em breve", style = MaterialTheme.typography.labelSmall)
            }
        },
        colors =
            NavigationBarItemDefaults.colors(
                selectedIconColor = LarTheme.colors.onPastelButter,
                selectedTextColor = scheme.primary,
                indicatorColor = LarTheme.colors.pastelButter,
                unselectedIconColor = scheme.onSurfaceVariant,
                unselectedTextColor = scheme.onSurfaceVariant,
                disabledIconColor = scheme.onSurfaceVariant.copy(alpha = 0.5f),
                disabledTextColor = scheme.onSurfaceVariant.copy(alpha = 0.5f),
            ),
    )
}
