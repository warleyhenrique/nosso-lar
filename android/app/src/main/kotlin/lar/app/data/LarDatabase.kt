package lar.app.data

import android.content.Context
import androidx.room.AutoMigration
import androidx.room.ColumnInfo
import androidx.room.Dao
import androidx.room.Database
import androidx.room.Entity
import androidx.room.Index
import androidx.room.Insert
import androidx.room.PrimaryKey
import androidx.room.Query
import androidx.room.Room
import androidx.room.RoomDatabase
import androidx.room.Upsert
import androidx.room.migration.AutoMigrationSpec
import androidx.sqlite.db.SupportSQLiteDatabase
import kotlinx.coroutines.flow.Flow
import net.zetetic.database.sqlcipher.SupportOpenHelperFactory

/** Dados do próprio banco: cursor e situação do sync. */
@Entity(tableName = "local_meta")
data class LocalMeta(
    @PrimaryKey val key: String,
    val value: String,
)

@Entity(tableName = "person")
data class PersonEntity(
    @PrimaryKey val id: String,
    val name: String,
    val nickname: String?,
    @ColumnInfo(name = "birth_date") val birthDate: String?,
    val kinship: String?,
    val phone: String?,
    @ColumnInfo(name = "lives_here") val livesHere: Boolean,
    val color: String?,
    val notes: String?,
    /** Hash da foto de perfil; a imagem fica cifrada numa pasta do app. */
    @ColumnInfo(name = "photo_sha256") val photoSha256: String?,
    /** Lista de ids de usuário, em JSON. */
    @ColumnInfo(name = "guardian_user_ids", defaultValue = "[]") val guardianUserIds: String,
    /** Mapa campo → versão, em JSON. */
    val versions: String,
    /** Valores confirmados dos campos com mudança pendente, em JSON. */
    val confirmed: String,
    @ColumnInfo(name = "is_new") val isNew: Boolean,
    val rejection: String?,
)

@Entity(tableName = "group_")
data class GroupEntity(
    @PrimaryKey val id: String,
    val name: String,
    val color: String?,
    /** Lista de ids de pessoa, em JSON. */
    @ColumnInfo(name = "member_person_ids") val memberPersonIds: String,
    val versions: String,
    val confirmed: String,
    @ColumnInfo(name = "is_new") val isNew: Boolean,
    val rejection: String?,
)

@Entity(tableName = "list")
data class ListEntity(
    @PrimaryKey val id: String,
    val name: String,
    val kind: String,
    val icon: String,
    val position: Double,
    val archived: Boolean,
    val versions: String,
    val confirmed: String,
    @ColumnInfo(name = "is_new") val isNew: Boolean,
    val rejection: String?,
)

@Entity(tableName = "list_item")
data class ListItemEntity(
    @PrimaryKey val id: String,
    @ColumnInfo(name = "list_id") val listId: String,
    val text: String,
    val quantity: String?,
    val checked: Boolean,
    @ColumnInfo(name = "checked_by") val checkedBy: String?,
    @ColumnInfo(name = "checked_at") val checkedAt: String?,
    @ColumnInfo(name = "requested_by_person_id") val requestedByPersonId: String?,
    val position: Double,
    val versions: String,
    val confirmed: String,
    @ColumnInfo(name = "is_new") val isNew: Boolean,
    val rejection: String?,
)

@Entity(tableName = "list_favorite")
data class ListFavoriteEntity(
    @PrimaryKey val id: String,
    @ColumnInfo(name = "list_id") val listId: String,
    val text: String,
    val quantity: String?,
    @ColumnInfo(name = "use_count") val useCount: Long,
    val versions: String,
    val confirmed: String,
    @ColumnInfo(name = "is_new") val isNew: Boolean,
    val rejection: String?,
)

/** Etiqueta de eventos e tarefas. */
@Entity(tableName = "tag")
data class TagEntity(
    @PrimaryKey val id: String,
    val name: String,
    /** Nome de um token pastel. */
    val color: String?,
    val builtin: Boolean,
    val versions: String,
    val confirmed: String,
    @ColumnInfo(name = "is_new") val isNew: Boolean,
    val rejection: String?,
)

@Entity(tableName = "task")
data class TaskEntity(
    @PrimaryKey val id: String,
    val title: String,
    val notes: String?,
    @ColumnInfo(name = "assignee_person_id") val assigneePersonId: String?,
    @ColumnInfo(name = "assignee_group_id") val assigneeGroupId: String?,
    @ColumnInfo(name = "due_date") val dueDate: String?,
    @ColumnInfo(name = "due_time") val dueTime: String?,
    /** Lista de ids de etiqueta, em JSON. */
    @ColumnInfo(name = "tag_ids") val tagIds: String,
    @ColumnInfo(name = "done_at") val doneAt: String?,
    @ColumnInfo(name = "done_by") val doneBy: String?,
    /** A regra de repetição, em JSON. */
    val recurrence: String?,
    /** O aviso de saúde que originou a tarefa; só chega a quem vê a saúde da pessoa. */
    @ColumnInfo(name = "source_kind") val sourceKind: String?,
    @ColumnInfo(name = "source_id") val sourceId: String?,
    val versions: String,
    val confirmed: String,
    @ColumnInfo(name = "is_new") val isNew: Boolean,
    val rejection: String?,
)

/** Uma ocorrência marcada ou pulada. */
@Entity(tableName = "task_completion", indices = [Index(value = ["task_id"])])
data class TaskCompletionEntity(
    @PrimaryKey val id: String,
    @ColumnInfo(name = "task_id") val taskId: String,
    @ColumnInfo(name = "occurrence_date") val occurrenceDate: String,
    val skipped: Boolean,
    @ColumnInfo(name = "done_at") val doneAt: String?,
    @ColumnInfo(name = "done_by") val doneBy: String?,
    val versions: String,
    val confirmed: String,
    @ColumnInfo(name = "is_new") val isNew: Boolean,
    val rejection: String?,
)

/** Um evento da agenda. Com horário usa os instantes; no dia todo, as datas. */
@Entity(tableName = "event")
data class EventEntity(
    @PrimaryKey val id: String,
    val title: String,
    @ColumnInfo(name = "all_day") val allDay: Boolean,
    @ColumnInfo(name = "starts_at") val startsAt: String?,
    @ColumnInfo(name = "ends_at") val endsAt: String?,
    @ColumnInfo(name = "start_date") val startDate: String?,
    @ColumnInfo(name = "end_date") val endDate: String?,
    /** Nulo no evento criado aqui e ainda sem o padrão da casa. */
    val timezone: String?,
    val location: String?,
    val notes: String?,
    /** Listas de ids, em JSON. */
    @ColumnInfo(name = "participant_ids") val participantIds: String,
    @ColumnInfo(name = "group_ids") val groupIds: String,
    @ColumnInfo(name = "tag_ids") val tagIds: String,
    /** A regra de repetição, em JSON. */
    val recurrence: String?,
    /** Evento de consulta ou exame (F2.2): a pessoa de quem é. Só a casa grava. */
    @ColumnInfo(name = "health_person_id") val healthPersonId: String?,
    @ColumnInfo(name = "source_kind") val sourceKind: String?,
    @ColumnInfo(name = "source_id") val sourceId: String?,
    val versions: String,
    val confirmed: String,
    @ColumnInfo(name = "is_new") val isNew: Boolean,
    val rejection: String?,
)

/** A mudança de uma data de um evento que repete. */
@Entity(tableName = "event_exception", indices = [Index(value = ["event_id"])])
data class EventExceptionEntity(
    @PrimaryKey val id: String,
    @ColumnInfo(name = "event_id") val eventId: String,
    @ColumnInfo(name = "occurrence_date") val occurrenceDate: String,
    val cancelled: Boolean,
    val title: String?,
    @ColumnInfo(name = "starts_at") val startsAt: String?,
    @ColumnInfo(name = "ends_at") val endsAt: String?,
    @ColumnInfo(name = "start_date") val startDate: String?,
    @ColumnInfo(name = "end_date") val endDate: String?,
    val location: String?,
    val notes: String?,
    val versions: String,
    val confirmed: String,
    @ColumnInfo(name = "is_new") val isNew: Boolean,
    val rejection: String?,
)

/** Tipo de documento ("CNH", "Passaporte") e a antecedência do aviso dele. */
@Entity(tableName = "document_type")
data class DocumentTypeEntity(
    @PrimaryKey val id: String,
    val name: String,
    @ColumnInfo(name = "notice_days") val noticeDays: Long?,
    val builtin: Boolean,
    val versions: String,
    val confirmed: String,
    @ColumnInfo(name = "is_new") val isNew: Boolean,
    val rejection: String?,
)

/** Um documento de uma ou mais pessoas. A criança não recebe nenhum. */
@Entity(tableName = "document")
data class DocumentEntity(
    @PrimaryKey val id: String,
    /**
     * As pessoas, numa lista JSON. A coluna ainda se chama `person_id` (guardava uma pessoa só até o
     * app 250), para o banco não mudar de esquema; a linha antiga, com um id solto, é lida como lista
     * de um (`documentPeopleJson`). O nome muda quando a compatibilidade com o app 250 sair.
     */
    @ColumnInfo(name = "person_id") val personIds: String,
    @ColumnInfo(name = "type_id") val typeId: String,
    val title: String?,
    val number: String?,
    @ColumnInfo(name = "issued_on") val issuedOn: String?,
    @ColumnInfo(name = "expires_on") val expiresOn: String?,
    /** Nulo: vale o do tipo. */
    @ColumnInfo(name = "notice_days") val noticeDays: Long?,
    val notes: String?,
    val versions: String,
    val confirmed: String,
    @ColumnInfo(name = "is_new") val isNew: Boolean,
    val rejection: String?,
)

/** Um lembrete: manual, de evento, de tarefa ou de validade. */
@Entity(tableName = "reminder")
data class ReminderEntity(
    @PrimaryKey val id: String,
    /** Nulo nos de evento e tarefa: o título é o do item. */
    val title: String?,
    @ColumnInfo(name = "subject_person_id") val subjectPersonId: String?,
    /** Lista de ids de usuário, em JSON. */
    @ColumnInfo(name = "recipient_user_ids") val recipientUserIds: String,
    val origin: String,
    @ColumnInfo(name = "linked_kind") val linkedKind: String?,
    @ColumnInfo(name = "linked_id") val linkedId: String?,
    @ColumnInfo(name = "fires_at") val firesAt: String?,
    @ColumnInfo(name = "time_of_day") val timeOfDay: String?,
    @ColumnInfo(name = "start_date") val startDate: String?,
    /** A regra de repetição, em JSON. */
    val recurrence: String?,
    @ColumnInfo(name = "lead_minutes") val leadMinutes: Long?,
    val timezone: String?,
    val active: Boolean,
    /** Só no de remédio: o reforço, tantos minutos depois. */
    @ColumnInfo(name = "followup_minutes") val followupMinutes: Long? = null,
    /** Vem da casa; nulo enquanto o lembrete criado aqui não voltou. */
    @ColumnInfo(name = "created_by") val createdBy: String?,
    val versions: String,
    val confirmed: String,
    @ColumnInfo(name = "is_new") val isNew: Boolean,
    val rejection: String?,
)

/** "Feito" ou "Dispensar" de uma ocorrência. */
@Entity(tableName = "reminder_ack", indices = [Index(value = ["reminder_id"])])
data class ReminderAckEntity(
    @PrimaryKey val id: String,
    @ColumnInfo(name = "reminder_id") val reminderId: String,
    @ColumnInfo(name = "occurrence_at") val occurrenceAt: String,
    val action: String,
    @ColumnInfo(name = "user_id") val userId: String?,
    val at: String?,
    val versions: String,
    val confirmed: String,
    @ColumnInfo(name = "is_new") val isNew: Boolean,
    val rejection: String?,
)

/** O que este celular agendou ou já tocou. Não sincroniza. */
@Entity(tableName = "scheduled_alarm")
data class ScheduledAlarm(
    /** Lembrete e ocorrência. */
    @PrimaryKey val tag: String,
    @ColumnInfo(name = "reminder_id") val reminderId: String,
    @ColumnInfo(name = "occurrence_at") val occurrenceAt: String,
    @ColumnInfo(name = "fire_at") val fireAt: Long,
    val fired: Boolean = false,
    val snoozed: Boolean = false,
)

/** Quantas vezes cada texto foi marcado neste celular, para sugerir o favorito. Não sincroniza. */
@Entity(tableName = "list_mark_count", primaryKeys = ["list_id", "text_key"])
data class ListMarkCount(
    @ColumnInfo(name = "list_id") val listId: String,
    @ColumnInfo(name = "text_key") val textKey: String,
    val count: Long,
)

/** Cópia só de leitura. Login e papel só chegam ao celular do admin. */
@Entity(tableName = "app_user")
data class UserEntity(
    @PrimaryKey val id: String,
    @ColumnInfo(name = "person_id") val personId: String,
    val login: String?,
    val role: String?,
    val active: Boolean,
    val versions: String,
    val confirmed: String,
    @ColumnInfo(name = "is_new") val isNew: Boolean,
    val rejection: String?,
)

/** Fila do push. `ordinal` é a ordem de envio. */
@Entity(tableName = "pending_change", indices = [Index(value = ["change_id"], unique = true)])
data class PendingChange(
    @PrimaryKey(autoGenerate = true) val ordinal: Long = 0,
    @ColumnInfo(name = "change_id") val changeId: String,
    val entity: String,
    @ColumnInfo(name = "entity_id") val entityId: String,
    val op: String,
    val fields: String,
    @ColumnInfo(name = "base_versions") val baseVersions: String,
)

@Dao
interface SyncDao {
    @Query("SELECT * FROM vaccination WHERE id = :id")
    fun vaccination(id: String): VaccinationEntity?

    @Upsert
    fun save(vaccination: VaccinationEntity)

    @Query("DELETE FROM vaccination WHERE id = :id")
    fun deleteVaccination(id: String)

    @Query("SELECT * FROM vaccination")
    fun vaccinations(): List<VaccinationEntity>

    @Query("SELECT * FROM vaccination ORDER BY id")
    fun watchVaccinations(): Flow<List<VaccinationEntity>>

    @Query("SELECT * FROM person WHERE id = :id")
    fun person(id: String): PersonEntity?

    @Upsert
    fun save(person: PersonEntity)

    @Query("DELETE FROM person WHERE id = :id")
    fun deletePerson(id: String)

    @Query("SELECT * FROM person")
    fun people(): List<PersonEntity>

    @Query("SELECT * FROM person ORDER BY name COLLATE NOCASE, id")
    fun watchPeople(): Flow<List<PersonEntity>>

    @Query("SELECT * FROM group_ WHERE id = :id")
    fun group(id: String): GroupEntity?

    @Upsert
    fun save(group: GroupEntity)

    @Query("DELETE FROM group_ WHERE id = :id")
    fun deleteGroup(id: String)

    @Query("SELECT * FROM group_ ORDER BY name COLLATE NOCASE, id")
    fun watchGroups(): Flow<List<GroupEntity>>

    @Query("SELECT * FROM list WHERE id = :id")
    fun list(id: String): ListEntity?

    @Upsert
    fun save(list: ListEntity)

    @Query("DELETE FROM list WHERE id = :id")
    fun deleteList(id: String)

    @Query("SELECT * FROM list")
    fun watchLists(): Flow<List<ListEntity>>

    @Query("SELECT * FROM list_item WHERE id = :id")
    fun item(id: String): ListItemEntity?

    @Upsert
    fun save(item: ListItemEntity)

    @Query("DELETE FROM list_item WHERE id = :id")
    fun deleteItem(id: String)

    @Query("SELECT * FROM list_item")
    fun watchItems(): Flow<List<ListItemEntity>>

    @Query("SELECT * FROM list_favorite WHERE id = :id")
    fun favorite(id: String): ListFavoriteEntity?

    @Upsert
    fun save(favorite: ListFavoriteEntity)

    @Query("DELETE FROM list_favorite WHERE id = :id")
    fun deleteFavorite(id: String)

    @Query("SELECT * FROM list_favorite")
    fun watchFavorites(): Flow<List<ListFavoriteEntity>>

    @Query("SELECT * FROM list_favorite WHERE list_id = :listId")
    fun favoritesOf(listId: String): List<ListFavoriteEntity>

    @Query("SELECT `count` FROM list_mark_count WHERE list_id = :listId AND text_key = :textKey")
    fun markCount(
        listId: String,
        textKey: String,
    ): Long?

    @Upsert
    fun put(count: ListMarkCount)

    @Query("SELECT * FROM tag WHERE id = :id")
    fun tag(id: String): TagEntity?

    @Upsert
    fun save(tag: TagEntity)

    @Query("DELETE FROM tag WHERE id = :id")
    fun deleteTag(id: String)

    @Query("SELECT * FROM tag ORDER BY name COLLATE NOCASE, id")
    fun watchTags(): Flow<List<TagEntity>>

    @Query("SELECT * FROM document_type WHERE id = :id")
    fun documentType(id: String): DocumentTypeEntity?

    @Upsert
    fun save(type: DocumentTypeEntity)

    @Query("DELETE FROM document_type WHERE id = :id")
    fun deleteDocumentType(id: String)

    @Query("SELECT * FROM document_type")
    fun documentTypes(): List<DocumentTypeEntity>

    @Query("SELECT * FROM document_type ORDER BY name COLLATE NOCASE, id")
    fun watchDocumentTypes(): Flow<List<DocumentTypeEntity>>

    @Query("SELECT * FROM document WHERE id = :id")
    fun document(id: String): DocumentEntity?

    @Upsert
    fun save(document: DocumentEntity)

    @Query("DELETE FROM document WHERE id = :id")
    fun deleteDocument(id: String)

    @Query("SELECT * FROM document")
    fun documents(): List<DocumentEntity>

    @Query("SELECT * FROM document ORDER BY id")
    fun watchDocuments(): Flow<List<DocumentEntity>>

    @Query("SELECT * FROM task WHERE id = :id")
    fun task(id: String): TaskEntity?

    @Upsert
    fun save(task: TaskEntity)

    @Query("DELETE FROM task WHERE id = :id")
    fun deleteTask(id: String)

    @Query("SELECT * FROM task")
    fun watchTasks(): Flow<List<TaskEntity>>

    @Query("SELECT * FROM task_completion WHERE id = :id")
    fun completion(id: String): TaskCompletionEntity?

    @Query("SELECT * FROM task_completion WHERE task_id = :taskId")
    fun completionsOf(taskId: String): List<TaskCompletionEntity>

    @Upsert
    fun save(completion: TaskCompletionEntity)

    @Query("DELETE FROM task_completion WHERE id = :id")
    fun deleteCompletion(id: String)

    @Query("SELECT * FROM task_completion")
    fun watchCompletions(): Flow<List<TaskCompletionEntity>>

    @Query("SELECT * FROM event WHERE id = :id")
    fun event(id: String): EventEntity?

    @Upsert
    fun save(event: EventEntity)

    @Query("DELETE FROM event WHERE id = :id")
    fun deleteEvent(id: String)

    @Query("SELECT * FROM event")
    fun watchEvents(): Flow<List<EventEntity>>

    @Query("SELECT * FROM event_exception WHERE id = :id")
    fun exception(id: String): EventExceptionEntity?

    @Query("SELECT * FROM event_exception WHERE event_id = :eventId")
    fun exceptionsOf(eventId: String): List<EventExceptionEntity>

    @Upsert
    fun save(exception: EventExceptionEntity)

    @Query("DELETE FROM event_exception WHERE id = :id")
    fun deleteException(id: String)

    @Query("SELECT * FROM event_exception")
    fun watchExceptions(): Flow<List<EventExceptionEntity>>

    @Query("SELECT * FROM reminder WHERE id = :id")
    fun reminder(id: String): ReminderEntity?

    @Upsert
    fun save(reminder: ReminderEntity)

    @Query("DELETE FROM reminder WHERE id = :id")
    fun deleteReminder(id: String)

    @Query("SELECT * FROM reminder")
    fun reminders(): List<ReminderEntity>

    @Query("SELECT * FROM reminder")
    fun watchReminders(): Flow<List<ReminderEntity>>

    @Query("SELECT * FROM reminder_ack WHERE id = :id")
    fun ack(id: String): ReminderAckEntity?

    @Query("SELECT * FROM reminder_ack WHERE reminder_id = :reminderId")
    fun acksOf(reminderId: String): List<ReminderAckEntity>

    @Upsert
    fun save(ack: ReminderAckEntity)

    @Query("DELETE FROM reminder_ack WHERE id = :id")
    fun deleteAck(id: String)

    @Query("SELECT * FROM reminder_ack")
    fun acks(): List<ReminderAckEntity>

    @Query("SELECT * FROM reminder_ack")
    fun watchAcks(): Flow<List<ReminderAckEntity>>

    @Query("SELECT * FROM scheduled_alarm")
    fun alarms(): List<ScheduledAlarm>

    @Query("SELECT * FROM scheduled_alarm WHERE tag = :tag")
    fun alarm(tag: String): ScheduledAlarm?

    @Upsert
    fun save(alarm: ScheduledAlarm)

    @Query("DELETE FROM scheduled_alarm WHERE tag = :tag")
    fun deleteAlarm(tag: String)

    @Query("SELECT * FROM event")
    fun events(): List<EventEntity>

    @Query("SELECT * FROM event_exception")
    fun exceptions(): List<EventExceptionEntity>

    @Query("SELECT * FROM task")
    fun tasks(): List<TaskEntity>

    @Query("SELECT * FROM task_completion")
    fun completions(): List<TaskCompletionEntity>

    @Query("SELECT entity_id FROM pending_change WHERE op = 'delete'")
    fun deleting(): List<String>

    @Query("SELECT * FROM app_user WHERE id = :id")
    fun user(id: String): UserEntity?

    @Upsert
    fun save(user: UserEntity)

    @Query("DELETE FROM app_user WHERE id = :id")
    fun deleteUser(id: String)

    @Query("SELECT * FROM app_user ORDER BY id")
    fun users(): List<UserEntity>

    @Query("SELECT * FROM app_user ORDER BY id")
    fun watchUsers(): Flow<List<UserEntity>>

    @Query("SELECT entity_id FROM pending_change WHERE op = 'delete'")
    fun watchDeleting(): Flow<List<String>>

    @Query("SELECT * FROM pending_change ORDER BY ordinal LIMIT :limit")
    fun pending(limit: Int): List<PendingChange>

    @Query("SELECT * FROM pending_change WHERE entity_id = :entityId ORDER BY ordinal")
    fun pendingFor(entityId: String): List<PendingChange>

    @Insert
    fun add(change: PendingChange)

    @Query("DELETE FROM pending_change WHERE change_id = :changeId")
    fun remove(changeId: String)

    @Query("DELETE FROM pending_change WHERE entity_id = :entityId")
    fun removeFor(entityId: String)

    @Query("SELECT COUNT(*) FROM pending_change")
    fun watchPendingCount(): Flow<Int>

    @Query("SELECT value FROM local_meta WHERE `key` = :key")
    fun meta(key: String): String?

    @Upsert
    fun put(meta: LocalMeta)

    @Query("DELETE FROM local_meta WHERE `key` = :key")
    fun clear(key: String)

    @Query("SELECT * FROM local_meta")
    fun watchMeta(): Flow<List<LocalMeta>>
}

/**
 * O app 0.8.0 recebia a foto, não a guardava, mas anotava a versão dela: sem isto, a foto posta
 * antes de atualizar nunca apareceria. Tira a versão e pede a casa toda de novo.
 */
class PhotoMigration : AutoMigrationSpec {
    override fun onPostMigrate(db: SupportSQLiteDatabase) {
        val rows = mutableListOf<Pair<String, String>>()
        db.query("SELECT id, versions FROM person").use {
            while (it.moveToNext()) rows.add(it.getString(0) to it.getString(1))
        }
        rows.forEach { (id, versions) ->
            val values = arrayOf<Any>(withoutPhotoVersion(versions), id)
            db.execSQL("UPDATE person SET versions = ? WHERE id = ?", values)
        }
        db.execSQL("DELETE FROM local_meta WHERE `key` = ?", arrayOf<Any>(MetaKeys.CURSOR))
    }
}

/**
 * O app anterior pulava as listas que não conhecia, mas avançava o cursor: sem isto, as criadas
 * antes de atualizar nunca chegariam.
 */
class ListsMigration : AutoMigrationSpec {
    override fun onPostMigrate(db: SupportSQLiteDatabase) {
        db.execSQL("DELETE FROM local_meta WHERE `key` = ?", arrayOf<Any>(MetaKeys.CURSOR))
    }
}

/** Como nas listas: o app anterior pulou as tarefas e as etiquetas, mas avançou o cursor. */
class TasksMigration : AutoMigrationSpec {
    override fun onPostMigrate(db: SupportSQLiteDatabase) {
        db.execSQL("DELETE FROM local_meta WHERE `key` = ?", arrayOf<Any>(MetaKeys.CURSOR))
    }
}

/**
 * O app anterior anotava a versão da repetição sem guardá-la, e pulou as conclusões. Tira a
 * versão e pede a casa toda de novo.
 */
class RecurrenceMigration : AutoMigrationSpec {
    override fun onPostMigrate(db: SupportSQLiteDatabase) {
        val rows = mutableListOf<Pair<String, String>>()
        db.query("SELECT id, versions FROM task").use {
            while (it.moveToNext()) rows.add(it.getString(0) to it.getString(1))
        }
        rows.forEach { (id, versions) ->
            val values = arrayOf<Any>(withoutRecurrenceVersion(versions), id)
            db.execSQL("UPDATE task SET versions = ? WHERE id = ?", values)
        }
        db.execSQL("DELETE FROM local_meta WHERE `key` = ?", arrayOf<Any>(MetaKeys.CURSOR))
    }
}

/** O app anterior pulou os eventos, mas avançou o cursor: pede a casa toda de novo. */
class AgendaMigration : AutoMigrationSpec {
    override fun onPostMigrate(db: SupportSQLiteDatabase) {
        db.execSQL("DELETE FROM local_meta WHERE `key` = ?", arrayOf<Any>(MetaKeys.CURSOR))
    }
}

/** O app anterior pulou os lembretes, mas avançou o cursor: pede a casa toda de novo. */
class RemindersMigration : AutoMigrationSpec {
    override fun onPostMigrate(db: SupportSQLiteDatabase) {
        db.execSQL("DELETE FROM local_meta WHERE `key` = ?", arrayOf<Any>(MetaKeys.CURSOR))
    }
}

/** O app anterior pulou os documentos, mas avançou o cursor: pede a casa toda de novo. */
class DocumentsMigration : AutoMigrationSpec {
    override fun onPostMigrate(db: SupportSQLiteDatabase) {
        db.execSQL("DELETE FROM local_meta WHERE `key` = ?", arrayOf<Any>(MetaKeys.CURSOR))
    }
}

/** O app anterior pulou as doses, mas avançou o cursor: pede a casa toda de novo. */
class VaccinesMigration : AutoMigrationSpec {
    override fun onPostMigrate(db: SupportSQLiteDatabase) {
        db.execSQL("DELETE FROM local_meta WHERE `key` = ?", arrayOf<Any>(MetaKeys.CURSOR))
    }
}

/** O app anterior pulou o aviso de origem das tarefas: pede a casa toda de novo. */
class TaskSourceMigration : AutoMigrationSpec {
    override fun onPostMigrate(db: SupportSQLiteDatabase) {
        db.execSQL("DELETE FROM local_meta WHERE `key` = ?", arrayOf<Any>(MetaKeys.CURSOR))
    }
}

@Database(
    entities = [
        LocalMeta::class,
        PersonEntity::class,
        GroupEntity::class,
        UserEntity::class,
        PendingChange::class,
        ListEntity::class,
        ListItemEntity::class,
        ListFavoriteEntity::class,
        ListMarkCount::class,
        TagEntity::class,
        TaskEntity::class,
        TaskCompletionEntity::class,
        EventEntity::class,
        EventExceptionEntity::class,
        ReminderEntity::class,
        ReminderAckEntity::class,
        ScheduledAlarm::class,
        DocumentTypeEntity::class,
        DocumentEntity::class,
        AttachmentEntity::class,
        KeepOfflineEntity::class,
        LocalFile::class,
        AccessOutbox::class,
        EmergencyCardEntity::class,
        HealthProfileEntity::class,
        HealthProfessionalEntity::class,
        AppointmentEntity::class,
        ExamEntity::class,
        VaccinationEntity::class,
        MedicationEntity::class,
        DoseEntity::class,
    ],
    version = 16,
    autoMigrations = [
        AutoMigration(from = 1, to = 2),
        AutoMigration(from = 2, to = 3),
        AutoMigration(from = 3, to = 4, spec = PhotoMigration::class),
        AutoMigration(from = 4, to = 5, spec = ListsMigration::class),
        AutoMigration(from = 5, to = 6, spec = TasksMigration::class),
        AutoMigration(from = 6, to = 7, spec = RecurrenceMigration::class),
        AutoMigration(from = 7, to = 8, spec = AgendaMigration::class),
        AutoMigration(from = 8, to = 9, spec = RemindersMigration::class),
        AutoMigration(from = 9, to = 10, spec = DocumentsMigration::class),
        AutoMigration(from = 10, to = 11, spec = AttachmentsMigration::class),
        AutoMigration(from = 11, to = 12, spec = HealthMigration::class),
        AutoMigration(from = 12, to = 13, spec = VisitsMigration::class),
        AutoMigration(from = 13, to = 14, spec = VaccinesMigration::class),
        AutoMigration(from = 14, to = 15, spec = MedicationsMigration::class),
        AutoMigration(from = 15, to = 16, spec = TaskSourceMigration::class),
    ],
)
abstract class LarDatabase : RoomDatabase() {
    abstract fun sync(): SyncDao

    abstract fun attachments(): AttachmentDao

    abstract fun health(): HealthDao

    companion object {
        const val NAME = "lar.db"

        /** Abre o banco cifrado, criando o arquivo se preciso. */
        fun open(
            context: Context,
            key: ByteArray,
        ): LarDatabase {
            System.loadLibrary("sqlcipher")
            val database =
                Room
                    .databaseBuilder(context, LarDatabase::class.java, NAME)
                    // A fábrica apaga a chave que recebe: vai uma cópia.
                    .openHelperFactory(SupportOpenHelperFactory(key.copyOf()))
                    .build()
            database.openHelper.writableDatabase
            return database
        }
    }
}
