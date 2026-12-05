package lar.app.sync

import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.contentOrNull
import lar.app.network.HouseException
import java.security.SecureRandom
import java.util.UUID

const val UPSERT = "upsert"
private const val BATCH = 200

/** Uma pessoa no banco do celular. Em `values` só os campos que têm valor. */
data class LocalPerson(
    val id: String,
    val values: Map<String, JsonElement> = emptyMap(),
    val versions: Map<String, Long> = emptyMap(),
    /** Para cada campo com mudança pendente, o último valor aceito pela casa. */
    val confirmed: Map<String, JsonElement> = emptyMap(),
    /** Criada aqui e ainda não aceita. */
    val isNew: Boolean = false,
    /** Motivo da última rejeição. */
    val rejection: String? = null,
) {
    fun text(field: String): String? = (values[field] as? JsonPrimitive)?.contentOrNull
}

data class PendingMutation(
    val changeId: String,
    val entityId: String,
    val op: String,
    val fields: JsonObject,
    val baseVersions: Map<String, Long>,
)

data class Outcome(
    val changeId: String,
    val accepted: Boolean,
    val versions: Map<String, Long> = emptyMap(),
    val reason: String? = null,
)

data class Incoming(
    val entityId: String,
    val op: String,
    val fields: JsonObject,
    val versions: Map<String, Long>,
)

data class Page(
    val changes: List<Incoming>,
    val nextCursor: Long,
    val hasMore: Boolean,
)

/** O que o sync pede à casa. Lança `HouseException`. */
interface SyncTransport {
    suspend fun push(changes: List<PendingMutation>): List<Outcome>

    suspend fun pull(after: Long): Page
}

/** O banco do celular, visto pelo sync. */
interface SyncStore {
    fun <T> transaction(block: () -> T): T

    fun person(id: String): LocalPerson?

    fun save(person: LocalPerson)

    /** Apaga a pessoa e as mudanças pendentes dela. */
    fun drop(id: String)

    /** As mais antigas primeiro. A ordem é a de gravação, nunca a do relógio. */
    fun pending(limit: Int): List<PendingMutation>

    fun pendingFor(entityId: String): List<PendingMutation>

    fun add(change: PendingMutation)

    fun remove(changeId: String)

    var cursor: Long

    /** Aviso que não cabe num item, porque o item sumiu. */
    fun notify(message: String)
}

/** As regras de docs/05-sync.md no celular. Sem nada de Android, para testar na JVM. */
class SyncEngine(
    private val store: SyncStore,
    private val newId: () -> String = { uuidV7().toString() },
) {
    /** Grava na hora e deixa a mudança na fila. `JsonNull` apaga o valor. Devolve o id. */
    fun write(
        id: String?,
        fields: Map<String, JsonElement>,
    ): String =
        store.transaction {
            val existing = id?.let(store::person)
            val person = existing ?: LocalPerson(id ?: newId(), isNew = true)
            val changed = fields.filter { (field, value) -> (person.values[field] ?: JsonNull) != value }
            if (changed.isEmpty()) return@transaction person.id
            val confirmed = person.confirmed.toMutableMap()
            if (!person.isNew) {
                changed.keys.forEach { confirmed.getOrPut(it) { person.values[it] ?: JsonNull } }
            }
            store.save(
                person.copy(values = person.values.with(changed), confirmed = confirmed, rejection = null),
            )
            store.add(
                PendingMutation(
                    changeId = newId(),
                    entityId = person.id,
                    op = UPSERT,
                    fields = JsonObject(changed),
                    baseVersions = changed.keys.associateWith { person.versions[it] ?: 0 },
                ),
            )
            person.id
        }

    /** Push e depois pull, na mesma execução. */
    suspend fun sync(transport: SyncTransport) {
        push(transport)
        pull(transport)
    }

    private suspend fun push(transport: SyncTransport) {
        var size = BATCH
        while (true) {
            val batch = store.pending(size)
            if (batch.isEmpty()) return
            val outcomes =
                try {
                    transport.push(batch)
                } catch (error: HouseException.Refused) {
                    if (error.code != "too_large") throw error
                    if (batch.size > 1) {
                        size = batch.size / 2
                        continue
                    }
                    listOf(Outcome(batch.single().changeId, accepted = false, reason = "invalid"))
                }
            val byId = batch.associateBy { it.changeId }
            // Sem resposta para nada do lote, repetir não adianta.
            check(outcomes.any { it.changeId in byId }) { "a casa não respondeu às mudanças" }
            store.transaction {
                outcomes.forEach { outcome -> byId[outcome.changeId]?.let { settle(it, outcome) } }
            }
        }
    }

    private fun settle(
        change: PendingMutation,
        outcome: Outcome,
    ) {
        // Já saiu da fila junto com a pessoa, por uma resposta anterior deste lote.
        if (store.pendingFor(change.entityId).none { it.changeId == change.changeId }) return
        store.remove(change.changeId)
        val person = store.person(change.entityId) ?: return
        val stillPending = store.pendingFor(person.id).flatMap { it.fields.keys }.toSet()
        val values = person.values.toMutableMap()
        val versions = person.versions.toMutableMap()
        val confirmed = person.confirmed.toMutableMap()

        if (outcome.accepted) {
            change.fields.forEach { (field, sent) ->
                val version = outcome.versions[field] ?: return@forEach
                val known = versions[field] ?: 0
                // Resposta repetida e velha: a casa já mandou um valor mais novo pelo pull.
                val current = if (version < known) confirmed[field] ?: sent else sent
                versions[field] = maxOf(version, known)
                if (field in stillPending) {
                    confirmed[field] = current
                } else {
                    values.set(field, current)
                    confirmed.remove(field)
                }
            }
            store.save(person.copy(values = values, versions = versions, confirmed = confirmed, isNew = false))
            return
        }

        when {
            outcome.reason == "deleted" -> store.drop(person.id)
            person.isNew -> {
                store.notify("“${person.text("name").orEmpty()}” não pôde ser cadastrada.")
                store.drop(person.id)
            }
            else -> {
                change.fields.keys.filter { it !in stillPending }.forEach { field ->
                    // Sem valor confirmado, a casa nunca teve esse campo.
                    values.set(field, confirmed.remove(field) ?: JsonNull)
                }
                store.save(person.copy(values = values, confirmed = confirmed, rejection = outcome.reason))
            }
        }
    }

    private suspend fun pull(transport: SyncTransport) {
        do {
            val page = transport.pull(store.cursor)
            // Uma transação por página: interrompido, continua de onde parou.
            store.transaction {
                page.changes.forEach(::apply)
                store.cursor = page.nextCursor
            }
        } while (page.hasMore)
    }

    private fun apply(change: Incoming) {
        if (change.op != UPSERT) {
            store.drop(change.entityId)
            return
        }
        val person = store.person(change.entityId) ?: LocalPerson(change.entityId)
        val pending = store.pendingFor(person.id).flatMap { it.fields.keys }.toSet()
        val values = person.values.toMutableMap()
        val versions = person.versions.toMutableMap()
        val confirmed = person.confirmed.toMutableMap()
        change.fields.forEach { (field, value) ->
            val version = change.versions[field] ?: return@forEach
            if (version <= (versions[field] ?: 0)) return@forEach
            versions[field] = version
            // Com mudança pendente, a tela continua com o que a pessoa digitou.
            if (field in pending) confirmed[field] = value else values.set(field, value)
        }
        if ("name" !in values) return
        store.save(person.copy(values = values, versions = versions, confirmed = confirmed, isNew = false))
    }
}

private fun MutableMap<String, JsonElement>.set(
    field: String,
    value: JsonElement,
) {
    if (value == JsonNull) remove(field) else put(field, value)
}

private fun Map<String, JsonElement>.with(changes: Map<String, JsonElement>): Map<String, JsonElement> {
    val next = toMutableMap()
    changes.forEach { (field, value) -> next.set(field, value) }
    return next
}

/** UUID v7 (RFC 9562): 48 bits de tempo em milissegundos e o resto aleatório. */
fun uuidV7(now: Long = System.currentTimeMillis()): UUID {
    val random = SecureRandom()
    val high = (now shl 16) or 0x7000L or random.nextInt(0x1000).toLong()
    val low = (random.nextLong() and 0x3FFFFFFFFFFFFFFFL) or Long.MIN_VALUE
    return UUID(high, low)
}
