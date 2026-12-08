package lar.app.data

import androidx.room.ColumnInfo
import androidx.room.Dao
import androidx.room.Entity
import androidx.room.Index
import androidx.room.PrimaryKey
import androidx.room.Query
import androidx.room.Upsert
import androidx.room.migration.AutoMigrationSpec
import androidx.sqlite.db.SupportSQLiteDatabase
import kotlinx.coroutines.flow.Flow

@Entity(tableName = "attachment", indices = [Index(value = ["owner_id"])])
data class AttachmentEntity(
    @PrimaryKey val id: String,
    @ColumnInfo(name = "owner_kind") val ownerKind: String,
    @ColumnInfo(name = "owner_id") val ownerId: String,
    @ColumnInfo(name = "blob_id") val blobId: String,
    val name: String,
    val position: Long?,
    /** A casa preenche, como o tamanho e a data da troca. */
    val mime: String?,
    val size: Long?,
    @ColumnInfo(name = "previous_blob_id") val previousBlobId: String?,
    @ColumnInfo(name = "replaced_at") val replacedAt: String?,
    val versions: String,
    val confirmed: String,
    @ColumnInfo(name = "is_new") val isNew: Boolean,
    val rejection: String?,
)

/** "Manter offline". Só as marcas de quem usa este celular chegam. */
@Entity(tableName = "keep_offline", indices = [Index(value = ["attachment_id"])])
data class KeepOfflineEntity(
    @PrimaryKey val id: String,
    @ColumnInfo(name = "attachment_id") val attachmentId: String,
    @ColumnInfo(name = "user_id") val userId: String?,
    val versions: String,
    val confirmed: String,
    @ColumnInfo(name = "is_new") val isNew: Boolean,
    val rejection: String?,
)

/** Um arquivo guardado neste celular. Não sincroniza. */
@Entity(tableName = "local_file")
data class LocalFile(
    @PrimaryKey val sha256: String,
    val mime: String,
    val size: Long,
    @ColumnInfo(name = "saved_at") val savedAt: Long,
    @ColumnInfo(name = "opened_at") val openedAt: Long?,
)

/** Uma abertura feita neste celular, esperando ir para o histórico da casa. */
@Entity(tableName = "access_outbox")
data class AccessOutbox(
    @PrimaryKey val id: String,
    @ColumnInfo(name = "attachment_id") val attachmentId: String,
    /** "current" ou "previous". */
    val version: String,
    val at: String,
)

@Dao
interface AttachmentDao {
    @Query("SELECT * FROM attachment WHERE id = :id")
    fun attachment(id: String): AttachmentEntity?

    @Upsert
    fun save(attachment: AttachmentEntity)

    @Query("DELETE FROM attachment WHERE id = :id")
    fun deleteAttachment(id: String)

    @Query("SELECT * FROM attachment")
    fun attachments(): List<AttachmentEntity>

    @Query("SELECT * FROM attachment WHERE owner_id = :ownerId")
    fun attachmentsOf(ownerId: String): List<AttachmentEntity>

    @Query("SELECT * FROM attachment ORDER BY position, id")
    fun watchAttachments(): Flow<List<AttachmentEntity>>

    @Query("SELECT * FROM keep_offline WHERE id = :id")
    fun mark(id: String): KeepOfflineEntity?

    @Upsert
    fun save(mark: KeepOfflineEntity)

    @Query("DELETE FROM keep_offline WHERE id = :id")
    fun deleteMark(id: String)

    @Query("SELECT * FROM keep_offline")
    fun marks(): List<KeepOfflineEntity>

    @Query("SELECT * FROM keep_offline WHERE attachment_id = :attachmentId")
    fun marksOf(attachmentId: String): List<KeepOfflineEntity>

    @Query("SELECT * FROM keep_offline")
    fun watchMarks(): Flow<List<KeepOfflineEntity>>

    @Query("SELECT * FROM local_file WHERE sha256 = :sha256")
    fun localFile(sha256: String): LocalFile?

    @Upsert
    fun put(file: LocalFile)

    @Query("DELETE FROM local_file WHERE sha256 = :sha256")
    fun deleteLocalFile(sha256: String)

    @Query("DELETE FROM local_file")
    fun deleteLocalFiles()

    @Query("SELECT * FROM local_file")
    fun localFiles(): List<LocalFile>

    @Query("SELECT * FROM local_file")
    fun watchLocalFiles(): Flow<List<LocalFile>>

    @Upsert
    fun put(opening: AccessOutbox)

    @Query("SELECT * FROM access_outbox ORDER BY at, id")
    fun openings(): List<AccessOutbox>

    @Query("DELETE FROM access_outbox WHERE id = :id")
    fun deleteOpening(id: String)

    @Query("DELETE FROM access_outbox")
    fun deleteOpenings()
}

/** O app anterior pulou os anexos, mas avançou o cursor: pede a casa toda de novo. */
class AttachmentsMigration : AutoMigrationSpec {
    override fun onPostMigrate(db: SupportSQLiteDatabase) {
        db.execSQL("DELETE FROM local_meta WHERE `key` = ?", arrayOf<Any>(MetaKeys.CURSOR))
    }
}
