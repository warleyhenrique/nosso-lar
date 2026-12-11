package lar.app.data

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.long
import kotlinx.serialization.json.longOrNull
import lar.app.files.PHOTO
import lar.app.reminders.FROM_MEDICATION
import lar.app.reminders.ReminderData
import lar.app.sync.APPOINTMENT
import lar.app.sync.ATTACHMENT
import lar.app.sync.DOCUMENT
import lar.app.sync.DOCUMENT_TYPE
import lar.app.sync.DOSE
import lar.app.sync.EMERGENCY_CARD
import lar.app.sync.EVENT
import lar.app.sync.EVENT_EXCEPTION
import lar.app.sync.EXAM
import lar.app.sync.GROUP
import lar.app.sync.HEALTH_PROFESSIONAL
import lar.app.sync.HEALTH_PROFILE
import lar.app.sync.KEEP_OFFLINE
import lar.app.sync.LIST
import lar.app.sync.LIST_FAVORITE
import lar.app.sync.LIST_ITEM
import lar.app.sync.LocalRow
import lar.app.sync.MEDICATION
import lar.app.sync.PERSON
import lar.app.sync.PendingMutation
import lar.app.sync.REMINDER
import lar.app.sync.REMINDER_ACK
import lar.app.sync.SyncStore
import lar.app.sync.TAG
import lar.app.sync.TASK
import lar.app.sync.TASK_COMPLETION
import lar.app.sync.USER
import lar.app.sync.VACCINATION
import java.util.concurrent.Callable

object MetaKeys {
    const val CURSOR = "sync.cursor"
    const val LAST_OK = "sync.last_ok_at"
    const val FAILED = "sync.last_failed"
    const val NOTICE = "sync.notice"

    /** A última lista aberta. */
    const val LAST_LIST = "lists.last"

    /** O papel de quem usa este celular, perguntado à casa a cada sync. */
    const val ROLE = "me.role"
    const val USER_ID = "me.user_id"

    /** "0" desliga o aviso de aniversário neste celular. */
    const val BIRTHDAYS = "reminders.birthdays"

    /** O filtro da Agenda. */
    const val AGENDA_PERSON = "agenda.person"
    const val AGENDA_TAG = "agenda.tag"

    /** Quanto os arquivos podem ocupar neste celular, em bytes. */
    const val FILE_LIMIT = "files.limit"

    /** "1": o Hoje em "Só eu". */
    const val TODAY_ONLY_ME = "today.only_me"

    /** Os avisos do servidor que o admin viu por último, e quando. */
    const val SERVER_STATUS = "server.alerts"
    const val SERVER_STATUS_AT = "server.alerts_at"

    /** O último backup que veio junto, como `packBackup` guarda. */
    const val SERVER_BACKUP = "server.backup"

    /** A versão do app publicada na casa, como `packRelease` guarda. */
    const val APP_RELEASE = "app.release"

    /** O número da versão que a casa recusou por ser antiga. */
    const val UPDATE_REQUIRED = "app.refused_code"
}

private val TEXT_FIELDS =
    listOf("name", "nickname", "birth_date", "kinship", "phone", "color", "notes", PHOTO)

/** O mapa de versões sem a da foto (migração 3 para 4). */
fun withoutPhotoVersion(versions: String): String = JsonObject(parse(versions) - PHOTO).toString()

/** A coluna `person_id` do documento: um id solto (app até o 250) ou uma lista JSON. Sempre devolve a lista. */
fun documentPeopleJson(stored: String): String =
    when {
        stored.isBlank() -> "[]"
        stored.trimStart().startsWith("[") -> stored
        else -> JsonArray(listOf(JsonPrimitive(stored))).toString()
    }

fun withoutRecurrenceVersion(versions: String): String = JsonObject(parse(versions) - "recurrence").toString()

private fun parse(json: String): JsonObject = Json.parseToJsonElement(json).jsonObject

private fun versionsOf(json: String) = parse(json).mapValues { it.value.jsonPrimitive.long }

private fun versionsJson(versions: Map<String, Long>) =
    JsonObject(versions.mapValues { JsonPrimitive(it.value) }).toString()

private fun MutableMap<String, JsonElement>.putText(
    field: String,
    value: String?,
) {
    if (value != null) put(field, JsonPrimitive(value))
}

/** Lista vazia é o mesmo que sem valor. */
private fun MutableMap<String, JsonElement>.putList(
    field: String,
    json: String,
) {
    val list = Json.parseToJsonElement(json).jsonArray
    if (list.isNotEmpty()) put(field, list)
}

private fun LocalRow.listJson(field: String): String = (values[field] ?: JsonArray(emptyList())).toString()

private fun LocalRow.flag(
    field: String,
    default: Boolean,
): Boolean = (values[field] as? JsonPrimitive)?.booleanOrNull ?: default

fun PersonEntity.toLocal(): LocalRow {
    val texts = listOf(name, nickname, birthDate, kinship, phone, color, notes, photoSha256)
    val values = mutableMapOf<String, JsonElement>()
    TEXT_FIELDS.zip(texts).forEach { (field, value) -> values.putText(field, value) }
    values["lives_here"] = JsonPrimitive(livesHere)
    values.putList("guardian_user_ids", guardianUserIds)
    return LocalRow(id, values, versionsOf(versions), parse(confirmed), isNew, rejection, PERSON)
}

fun GroupEntity.toLocal(): LocalRow {
    val values = mutableMapOf<String, JsonElement>()
    values.putText("name", name)
    values.putText("color", color)
    values.putList("member_person_ids", memberPersonIds)
    return LocalRow(id, values, versionsOf(versions), parse(confirmed), isNew, rejection, GROUP)
}

fun UserEntity.toLocal(): LocalRow {
    val values = mutableMapOf<String, JsonElement>()
    values.putText("person_id", personId)
    values.putText("login", login)
    values.putText("role", role)
    values["active"] = JsonPrimitive(active)
    return LocalRow(id, values, versionsOf(versions), parse(confirmed), isNew, rejection, USER)
}

private fun LocalRow.number(field: String): Double = (values[field] as? JsonPrimitive)?.doubleOrNull ?: 0.0

fun ListEntity.toLocal(): LocalRow {
    val values = mutableMapOf<String, JsonElement>()
    values.putText("name", name)
    values.putText("kind", kind)
    values.putText("icon", icon)
    values["position"] = JsonPrimitive(position)
    values["archived"] = JsonPrimitive(archived)
    return LocalRow(id, values, versionsOf(versions), parse(confirmed), isNew, rejection, LIST)
}

fun ListItemEntity.toLocal(): LocalRow {
    val values = mutableMapOf<String, JsonElement>()
    values.putText("list_id", listId)
    values.putText("text", text)
    values.putText("quantity", quantity)
    values["checked"] = JsonPrimitive(checked)
    values.putText("checked_by", checkedBy)
    values.putText("checked_at", checkedAt)
    values.putText("requested_by_person_id", requestedByPersonId)
    values["position"] = JsonPrimitive(position)
    return LocalRow(id, values, versionsOf(versions), parse(confirmed), isNew, rejection, LIST_ITEM)
}

fun ListFavoriteEntity.toLocal(): LocalRow {
    val values = mutableMapOf<String, JsonElement>()
    values.putText("list_id", listId)
    values.putText("text", text)
    values.putText("quantity", quantity)
    values["use_count"] = JsonPrimitive(useCount)
    return LocalRow(id, values, versionsOf(versions), parse(confirmed), isNew, rejection, LIST_FAVORITE)
}

fun TagEntity.toLocal(): LocalRow {
    val values = mutableMapOf<String, JsonElement>()
    values.putText("name", name)
    values.putText("color", color)
    values["builtin"] = JsonPrimitive(builtin)
    return LocalRow(id, values, versionsOf(versions), parse(confirmed), isNew, rejection, TAG)
}

fun DocumentTypeEntity.toLocal(): LocalRow {
    val values = mutableMapOf<String, JsonElement>()
    values.putText("name", name)
    noticeDays?.let { values["notice_days"] = JsonPrimitive(it) }
    values["builtin"] = JsonPrimitive(builtin)
    return LocalRow(id, values, versionsOf(versions), parse(confirmed), isNew, rejection, DOCUMENT_TYPE)
}

fun DocumentEntity.toLocal(): LocalRow {
    val values = mutableMapOf<String, JsonElement>()
    values.putList("person_ids", documentPeopleJson(personIds))
    values.putText("type_id", typeId)
    values.putText("title", title)
    values.putText("number", number)
    values.putText("issued_on", issuedOn)
    values.putText("expires_on", expiresOn)
    noticeDays?.let { values["notice_days"] = JsonPrimitive(it) }
    values.putText("notes", notes)
    return LocalRow(id, values, versionsOf(versions), parse(confirmed), isNew, rejection, DOCUMENT)
}

fun AttachmentEntity.toLocal(): LocalRow {
    val values = mutableMapOf<String, JsonElement>()
    values.putText("owner_kind", ownerKind)
    values.putText("owner_id", ownerId)
    values.putText("blob_id", blobId)
    values.putText("name", name)
    position?.let { values["position"] = JsonPrimitive(it) }
    values.putText("mime", mime)
    size?.let { values["size"] = JsonPrimitive(it) }
    values.putText("previous_blob_id", previousBlobId)
    values.putText("replaced_at", replacedAt)
    return LocalRow(id, values, versionsOf(versions), parse(confirmed), isNew, rejection, ATTACHMENT)
}

fun KeepOfflineEntity.toLocal(): LocalRow {
    val values = mutableMapOf<String, JsonElement>()
    values.putText("attachment_id", attachmentId)
    values.putText("user_id", userId)
    return LocalRow(id, values, versionsOf(versions), parse(confirmed), isNew, rejection, KEEP_OFFLINE)
}

private fun LocalRow.toAttachment() =
    AttachmentEntity(
        id = id,
        ownerKind = text("owner_kind") ?: "document",
        ownerId = text("owner_id").orEmpty(),
        blobId = text("blob_id").orEmpty(),
        name = text("name").orEmpty(),
        position = days("position"),
        mime = text("mime"),
        size = days("size"),
        previousBlobId = text("previous_blob_id"),
        replacedAt = text("replaced_at"),
        versions = versionsJson(versions),
        confirmed = JsonObject(confirmed).toString(),
        isNew = isNew,
        rejection = rejection,
    )

private fun LocalRow.toMark() =
    KeepOfflineEntity(
        id = id,
        attachmentId = text("attachment_id").orEmpty(),
        userId = text("user_id"),
        versions = versionsJson(versions),
        confirmed = JsonObject(confirmed).toString(),
        isNew = isNew,
        rejection = rejection,
    )

private fun LocalRow.days(field: String): Long? = (values[field] as? JsonPrimitive)?.longOrNull

private fun LocalRow.toDocumentType() =
    DocumentTypeEntity(
        id = id,
        name = text("name").orEmpty(),
        noticeDays = days("notice_days"),
        builtin = flag("builtin", false),
        versions = versionsJson(versions),
        confirmed = JsonObject(confirmed).toString(),
        isNew = isNew,
        rejection = rejection,
    )

private fun LocalRow.toDocument() =
    DocumentEntity(
        id = id,
        personIds = listJson("person_ids"),
        typeId = text("type_id").orEmpty(),
        title = text("title"),
        number = text("number"),
        issuedOn = text("issued_on"),
        expiresOn = text("expires_on"),
        noticeDays = days("notice_days"),
        notes = text("notes"),
        versions = versionsJson(versions),
        confirmed = JsonObject(confirmed).toString(),
        isNew = isNew,
        rejection = rejection,
    )

fun EmergencyCardEntity.toLocal(): LocalRow {
    val values = mutableMapOf<String, JsonElement>()
    values.putText("person_id", personId)
    values.putText("blood_type", bloodType)
    values.putText("allergies", allergies)
    values.putText("conditions", conditions)
    values.putText("insurance_document_id", insuranceDocumentId)
    values.putList("emergency_contacts", emergencyContacts)
    values["without_login"] = JsonPrimitive(withoutLogin)
    values.putList("medications", medications)
    return LocalRow(id, values, versionsOf(versions), parse(confirmed), isNew, rejection, EMERGENCY_CARD)
}

fun MedicationEntity.toLocal(): LocalRow {
    val values = mutableMapOf<String, JsonElement>()
    values.putText("person_id", personId)
    values.putText("name", name)
    values.putText("dose", dose)
    values.putList("times", times)
    values["as_needed"] = JsonPrimitive(asNeeded)
    minIntervalHours?.let { values["min_interval_hours"] = JsonPrimitive(it) }
    values.putText("starts_on", startsOn)
    values.putText("ends_on", endsOn)
    values["continuous"] = JsonPrimitive(continuous)
    values.putText("prescribed_by_id", prescribedById)
    values.putText("ended_at", endedAt)
    return LocalRow(id, values, versionsOf(versions), parse(confirmed), isNew, rejection, MEDICATION)
}

fun DoseEntity.toLocal(): LocalRow {
    val values = mutableMapOf<String, JsonElement>()
    values.putText("medication_id", medicationId)
    values.putText("scheduled_at", scheduledAt)
    values.putText("status", status)
    values.putText("by_user_id", byUserId)
    values.putText("at", at)
    return LocalRow(id, values, versionsOf(versions), parse(confirmed), isNew, rejection, DOSE)
}

private fun LocalRow.toMedication() =
    MedicationEntity(
        id = id,
        personId = text("person_id").orEmpty(),
        name = text("name").orEmpty(),
        dose = text("dose"),
        times = listJson("times"),
        asNeeded = flag("as_needed", false),
        minIntervalHours = (values["min_interval_hours"] as? JsonPrimitive)?.longOrNull,
        startsOn = text("starts_on"),
        endsOn = text("ends_on"),
        continuous = flag("continuous", false),
        prescribedById = text("prescribed_by_id"),
        endedAt = text("ended_at"),
        versions = versionsJson(versions),
        confirmed = JsonObject(confirmed).toString(),
        isNew = isNew,
        rejection = rejection,
    )

private fun LocalRow.toDose() =
    DoseEntity(
        id = id,
        medicationId = text("medication_id").orEmpty(),
        scheduledAt = text("scheduled_at"),
        status = text("status").orEmpty(),
        byUserId = text("by_user_id"),
        at = text("at"),
        versions = versionsJson(versions),
        confirmed = JsonObject(confirmed).toString(),
        isNew = isNew,
        rejection = rejection,
    )

fun HealthProfileEntity.toLocal(): LocalRow {
    val values = mutableMapOf<String, JsonElement>()
    values.putText("person_id", personId)
    values.putText("diet_restrictions", dietRestrictions)
    return LocalRow(id, values, versionsOf(versions), parse(confirmed), isNew, rejection, HEALTH_PROFILE)
}

fun HealthProfessionalEntity.toLocal(): LocalRow {
    val values = mutableMapOf<String, JsonElement>()
    values.putText("name", name)
    values.putText("specialty", specialty)
    values.putText("phone", phone)
    values.putText("location", location)
    values.putList("person_ids", personIds)
    return LocalRow(id, values, versionsOf(versions), parse(confirmed), isNew, rejection, HEALTH_PROFESSIONAL)
}

fun AppointmentEntity.toLocal(): LocalRow {
    val values = mutableMapOf<String, JsonElement>()
    values.putText("person_id", personId)
    values.putText("professional_id", professionalId)
    values.putText("starts_at", startsAt)
    values.putText("reason", reason)
    values.putText("notes", notes)
    values.putText("follow_up_of_id", followUpOfId)
    return LocalRow(id, values, versionsOf(versions), parse(confirmed), isNew, rejection, APPOINTMENT)
}

fun ExamEntity.toLocal(): LocalRow {
    val values = mutableMapOf<String, JsonElement>()
    values.putText("person_id", personId)
    values.putText("name", name)
    values.putText("status", status)
    values.putText("requested_by_professional_id", requestedByProfessionalId)
    values.putText("appointment_id", appointmentId)
    values.putText("scheduled_at", scheduledAt)
    values.putText("requested_on", requestedOn)
    values.putText("lab", lab)
    return LocalRow(id, values, versionsOf(versions), parse(confirmed), isNew, rejection, EXAM)
}

fun VaccinationEntity.toLocal(): LocalRow {
    val values = mutableMapOf<String, JsonElement>()
    values.putText("person_id", personId)
    values.putText("vaccine", vaccine)
    values.putText("dose_label", doseLabel)
    values.putText("applied_on", appliedOn)
    values.putText("due_on", dueOn)
    values.putText("calendar_key", calendarKey)
    values.putText("place", place)
    values.putText("lot", lot)
    values.putText("next_due_on", nextDueOn)
    return LocalRow(id, values, versionsOf(versions), parse(confirmed), isNew, rejection, VACCINATION)
}

private fun LocalRow.toVaccination() =
    VaccinationEntity(
        id = id,
        personId = text("person_id").orEmpty(),
        vaccine = text("vaccine").orEmpty(),
        doseLabel = text("dose_label"),
        appliedOn = text("applied_on"),
        dueOn = text("due_on"),
        calendarKey = text("calendar_key"),
        place = text("place"),
        lot = text("lot"),
        nextDueOn = text("next_due_on"),
        versions = versionsJson(versions),
        confirmed = JsonObject(confirmed).toString(),
        isNew = isNew,
        rejection = rejection,
    )

private fun LocalRow.toAppointment() =
    AppointmentEntity(
        id = id,
        personId = text("person_id").orEmpty(),
        professionalId = text("professional_id"),
        startsAt = text("starts_at"),
        reason = text("reason"),
        notes = text("notes"),
        followUpOfId = text("follow_up_of_id"),
        versions = versionsJson(versions),
        confirmed = JsonObject(confirmed).toString(),
        isNew = isNew,
        rejection = rejection,
    )

private fun LocalRow.toExam() =
    ExamEntity(
        id = id,
        personId = text("person_id").orEmpty(),
        name = text("name").orEmpty(),
        status = text("status"),
        requestedByProfessionalId = text("requested_by_professional_id"),
        appointmentId = text("appointment_id"),
        scheduledAt = text("scheduled_at"),
        requestedOn = text("requested_on"),
        lab = text("lab"),
        versions = versionsJson(versions),
        confirmed = JsonObject(confirmed).toString(),
        isNew = isNew,
        rejection = rejection,
    )

private fun LocalRow.toCard() =
    EmergencyCardEntity(
        id = id,
        personId = text("person_id").orEmpty(),
        bloodType = text("blood_type"),
        allergies = text("allergies"),
        conditions = text("conditions"),
        insuranceDocumentId = text("insurance_document_id"),
        emergencyContacts = listJson("emergency_contacts"),
        withoutLogin = flag("without_login", false),
        medications = listJson("medications"),
        versions = versionsJson(versions),
        confirmed = JsonObject(confirmed).toString(),
        isNew = isNew,
        rejection = rejection,
    )

private fun LocalRow.toProfile() =
    HealthProfileEntity(
        id = id,
        personId = text("person_id").orEmpty(),
        dietRestrictions = text("diet_restrictions"),
        versions = versionsJson(versions),
        confirmed = JsonObject(confirmed).toString(),
        isNew = isNew,
        rejection = rejection,
    )

private fun LocalRow.toProfessional() =
    HealthProfessionalEntity(
        id = id,
        name = text("name").orEmpty(),
        specialty = text("specialty"),
        phone = text("phone"),
        location = text("location"),
        personIds = listJson("person_ids"),
        versions = versionsJson(versions),
        confirmed = JsonObject(confirmed).toString(),
        isNew = isNew,
        rejection = rejection,
    )

fun TaskEntity.toLocal(): LocalRow {
    val values = mutableMapOf<String, JsonElement>()
    values.putText("title", title)
    values.putText("notes", notes)
    values.putText("assignee_person_id", assigneePersonId)
    values.putText("assignee_group_id", assigneeGroupId)
    values.putText("due_date", dueDate)
    values.putText("due_time", dueTime)
    values.putList("tag_ids", tagIds)
    values.putText("done_at", doneAt)
    values.putText("done_by", doneBy)
    recurrence?.let { values["recurrence"] = parse(it) }
    values.putText("source_kind", sourceKind)
    values.putText("source_id", sourceId)
    return LocalRow(id, values, versionsOf(versions), parse(confirmed), isNew, rejection, TASK)
}

fun TaskCompletionEntity.toLocal(): LocalRow {
    val values = mutableMapOf<String, JsonElement>()
    values.putText("task_id", taskId)
    values.putText("occurrence_date", occurrenceDate)
    values["skipped"] = JsonPrimitive(skipped)
    values.putText("done_at", doneAt)
    values.putText("done_by", doneBy)
    return LocalRow(id, values, versionsOf(versions), parse(confirmed), isNew, rejection, TASK_COMPLETION)
}

fun EventEntity.toLocal(): LocalRow {
    val values = mutableMapOf<String, JsonElement>()
    values.putText("title", title)
    values["all_day"] = JsonPrimitive(allDay)
    values.putText("starts_at", startsAt)
    values.putText("ends_at", endsAt)
    values.putText("start_date", startDate)
    values.putText("end_date", endDate)
    values.putText("timezone", timezone)
    values.putText("location", location)
    values.putText("notes", notes)
    values.putList("participant_ids", participantIds)
    values.putList("group_ids", groupIds)
    values.putList("tag_ids", tagIds)
    recurrence?.let { values["recurrence"] = parse(it) }
    values.putText("health_person_id", healthPersonId)
    values.putText("source_kind", sourceKind)
    values.putText("source_id", sourceId)
    return LocalRow(id, values, versionsOf(versions), parse(confirmed), isNew, rejection, EVENT)
}

fun EventExceptionEntity.toLocal(): LocalRow {
    val values = mutableMapOf<String, JsonElement>()
    values.putText("event_id", eventId)
    values.putText("occurrence_date", occurrenceDate)
    values["cancelled"] = JsonPrimitive(cancelled)
    values.putText("title", title)
    values.putText("starts_at", startsAt)
    values.putText("ends_at", endsAt)
    values.putText("start_date", startDate)
    values.putText("end_date", endDate)
    values.putText("location", location)
    values.putText("notes", notes)
    return LocalRow(id, values, versionsOf(versions), parse(confirmed), isNew, rejection, EVENT_EXCEPTION)
}

fun ReminderEntity.toLocal(): LocalRow {
    val values = mutableMapOf<String, JsonElement>()
    values.putText("title", title)
    values.putText("subject_person_id", subjectPersonId)
    values.putList("recipient_user_ids", recipientUserIds)
    values.putText("origin", origin)
    values.putText("linked_kind", linkedKind)
    values.putText("linked_id", linkedId)
    values.putText("fires_at", firesAt)
    values.putText("time_of_day", timeOfDay)
    values.putText("start_date", startDate)
    recurrence?.let { values["recurrence"] = parse(it) }
    leadMinutes?.let { values["lead_minutes"] = JsonPrimitive(it) }
    values.putText("timezone", timezone)
    values["active"] = JsonPrimitive(active)
    followupMinutes?.let { values["followup_minutes"] = JsonPrimitive(it) }
    values.putText("created_by", createdBy)
    return LocalRow(id, values, versionsOf(versions), parse(confirmed), isNew, rejection, REMINDER)
}

fun ReminderAckEntity.toLocal(): LocalRow {
    val values = mutableMapOf<String, JsonElement>()
    values.putText("reminder_id", reminderId)
    values.putText("occurrence_at", occurrenceAt)
    values.putText("action", action)
    values.putText("user_id", userId)
    values.putText("at", at)
    return LocalRow(id, values, versionsOf(versions), parse(confirmed), isNew, rejection, REMINDER_ACK)
}

private fun LocalRow.toReminder() =
    ReminderEntity(
        id = id,
        title = text("title"),
        subjectPersonId = text("subject_person_id"),
        recipientUserIds = listJson("recipient_user_ids"),
        origin = text("origin") ?: "manual",
        linkedKind = text("linked_kind"),
        linkedId = text("linked_id"),
        firesAt = text("fires_at"),
        timeOfDay = text("time_of_day"),
        startDate = text("start_date"),
        recurrence = (values["recurrence"] as? JsonObject)?.toString(),
        leadMinutes = (values["lead_minutes"] as? JsonPrimitive)?.longOrNull,
        timezone = text("timezone"),
        active = flag("active", true),
        followupMinutes = (values["followup_minutes"] as? JsonPrimitive)?.longOrNull,
        createdBy = text("created_by"),
        versions = versionsJson(versions),
        confirmed = JsonObject(confirmed).toString(),
        isNew = isNew,
        rejection = rejection,
    )

private fun LocalRow.toAck() =
    ReminderAckEntity(
        id = id,
        reminderId = text("reminder_id").orEmpty(),
        occurrenceAt = text("occurrence_at").orEmpty(),
        action = text("action").orEmpty(),
        userId = text("user_id"),
        at = text("at"),
        versions = versionsJson(versions),
        confirmed = JsonObject(confirmed).toString(),
        isNew = isNew,
        rejection = rejection,
    )

/**
 * Guarda o papel que a casa disse. A criança não vê documentos, e a casa não manda apagar os que já
 * estavam aqui: saem agora. Quem deixa de ser criança pede a casa toda de novo, porque o cursor
 * passou por cima deles.
 */
fun LarDatabase.keepRole(role: String) =
    runInTransaction {
        val dao = sync()
        val before = dao.meta(MetaKeys.ROLE)
        dao.put(LocalMeta(MetaKeys.ROLE, role))
        // A situação do servidor é só do admin: quem deixa de ser não fica com a guardada.
        if (role != "admin") {
            dao.clear(MetaKeys.SERVER_STATUS)
            dao.clear(MetaKeys.SERVER_STATUS_AT)
            dao.clear(MetaKeys.SERVER_BACKUP)
        }
        if (role == "child") {
            val files = attachments()
            files.marks().forEach {
                dao.removeFor(it.id)
                files.deleteMark(it.id)
            }
            files.attachments().forEach {
                dao.removeFor(it.id)
                files.deleteAttachment(it.id)
            }
            files.deleteLocalFiles()
            files.deleteOpenings()
            dao.documents().forEach {
                dao.removeFor(it.id)
                dao.deleteDocument(it.id)
            }
            dao.documentTypes().forEach {
                dao.removeFor(it.id)
                dao.deleteDocumentType(it.id)
            }
            val health = health()
            health.cards().forEach {
                dao.removeFor(it.id)
                health.deleteCard(it.id)
            }
            health.profiles().forEach {
                dao.removeFor(it.id)
                health.deleteProfile(it.id)
            }
            health.professionals().forEach {
                dao.removeFor(it.id)
                health.deleteProfessional(it.id)
            }
            health.appointments().forEach {
                dao.removeFor(it.id)
                health.deleteAppointment(it.id)
            }
            health.exams().forEach {
                dao.removeFor(it.id)
                health.deleteExam(it.id)
            }
            dao.vaccinations().forEach {
                dao.removeFor(it.id)
                dao.deleteVaccination(it.id)
            }
            health.doses().forEach {
                dao.removeFor(it.id)
                health.deleteDose(it.id)
            }
            health.medications().forEach {
                dao.removeFor(it.id)
                health.deleteMedication(it.id)
            }
            dao.reminders().filter { it.origin == FROM_MEDICATION }.forEach {
                dao.acksOf(it.id).forEach { ack ->
                    dao.removeFor(ack.id)
                    dao.deleteAck(ack.id)
                }
                dao.removeFor(it.id)
                dao.deleteReminder(it.id)
            }
        } else if (before == "child") {
            dao.clear(MetaKeys.CURSOR)
        }
    }

/** O que os lembretes olham. O que está para ser apagado já não conta. */
fun LarDatabase.reminderData(): ReminderData = sync().reminderData(health())

private fun SyncDao.reminderData(health: HealthDao): ReminderData {
    val gone = deleting().toSet()

    fun alive(rows: List<LocalRow>) = rows.filter { it.id !in gone }

    return ReminderData(
        reminders = alive(reminders().map { it.toLocal() }),
        acks = alive(acks().map { it.toLocal() }),
        events = alive(events().map { it.toLocal() }),
        exceptions = alive(exceptions().map { it.toLocal() }),
        vaccinations = alive(vaccinations().map { it.toLocal() }),
        tasks = alive(tasks().map { it.toLocal() }),
        completions = alive(completions().map { it.toLocal() }),
        people = alive(people().map { it.toLocal() }),
        documents = alive(documents().map { it.toLocal() }),
        documentTypes = alive(documentTypes().map { it.toLocal() }),
        medications = alive(health.medications().map { it.toLocal() }),
        doses = alive(health.doses().map { it.toLocal() }),
        users = alive(users().map { it.toLocal() }),
    )
}

private fun LocalRow.toEventEntity() =
    EventEntity(
        id = id,
        title = text("title").orEmpty(),
        allDay = flag("all_day", false),
        startsAt = text("starts_at"),
        endsAt = text("ends_at"),
        startDate = text("start_date"),
        endDate = text("end_date"),
        timezone = text("timezone"),
        location = text("location"),
        notes = text("notes"),
        participantIds = listJson("participant_ids"),
        groupIds = listJson("group_ids"),
        tagIds = listJson("tag_ids"),
        recurrence = (values["recurrence"] as? JsonObject)?.toString(),
        healthPersonId = text("health_person_id"),
        sourceKind = text("source_kind"),
        sourceId = text("source_id"),
        versions = versionsJson(versions),
        confirmed = JsonObject(confirmed).toString(),
        isNew = isNew,
        rejection = rejection,
    )

private fun LocalRow.toExceptionEntity() =
    EventExceptionEntity(
        id = id,
        eventId = text("event_id").orEmpty(),
        occurrenceDate = text("occurrence_date").orEmpty(),
        cancelled = flag("cancelled", false),
        title = text("title"),
        startsAt = text("starts_at"),
        endsAt = text("ends_at"),
        startDate = text("start_date"),
        endDate = text("end_date"),
        location = text("location"),
        notes = text("notes"),
        versions = versionsJson(versions),
        confirmed = JsonObject(confirmed).toString(),
        isNew = isNew,
        rejection = rejection,
    )

private fun LocalRow.toCompletion() =
    TaskCompletionEntity(
        id = id,
        taskId = text("task_id").orEmpty(),
        occurrenceDate = text("occurrence_date").orEmpty(),
        skipped = flag("skipped", false),
        doneAt = text("done_at"),
        doneBy = text("done_by"),
        versions = versionsJson(versions),
        confirmed = JsonObject(confirmed).toString(),
        isNew = isNew,
        rejection = rejection,
    )

private fun LocalRow.toTag() =
    TagEntity(
        id = id,
        name = text("name").orEmpty(),
        color = text("color"),
        builtin = flag("builtin", false),
        versions = versionsJson(versions),
        confirmed = JsonObject(confirmed).toString(),
        isNew = isNew,
        rejection = rejection,
    )

private fun LocalRow.toTask() =
    TaskEntity(
        id = id,
        title = text("title").orEmpty(),
        notes = text("notes"),
        assigneePersonId = text("assignee_person_id"),
        assigneeGroupId = text("assignee_group_id"),
        dueDate = text("due_date"),
        dueTime = text("due_time"),
        tagIds = listJson("tag_ids"),
        doneAt = text("done_at"),
        doneBy = text("done_by"),
        recurrence = (values["recurrence"] as? JsonObject)?.toString(),
        sourceKind = text("source_kind"),
        sourceId = text("source_id"),
        versions = versionsJson(versions),
        confirmed = JsonObject(confirmed).toString(),
        isNew = isNew,
        rejection = rejection,
    )

private fun LocalRow.toList() =
    ListEntity(
        id = id,
        name = text("name").orEmpty(),
        kind = text("kind") ?: "shopping",
        icon = text("icon") ?: "list",
        position = number("position"),
        archived = flag("archived", false),
        versions = versionsJson(versions),
        confirmed = JsonObject(confirmed).toString(),
        isNew = isNew,
        rejection = rejection,
    )

private fun LocalRow.toItem() =
    ListItemEntity(
        id = id,
        listId = text("list_id").orEmpty(),
        text = text("text").orEmpty(),
        quantity = text("quantity"),
        checked = flag("checked", false),
        checkedBy = text("checked_by"),
        checkedAt = text("checked_at"),
        requestedByPersonId = text("requested_by_person_id"),
        position = number("position"),
        versions = versionsJson(versions),
        confirmed = JsonObject(confirmed).toString(),
        isNew = isNew,
        rejection = rejection,
    )

private fun LocalRow.toFavorite() =
    ListFavoriteEntity(
        id = id,
        listId = text("list_id").orEmpty(),
        text = text("text").orEmpty(),
        quantity = text("quantity"),
        useCount = (values["use_count"] as? JsonPrimitive)?.longOrNull ?: 0,
        versions = versionsJson(versions),
        confirmed = JsonObject(confirmed).toString(),
        isNew = isNew,
        rejection = rejection,
    )

private fun LocalRow.toPerson() =
    PersonEntity(
        id = id,
        name = text("name").orEmpty(),
        nickname = text("nickname"),
        birthDate = text("birth_date"),
        kinship = text("kinship"),
        phone = text("phone"),
        livesHere = flag("lives_here", true),
        color = text("color"),
        notes = text("notes"),
        photoSha256 = text(PHOTO),
        guardianUserIds = listJson("guardian_user_ids"),
        versions = versionsJson(versions),
        confirmed = JsonObject(confirmed).toString(),
        isNew = isNew,
        rejection = rejection,
    )

private fun LocalRow.toGroup() =
    GroupEntity(
        id = id,
        name = text("name").orEmpty(),
        color = text("color"),
        memberPersonIds = listJson("member_person_ids"),
        versions = versionsJson(versions),
        confirmed = JsonObject(confirmed).toString(),
        isNew = isNew,
        rejection = rejection,
    )

private fun LocalRow.toUser() =
    UserEntity(
        id = id,
        personId = text("person_id").orEmpty(),
        login = text("login"),
        role = text("role"),
        active = flag("active", false),
        versions = versionsJson(versions),
        confirmed = JsonObject(confirmed).toString(),
        isNew = isNew,
        rejection = rejection,
    )

private fun PendingChange.toMutation(): PendingMutation {
    val base = versionsOf(baseVersions)
    return PendingMutation(changeId, entityId, op, parse(fields), base, entity)
}

class RoomSyncStore(
    private val database: LarDatabase,
) : SyncStore {
    private val dao = database.sync()
    private val files = database.attachments()
    private val health = database.health()

    /** Os arquivos de uma consulta ou exame vão junto; os locais saem na limpeza dos arquivos. */
    private fun dropAttachmentsOf(ownerId: String) {
        files.attachmentsOf(ownerId).forEach {
            dao.removeFor(it.id)
            dropAttachment(it.id)
        }
    }

    /** O anexo leva a marca de manter offline: não chega aviso dela à parte. */
    private fun dropAttachment(id: String) {
        files.marksOf(id).forEach {
            dao.removeFor(it.id)
            files.deleteMark(it.id)
        }
        files.deleteAttachment(id)
    }

    override fun <T> transaction(block: () -> T): T = database.runInTransaction(Callable { block() })

    override fun row(
        entity: String,
        id: String,
    ): LocalRow? =
        when (entity) {
            PERSON -> dao.person(id)?.toLocal()
            GROUP -> dao.group(id)?.toLocal()
            USER -> dao.user(id)?.toLocal()
            LIST -> dao.list(id)?.toLocal()
            LIST_ITEM -> dao.item(id)?.toLocal()
            LIST_FAVORITE -> dao.favorite(id)?.toLocal()
            TAG -> dao.tag(id)?.toLocal()
            TASK -> dao.task(id)?.toLocal()
            TASK_COMPLETION -> dao.completion(id)?.toLocal()
            EVENT -> dao.event(id)?.toLocal()
            EVENT_EXCEPTION -> dao.exception(id)?.toLocal()
            REMINDER -> dao.reminder(id)?.toLocal()
            REMINDER_ACK -> dao.ack(id)?.toLocal()
            DOCUMENT_TYPE -> dao.documentType(id)?.toLocal()
            DOCUMENT -> dao.document(id)?.toLocal()
            ATTACHMENT -> files.attachment(id)?.toLocal()
            KEEP_OFFLINE -> files.mark(id)?.toLocal()
            EMERGENCY_CARD -> health.card(id)?.toLocal()
            HEALTH_PROFILE -> health.profile(id)?.toLocal()
            HEALTH_PROFESSIONAL -> health.professional(id)?.toLocal()
            APPOINTMENT -> health.appointment(id)?.toLocal()
            EXAM -> health.exam(id)?.toLocal()
            VACCINATION -> dao.vaccination(id)?.toLocal()
            MEDICATION -> health.medication(id)?.toLocal()
            DOSE -> health.dose(id)?.toLocal()
            else -> error("entidade desconhecida: $entity")
        }

    override fun save(row: LocalRow) =
        when (row.entity) {
            PERSON -> dao.save(row.toPerson())
            GROUP -> dao.save(row.toGroup())
            USER -> dao.save(row.toUser())
            LIST -> dao.save(row.toList())
            LIST_ITEM -> dao.save(row.toItem())
            LIST_FAVORITE -> dao.save(row.toFavorite())
            TAG -> dao.save(row.toTag())
            TASK -> dao.save(row.toTask())
            TASK_COMPLETION -> dao.save(row.toCompletion())
            EVENT -> dao.save(row.toEventEntity())
            EVENT_EXCEPTION -> dao.save(row.toExceptionEntity())
            REMINDER -> dao.save(row.toReminder())
            REMINDER_ACK -> dao.save(row.toAck())
            DOCUMENT_TYPE -> dao.save(row.toDocumentType())
            DOCUMENT -> dao.save(row.toDocument())
            ATTACHMENT -> files.save(row.toAttachment())
            KEEP_OFFLINE -> files.save(row.toMark())
            EMERGENCY_CARD -> health.save(row.toCard())
            HEALTH_PROFILE -> health.save(row.toProfile())
            HEALTH_PROFESSIONAL -> health.save(row.toProfessional())
            APPOINTMENT -> health.save(row.toAppointment())
            EXAM -> health.save(row.toExam())
            VACCINATION -> dao.save(row.toVaccination())
            MEDICATION -> health.save(row.toMedication())
            DOSE -> health.save(row.toDose())
            else -> error("entidade desconhecida: ${row.entity}")
        }

    override fun drop(
        entity: String,
        id: String,
    ) {
        dao.removeFor(id)
        when (entity) {
            PERSON -> dao.deletePerson(id)
            GROUP -> dao.deleteGroup(id)
            USER -> dao.deleteUser(id)
            LIST -> dao.deleteList(id)
            LIST_ITEM -> dao.deleteItem(id)
            LIST_FAVORITE -> dao.deleteFavorite(id)
            TAG -> dao.deleteTag(id)
            TASK -> {
                // As conclusões vão junto: ao perder a tarefa, não chega aviso de cada uma.
                dao.completionsOf(id).forEach {
                    dao.removeFor(it.id)
                    dao.deleteCompletion(it.id)
                }
                dao.deleteTask(id)
            }
            TASK_COMPLETION -> dao.deleteCompletion(id)
            EVENT -> {
                // As exceções vão junto, como as conclusões de uma tarefa.
                dao.exceptionsOf(id).forEach {
                    dao.removeFor(it.id)
                    dao.deleteException(it.id)
                }
                dao.deleteEvent(id)
            }
            EVENT_EXCEPTION -> dao.deleteException(id)
            REMINDER -> {
                // As marcas vão junto: ao sair dos avisados, não chega aviso de cada uma.
                dao.acksOf(id).forEach {
                    dao.removeFor(it.id)
                    dao.deleteAck(it.id)
                }
                dao.deleteReminder(id)
            }
            REMINDER_ACK -> dao.deleteAck(id)
            DOCUMENT_TYPE -> dao.deleteDocumentType(id)
            DOCUMENT -> {
                files.attachmentsOf(id).forEach {
                    dao.removeFor(it.id)
                    dropAttachment(it.id)
                }
                dao.deleteDocument(id)
            }
            ATTACHMENT -> dropAttachment(id)
            KEEP_OFFLINE -> files.deleteMark(id)
            EMERGENCY_CARD -> health.deleteCard(id)
            HEALTH_PROFILE -> health.deleteProfile(id)
            HEALTH_PROFESSIONAL -> health.deleteProfessional(id)
            APPOINTMENT -> {
                dropAttachmentsOf(id)
                health.deleteAppointment(id)
            }
            EXAM -> {
                dropAttachmentsOf(id)
                health.deleteExam(id)
            }
            VACCINATION -> {
                dropAttachmentsOf(id)
                dao.deleteVaccination(id)
            }
            MEDICATION -> {
                // As doses vão junto, como as conclusões de uma tarefa.
                health.dosesOf(id).forEach {
                    dao.removeFor(it.id)
                    health.deleteDose(it.id)
                }
                health.deleteMedication(id)
            }
            DOSE -> health.deleteDose(id)
            else -> error("entidade desconhecida: $entity")
        }
    }

    override fun pending(limit: Int): List<PendingMutation> = dao.pending(limit).map { it.toMutation() }

    override fun pendingFor(entityId: String): List<PendingMutation> = dao.pendingFor(entityId).map { it.toMutation() }

    override fun add(change: PendingMutation) =
        dao.add(
            PendingChange(
                changeId = change.changeId,
                entity = change.entity,
                entityId = change.entityId,
                op = change.op,
                fields = change.fields.toString(),
                baseVersions = versionsJson(change.baseVersions),
            ),
        )

    override fun remove(changeId: String) = dao.remove(changeId)

    override var cursor: Long
        get() = dao.meta(MetaKeys.CURSOR)?.toLong() ?: 0
        set(value) = dao.put(LocalMeta(MetaKeys.CURSOR, value.toString()))

    override fun notify(message: String) = dao.put(LocalMeta(MetaKeys.NOTICE, message))
}
