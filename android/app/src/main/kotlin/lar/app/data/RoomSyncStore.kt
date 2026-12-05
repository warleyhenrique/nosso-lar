package lar.app.data

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.long
import lar.app.sync.LocalPerson
import lar.app.sync.PendingMutation
import lar.app.sync.SyncStore
import java.util.concurrent.Callable

object MetaKeys {
    const val CURSOR = "sync.cursor"
    const val LAST_OK = "sync.last_ok_at"
    const val FAILED = "sync.last_failed"
    const val NOTICE = "sync.notice"
}

private val TEXT_FIELDS = listOf("name", "nickname", "birth_date", "kinship", "phone", "color", "notes")

private fun parse(json: String): JsonObject = Json.parseToJsonElement(json).jsonObject

private fun versionsOf(json: String) = parse(json).mapValues { it.value.jsonPrimitive.long }

private fun versionsJson(versions: Map<String, Long>) =
    JsonObject(versions.mapValues { JsonPrimitive(it.value) }).toString()

fun PersonEntity.toLocal(): LocalPerson {
    val texts = listOf(name, nickname, birthDate, kinship, phone, color, notes)
    val values = mutableMapOf<String, JsonElement>()
    TEXT_FIELDS.zip(texts).forEach { (field, value) -> if (value != null) values[field] = JsonPrimitive(value) }
    values["lives_here"] = JsonPrimitive(livesHere)
    return LocalPerson(id, values, versionsOf(versions), parse(confirmed), isNew, rejection)
}

private fun LocalPerson.toEntity() =
    PersonEntity(
        id = id,
        name = text("name").orEmpty(),
        nickname = text("nickname"),
        birthDate = text("birth_date"),
        kinship = text("kinship"),
        phone = text("phone"),
        livesHere = (values["lives_here"] as? JsonPrimitive)?.booleanOrNull ?: true,
        color = text("color"),
        notes = text("notes"),
        versions = versionsJson(versions),
        confirmed = JsonObject(confirmed).toString(),
        isNew = isNew,
        rejection = rejection,
    )

private fun PendingChange.toMutation(): PendingMutation {
    val base = versionsOf(baseVersions)
    return PendingMutation(changeId, entityId, op, parse(fields), base)
}

class RoomSyncStore(
    private val database: LarDatabase,
) : SyncStore {
    private val dao = database.sync()

    override fun <T> transaction(block: () -> T): T = database.runInTransaction(Callable { block() })

    override fun person(id: String): LocalPerson? = dao.person(id)?.toLocal()

    override fun save(person: LocalPerson) = dao.save(person.toEntity())

    override fun drop(id: String) {
        dao.removeFor(id)
        dao.deletePerson(id)
    }

    override fun pending(limit: Int): List<PendingMutation> = dao.pending(limit).map { it.toMutation() }

    override fun pendingFor(entityId: String): List<PendingMutation> =
        dao.pendingFor(entityId).map { it.toMutation() }

    override fun add(change: PendingMutation) =
        dao.add(
            PendingChange(
                changeId = change.changeId,
                entity = "person",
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
