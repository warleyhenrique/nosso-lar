package lar.app.ui

import java.io.File
import kotlin.test.Test
import kotlin.test.assertEquals

/** Ícone é o do Material Symbols (ADR 0039): nenhum emoji nem desenho feito de letra nas telas. */
class NoEmojiTest {
    @Test
    fun `sem emoji nas telas`() {
        val drawn = "≡▸▾☰".map { it.code }.toSet()
        val files = File("src/main/kotlin/lar/app/ui").walkTopDown().filter { it.extension == "kt" }
        val offenders =
            files
                .filter { file -> file.readText().codePoints().anyMatch { it >= 0x1F300 || it in drawn } }
                .map { it.name }
                .toList()
        assertEquals(emptyList(), offenders, "emoji ou símbolo de letra numa tela")
    }
}
