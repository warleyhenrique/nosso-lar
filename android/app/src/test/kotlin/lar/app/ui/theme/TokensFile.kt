package lar.app.ui.theme

import java.io.File

/** Lê `docs/design/tokens.md` (caminho vem do Gradle). */
internal object TokensFile {
    val text: String by lazy { File(requireNotNull(System.getProperty("lar.tokens"))).readText() }
    val lines: List<String> get() = text.lines()

    /** O texto de uma seção `## Título`, até a próxima. */
    fun section(title: String): String {
        val start = text.indexOf("\n## $title")
        require(start >= 0) { "Seção sem título: $title" }
        val end = text.indexOf("\n## ", start + 4).takeIf { it >= 0 } ?: text.length
        return text.substring(start, end)
    }

    /** Linhas de tabela de uma seção, já separadas em colunas sem as barras. */
    fun rows(title: String): List<List<String>> =
        section(title)
            .lines()
            .filter { it.startsWith("|") && !it.startsWith("|---") }
            .map { row -> row.trim('|').split("|").map { it.trim() } }
}
