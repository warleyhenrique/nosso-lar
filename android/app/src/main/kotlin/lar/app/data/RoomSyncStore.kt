package lar.app.data

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.long
import lar.app.files.PHOTO
import lar.app.sync.GROUP
import lar.app.sync.LocalRow
import lar.app.sync.PERSON
import lar.app.sync.PendingMutation
import lar.app.sync.SyncStore
import lar.app.sync.USER
import java.util.concurrent.Callable

object MetaKeys {
    const val CURSOR = "sync.cursor"
    const val LAST_OK = "sync.last_ok_at"
    const val FAILED = "sync.last_failed"
    const val NOTICE = "sync.notice"

    /** O papel de quem usa este celular, perguntado à casa a cada sync. */
    const val ROLE = "me.role"
    const val USER_ID = "me.user_id"
}

private val TEXT_FIELDS =
    listOf("name", "nickname", "birth_date", "kinship", "phone", "color", "notes", PHOTO)

/** O mapa de versões sem a da foto (migração 3 para 4). */
fun withoutPhotoVersion(versions: String): String = JsonObject(parse(versions) - PHOTO).toString()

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

    override fun <T> transaction(block: () -> T): T = database.runInTransaction(Callable { block() })

    override fun row(
        entity: String,
        id: String,
    ): LocalRow? =
        when (entity) {
            PERSON -> dao.person(id)?.toLocal()
            GROUP -> dao.group(id)?.toLocal()
            else -> dao.user(id)?.toLocal()
        }

    override fun save(row: LocalRow) =
        when (row.entity) {
            PERSON -> dao.save(row.toPerson())
            GROUP -> dao.save(row.toGroup())
            else -> dao.save(row.toUser())
        }

    override fun drop(
        entity: String,
        id: String,
    ) {
        dao.removeFor(id)
        when (entity) {
            PERSON -> dao.deletePerson(id)
            GROUP -> dao.deleteGroup(id)
            else -> dao.deleteUser(id)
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
