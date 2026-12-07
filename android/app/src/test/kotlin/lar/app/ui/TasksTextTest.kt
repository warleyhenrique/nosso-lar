package lar.app.ui

import java.time.LocalDate
import java.time.LocalTime
import kotlin.test.Test
import kotlin.test.assertEquals

private val TODAY = LocalDate.of(2027, 6, 10)

class TasksTextTest {
    @Test
    fun `o prazo em palavras`() {
        assertEquals("hoje", dueText(TODAY, null, TODAY))
        assertEquals("amanhã às 18:00", dueText(TODAY.plusDays(1), LocalTime.of(18, 0), TODAY))
        assertEquals("ontem", dueText(TODAY.minusDays(1), null, TODAY))
        assertEquals("qui, 17/06", dueText(TODAY.plusDays(7), null, TODAY))
        assertEquals("seg, 03/01/2028", dueText(LocalDate.of(2028, 1, 3), null, TODAY))
    }

    @Test
    fun `contagens e nomes`() {
        assertEquals("1 aberta", openSummary(1))
        assertEquals("3 abertas", openSummary(3))
        assertEquals("Feitas (2)", doneTitle(2))
        assertEquals("Nada com Bruno.", nothingWith("Bruno"))
        assertEquals("feito por Ana", doneByText("Ana"))
    }
}
