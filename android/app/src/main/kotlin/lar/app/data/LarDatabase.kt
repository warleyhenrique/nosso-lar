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

    @Query("SELECT * FROM app_user WHERE id = :id")
    fun user(id: String): UserEntity?

    @Upsert
    fun save(user: UserEntity)

    @Query("DELETE FROM app_user WHERE id = :id")
    fun deleteUser(id: String)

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

@Database(
    entities = [
        LocalMeta::class,
        PersonEntity::class,
        GroupEntity::class,
        UserEntity::class,
        PendingChange::class,
    ],
    version = 4,
    autoMigrations = [
        AutoMigration(from = 1, to = 2),
        AutoMigration(from = 2, to = 3),
        AutoMigration(from = 3, to = 4, spec = PhotoMigration::class),
    ],
)
abstract class LarDatabase : RoomDatabase() {
    abstract fun sync(): SyncDao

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
