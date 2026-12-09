package lar.app.ui.kit

import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics

/** Marca o texto como título: o TalkBack navega por títulos. */
fun Modifier.heading(): Modifier = semantics { heading() }
