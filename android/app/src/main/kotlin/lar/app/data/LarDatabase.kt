package lar.app.data

import android.content.Context
import androidx.room.Database
import androidx.room.Entity
import androidx.room.PrimaryKey
import androidx.room.Room
import androidx.room.RoomDatabase
import net.zetetic.database.sqlcipher.SupportOpenHelperFactory

/** Dados do próprio banco. O sync (F0.5) guarda o cursor aqui. */
@Entity(tableName = "local_meta")
data class LocalMeta(
    @PrimaryKey val key: String,
    val value: String,
)

@Database(entities = [LocalMeta::class], version = 1)
abstract class LarDatabase : RoomDatabase() {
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
