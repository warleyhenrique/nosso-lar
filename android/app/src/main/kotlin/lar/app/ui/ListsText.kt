package lar.app.ui

import androidx.annotation.DrawableRes
import lar.app.R

// Os textos e ícones da tela de Listas que dá para testar sem desenhar.

/** A contagem do alto da lista (glossário, "Para pegar"). */
internal fun listSummary(
    open: Int,
    picked: Int,
): String = "$open para pegar, $picked ${if (picked == 1) "pego" else "pegos"}"

/** A linha de apoio de um item: quantidade, quem marcou e quem pediu. */
internal fun itemSupport(
    quantity: String?,
    checkedByName: String?,
    requesterName: String?,
): String? =
    listOfNotNull(
        quantity?.takeIf { it.isNotBlank() },
        checkedByName,
        requesterName?.let { "pedido por $it" },
    ).joinToString(" · ").ifEmpty { null }

/** O ícone guardado na lista (tokens.md, Ícones); o que não for conhecido vira `list`. */
@DrawableRes
internal fun listSymbol(icon: String?): Int =
    when (icon) {
        "cart" -> R.drawable.ms_shopping_cart
        "pill" -> R.drawable.ms_medication
        "gift" -> R.drawable.ms_redeem
        "suitcase" -> R.drawable.ms_luggage
        "home" -> R.drawable.ms_home
        else -> R.drawable.ms_list
    }

internal fun pickedTitle(count: Int): String = "Pegos ($count)"
