package lar.app

import lar.app.settings.BackupSummary
import lar.app.settings.backupLines
import lar.app.settings.decimalSize
import lar.app.settings.diskText
import lar.app.settings.packBackup
import lar.app.settings.unpackBackup
import java.time.Instant
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

// Critérios de docs/modulos/ajustes.md.
class SettingsRulesTest {
    /** Quinta, 10/06/2027, 09:00 na casa. */
    private val now = Instant.parse("2027-06-10T12:00:00Z")

    private val example =
        BackupSummary(
            finishedAt = "2027-06-10T06:07:12Z",
            ok = true,
            b2Ok = true,
            b2LastOkAt = "2027-06-10T06:06:40Z",
            b2SizeBytes = 3_221_225_472,
            hdLastOkAt = "2027-06-01T06:07:02Z",
            restoreTestedOn = "2027-04-02",
            diskUsedPct = 41,
        )

    @Test
    fun `os textos do exemplo`() {
        assertEquals(
            listOf("hoje às 03:07", "3,2 GB de 10 GB grátis", "última cópia em 01/06", "02/04/2027"),
            backupLines(example, now).map { it.second },
        )
        assertEquals("41% usado (no backup de hoje às 03:07)", diskText(example, now))
    }

    @Test
    fun `falha, copia antiga e o que nunca houve`() {
        val never = BackupSummary(finishedAt = "2027-06-09T06:07:00Z", ok = false, b2Ok = false)
        assertEquals(
            listOf("falhou ontem às 03:07", "ainda sem cópia", "ainda sem cópia", "nenhum anotado"),
            backupLines(never, now).map { it.second },
        )
        assertNull(diskText(never, now))
        val old = never.copy(finishedAt = "2027-06-08T06:07:00Z", b2LastOkAt = "2027-06-07T06:00:00Z")
        assertEquals(
            listOf("falhou 08/06 às 03:07", "falhou; última cópia em 07/06"),
            backupLines(old, now).take(2).map { it.second },
        )
    }

    @Test
    fun `data impossivel no arquivo vira nenhum anotado`() {
        val wrong = example.copy(restoreTestedOn = "2027-02-30")
        assertEquals("nenhum anotado", backupLines(wrong, now).last().second)
    }

    @Test
    fun `tamanho decimal, como o aviso dos 10 GB conta`() {
        assertEquals("10,0 GB", decimalSize(10_000_000_001))
        assertEquals("512 MB", decimalSize(512_000_000))
        assertEquals("2 KB", decimalSize(2_000))
    }

    @Test
    fun `guarda e le de volta, e lixo nao vira dado`() {
        assertEquals(example, unpackBackup(packBackup(example)))
        val bare = BackupSummary(finishedAt = "2027-06-10T06:07:12Z", ok = false, b2Ok = false)
        assertEquals(bare, unpackBackup(packBackup(bare)))
        assertNull(unpackBackup(null))
        assertNull(unpackBackup("lixo"))
        assertNull(unpackBackup("{}"))
    }
}
