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
    /** Os remédios em uso, só nome e dose, em JSON: quem calcula é a casa. */
    @ColumnInfo(defaultValue = "[]") val medications: String = "[]",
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

/** Uma dose de vacina. A esperada nasce na casa; a avulsa, em qualquer aparelho. */
@Entity(tableName = "vaccination", indices = [Index(value = ["person_id"])])
data class VaccinationEntity(
    @PrimaryKey val id: String,
    @ColumnInfo(name = "person_id") val personId: String,
    val vaccine: String,
    @ColumnInfo(name = "dose_label") val doseLabel: String?,
    @ColumnInfo(name = "applied_on") val appliedOn: String?,
    @ColumnInfo(name = "due_on") val dueOn: String?,
    @ColumnInfo(name = "calendar_key") val calendarKey: String?,
    val place: String?,
    val lot: String?,
    @ColumnInfo(name = "next_due_on") val nextDueOn: String?,
    val versions: String,
    val confirmed: String,
    @ColumnInfo(name = "is_new") val isNew: Boolean,
    val rejection: String?,
)

/** Uma consulta de uma pessoa. O evento da agenda (se futura) nasce na casa. */
@Entity(tableName = "appointment", indices = [Index(value = ["person_id"])])
data class AppointmentEntity(
    @PrimaryKey val id: String,
    @ColumnInfo(name = "person_id") val personId: String,
    @ColumnInfo(name = "professional_id") val professionalId: String?,
    @ColumnInfo(name = "starts_at") val startsAt: String?,
    val reason: String?,
    val notes: String?,
    @ColumnInfo(name = "follow_up_of_id") val followUpOfId: String?,
    val versions: String,
    val confirmed: String,
    @ColumnInfo(name = "is_new") val isNew: Boolean,
    val rejection: String?,
)

/** Um exame de uma pessoa: pedido, agendado, feito ou com o resultado recebido. */
@Entity(tableName = "exam", indices = [Index(value = ["person_id"])])
data class ExamEntity(
    @PrimaryKey val id: String,
    @ColumnInfo(name = "person_id") val personId: String,
    val name: String,
    val status: String?,
    @ColumnInfo(name = "requested_by_professional_id") val requestedByProfessionalId: String?,
    @ColumnInfo(name = "appointment_id") val appointmentId: String?,
    @ColumnInfo(name = "scheduled_at") val scheduledAt: String?,
    @ColumnInfo(name = "requested_on") val requestedOn: String?,
    val lab: String?,
    val versions: String,
    val confirmed: String,
    @ColumnInfo(name = "is_new") val isNew: Boolean,
    val rejection: String?,
)

/** Um remédio. Os horários não são gravados um a um: o celular os calcula. */
@Entity(tableName = "medication", indices = [Index(value = ["person_id"])])
data class MedicationEntity(
    @PrimaryKey val id: String,
    @ColumnInfo(name = "person_id") val personId: String,
    val name: String,
    val dose: String?,
    /** Lista de "HH:MM", em JSON. */
    val times: String,
    @ColumnInfo(name = "as_needed") val asNeeded: Boolean,
    @ColumnInfo(name = "min_interval_hours") val minIntervalHours: Long?,
    @ColumnInfo(name = "starts_on") val startsOn: String?,
    @ColumnInfo(name = "ends_on") val endsOn: String?,
    val continuous: Boolean,
    @ColumnInfo(name = "prescribed_by_id") val prescribedById: String?,
    @ColumnInfo(name = "ended_at") val endedAt: String?,
    val versions: String,
    val confirmed: String,
    @ColumnInfo(name = "is_new") val isNew: Boolean,
    val rejection: String?,
)

/** Uma dose registrada: tomada, não tomada ou esquecida (só a casa grava esta). */
@Entity(tableName = "dose", indices = [Index(value = ["medication_id", "scheduled_at"])])
data class DoseEntity(
    @PrimaryKey val id: String,
    @ColumnInfo(name = "medication_id") val medicationId: String,
    @ColumnInfo(name = "scheduled_at") val scheduledAt: String?,
    val status: String,
    @ColumnInfo(name = "by_user_id") val byUserId: String?,
    val at: String?,
    val versions: String,
    val confirmed: String,
    @ColumnInfo(name = "is_new") val isNew: Boolean,
    val rejection: String?,
)

@Dao
interface HealthDao {
    @Query("SELECT * FROM medication WHERE id = :id")
    fun medication(id: String): MedicationEntity?

    @Upsert
    fun save(medication: MedicationEntity)

    @Query("DELETE FROM medication WHERE id = :id")
    fun deleteMedication(id: String)

    @Query("SELECT * FROM medication")
    fun medications(): List<MedicationEntity>

    @Query("SELECT * FROM medication ORDER BY name COLLATE NOCASE, id")
    fun watchMedications(): Flow<List<MedicationEntity>>

    @Query("SELECT * FROM dose WHERE id = :id")
    fun dose(id: String): DoseEntity?

    @Upsert
    fun save(dose: DoseEntity)

    @Query("DELETE FROM dose WHERE id = :id")
    fun deleteDose(id: String)

    @Query("SELECT * FROM dose")
    fun doses(): List<DoseEntity>

    @Query("SELECT * FROM dose WHERE medication_id = :medicationId")
    fun dosesOf(medicationId: String): List<DoseEntity>

    @Query("SELECT * FROM dose ORDER BY id")
    fun watchDoses(): Flow<List<DoseEntity>>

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

    @Query("SELECT * FROM appointment WHERE id = :id")
    fun appointment(id: String): AppointmentEntity?

    @Upsert
    fun save(appointment: AppointmentEntity)

    @Query("DELETE FROM appointment WHERE id = :id")
    fun deleteAppointment(id: String)

    @Query("SELECT * FROM appointment")
    fun appointments(): List<AppointmentEntity>

    @Query("SELECT * FROM appointment ORDER BY id")
    fun watchAppointments(): Flow<List<AppointmentEntity>>

    @Query("SELECT * FROM exam WHERE id = :id")
    fun exam(id: String): ExamEntity?

    @Upsert
    fun save(exam: ExamEntity)

    @Query("DELETE FROM exam WHERE id = :id")
    fun deleteExam(id: String)

    @Query("SELECT * FROM exam")
    fun exams(): List<ExamEntity>

    @Query("SELECT * FROM exam ORDER BY id")
    fun watchExams(): Flow<List<ExamEntity>>
}

/** O app anterior pulou a saúde, mas avançou o cursor: pede a casa toda de novo. */
class HealthMigration : AutoMigrationSpec {
    override fun onPostMigrate(db: SupportSQLiteDatabase) {
        db.execSQL("DELETE FROM local_meta WHERE `key` = ?", arrayOf<Any>(MetaKeys.CURSOR))
    }
}

/** As consultas e os exames chegam da casa toda de novo, com o evento de saúde e os campos novos dele. */
class VisitsMigration : AutoMigrationSpec {
    override fun onPostMigrate(db: SupportSQLiteDatabase) {
        db.execSQL("DELETE FROM local_meta WHERE `key` = ?", arrayOf<Any>(MetaKeys.CURSOR))
    }
}

/** O app anterior pulou os remédios e as doses, mas avançou o cursor: pede a casa toda de novo. */
class MedicationsMigration : AutoMigrationSpec {
    override fun onPostMigrate(db: SupportSQLiteDatabase) {
        db.execSQL("DELETE FROM local_meta WHERE `key` = ?", arrayOf<Any>(MetaKeys.CURSOR))
    }
}
