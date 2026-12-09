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

/** A ficha de emergência de uma pessoa. O id é fixo por pessoa (`healthId`). */
@Entity(tableName = "emergency_card", indices = [Index(value = ["person_id"])])
data class EmergencyCardEntity(
    @PrimaryKey val id: String,
    @ColumnInfo(name = "person_id") val personId: String,
    @ColumnInfo(name = "blood_type") val bloodType: String?,
    val allergies: String?,
    val conditions: String?,
    @ColumnInfo(name = "insurance_document_id") val insuranceDocumentId: String?,
    /** Lista de contatos (pessoa ou nome e telefone), em JSON. */
    @ColumnInfo(name = "emergency_contacts", defaultValue = "[]") val emergencyContacts: String,
    @ColumnInfo(name = "without_login") val withoutLogin: Boolean,
    val versions: String,
    val confirmed: String,
    @ColumnInfo(name = "is_new") val isNew: Boolean,
    val rejection: String?,
)

/** O perfil de saúde de uma pessoa. O id é fixo por pessoa. */
@Entity(tableName = "health_profile", indices = [Index(value = ["person_id"])])
data class HealthProfileEntity(
    @PrimaryKey val id: String,
    @ColumnInfo(name = "person_id") val personId: String,
    @ColumnInfo(name = "diet_restrictions") val dietRestrictions: String?,
    val versions: String,
    val confirmed: String,
    @ColumnInfo(name = "is_new") val isNew: Boolean,
    val rejection: String?,
)

/** Um profissional de saúde, ligado a uma ou mais pessoas. */
@Entity(tableName = "health_professional")
data class HealthProfessionalEntity(
    @PrimaryKey val id: String,
    val name: String,
    val specialty: String?,
    val phone: String?,
    val location: String?,
    /** Lista de ids de pessoa, em JSON: só as que este celular vê. */
    @ColumnInfo(name = "person_ids") val personIds: String,
    val versions: String,
    val confirmed: String,
    @ColumnInfo(name = "is_new") val isNew: Boolean,
    val rejection: String?,
)

@Dao
interface HealthDao {
    @Query("SELECT * FROM emergency_card WHERE id = :id")
    fun card(id: String): EmergencyCardEntity?

    @Upsert
    fun save(card: EmergencyCardEntity)

    @Query("DELETE FROM emergency_card WHERE id = :id")
    fun deleteCard(id: String)

    @Query("SELECT * FROM emergency_card")
    fun cards(): List<EmergencyCardEntity>

    @Query("SELECT * FROM emergency_card ORDER BY id")
    fun watchCards(): Flow<List<EmergencyCardEntity>>

    @Query("SELECT * FROM health_profile WHERE id = :id")
    fun profile(id: String): HealthProfileEntity?

    @Upsert
    fun save(profile: HealthProfileEntity)

    @Query("DELETE FROM health_profile WHERE id = :id")
    fun deleteProfile(id: String)

    @Query("SELECT * FROM health_profile")
    fun profiles(): List<HealthProfileEntity>

    @Query("SELECT * FROM health_profile ORDER BY id")
    fun watchProfiles(): Flow<List<HealthProfileEntity>>

    @Query("SELECT * FROM health_professional WHERE id = :id")
    fun professional(id: String): HealthProfessionalEntity?

    @Upsert
    fun save(professional: HealthProfessionalEntity)

    @Query("DELETE FROM health_professional WHERE id = :id")
    fun deleteProfessional(id: String)

    @Query("SELECT * FROM health_professional")
    fun professionals(): List<HealthProfessionalEntity>

    @Query("SELECT * FROM health_professional ORDER BY name COLLATE NOCASE, id")
    fun watchProfessionals(): Flow<List<HealthProfessionalEntity>>
}

/** O app anterior pulou a saúde, mas avançou o cursor: pede a casa toda de novo. */
class HealthMigration : AutoMigrationSpec {
    override fun onPostMigrate(db: SupportSQLiteDatabase) {
        db.execSQL("DELETE FROM local_meta WHERE `key` = ?", arrayOf<Any>(MetaKeys.CURSOR))
    }
}
