package lar.app.settings

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonObject
import lar.app.tasks.homeNow
import lar.app.update.newerRelease
import java.time.Instant
import java.time.LocalDate
import java.time.OffsetDateTime
import java.time.format.DateTimeFormatter
import java.util.Locale

// Regras de docs/modulos/ajustes.md, as mesmas da web (settings-rules.ts).

/** O último backup, como a casa manda. Nulo no que o arquivo de situação não tem. */
data class BackupSummary(
    val finishedAt: String,
    val ok: Boolean,
    val b2Ok: Boolean,
    val b2LastOkAt: String? = null,
    val b2SizeBytes: Long? = null,
    val hdLastOkAt: String? = null,
    val restoreTestedOn: String? = null,
    val diskUsedPct: Int? = null,
)

fun packBackup(backup: BackupSummary): String =
    JsonObject(
        mapOf(
            "finished_at" to JsonPrimitive(backup.finishedAt),
            "ok" to JsonPrimitive(backup.ok),
            "b2_ok" to JsonPrimitive(backup.b2Ok),
            "b2_last_ok_at" to (backup.b2LastOkAt?.let(::JsonPrimitive) ?: JsonNull),
            "b2_size_bytes" to (backup.b2SizeBytes?.let(::JsonPrimitive) ?: JsonNull),
            "hd_last_ok_at" to (backup.hdLastOkAt?.let(::JsonPrimitive) ?: JsonNull),
            "restore_tested_on" to (backup.restoreTestedOn?.let(::JsonPrimitive) ?: JsonNull),
            "disk_used_pct" to (backup.diskUsedPct?.let(::JsonPrimitive) ?: JsonNull),
        ),
    ).toString()

fun unpackBackup(packed: String?): BackupSummary? {
    if (packed == null) return null
    return runCatching {
        val fields = Json.parseToJsonElement(packed).jsonObject

        fun text(name: String) = (fields[name] as? JsonPrimitive)?.contentOrNull
        BackupSummary(
            finishedAt = checkNotNull(text("finished_at")),
            ok = text("ok") == "true",
            b2Ok = text("b2_ok") == "true",
            b2LastOkAt = text("b2_last_ok_at"),
            b2SizeBytes = text("b2_size_bytes")?.toLong(),
            hdLastOkAt = text("hd_last_ok_at"),
            restoreTestedOn = text("restore_tested_on"),
            diskUsedPct = text("disk_used_pct")?.toInt(),
        )
    }.getOrNull()
}

private val PT_BR = Locale.forLanguageTag("pt-BR")
private val CLOCK = DateTimeFormatter.ofPattern("HH:mm")
private val DAY_MONTH = DateTimeFormatter.ofPattern("dd/MM")
private val FULL_DAY = DateTimeFormatter.ofPattern("dd/MM/yyyy")

private fun at(instant: String) = homeNow(OffsetDateTime.parse(instant).toInstant())

/** "hoje às 03:07", "ontem às 03:07" ou "08/06 às 03:07", no fuso da casa. */
fun moment(
    instant: String,
    now: Instant,
): String {
    val then = at(instant)
    val today = homeNow(now).toLocalDate()
    val day =
        when (then.toLocalDate()) {
            today -> "hoje"
            today.minusDays(1) -> "ontem"
            else -> DAY_MONTH.format(then)
        }
    return "$day às ${CLOCK.format(then)}"
}

/** Em unidades decimais, como o B2 cobra e o aviso dos 10 GB conta. */
fun decimalSize(bytes: Long): String =
    when {
        bytes >= 1_000_000_000 -> String.format(PT_BR, "%.1f GB", bytes / 1e9)
        bytes >= 1_000_000 -> "${Math.round(bytes / 1e6)} MB"
        else -> "${Math.round(bytes / 1e3)} KB"
    }

/** As linhas do cartão Backup: o nome e o que se sabe. */
fun backupLines(
    backup: BackupSummary,
    now: Instant,
): List<Pair<String, String>> {
    val lastB2 = backup.b2LastOkAt?.let { DAY_MONTH.format(at(it)) }
    val size = backup.b2SizeBytes
    val b2 =
        when {
            !backup.b2Ok && lastB2 != null -> "falhou; última cópia em $lastB2"
            !backup.b2Ok || size == null -> "ainda sem cópia"
            else -> "${decimalSize(size)} de 10 GB grátis"
        }
    val hd = backup.hdLastOkAt?.let { "última cópia em ${DAY_MONTH.format(at(it))}" }
    // Uma data impossível no arquivo não derruba a tela.
    val restored = backup.restoreTestedOn?.let { runCatching { FULL_DAY.format(LocalDate.parse(it)) }.getOrNull() }
    val last = moment(backup.finishedAt, now)
    return listOf(
        "Último backup" to if (backup.ok) last else "falhou $last",
        "B2" to b2,
        "HD" to (hd ?: "ainda sem cópia"),
        "Teste de restauração" to (restored ?: "nenhum anotado"),
    )
}

/** Nulo quando o arquivo de situação não tem o uso do disco. */
fun diskText(
    backup: BackupSummary,
    now: Instant,
): String? = backup.diskUsedPct?.let { "$it% usado (no backup de ${moment(backup.finishedAt, now)})" }

/** "nome (número)" da versão publicada que o celular guardou. */
fun publishedText(packed: String?): String? =
    // Maior que zero: qualquer versão publicada.
    newerRelease(packed, 0)?.let { "${it.versionName} (${it.versionCode})" }
