package lar.app

import androidx.sqlite.db.SupportSQLiteDatabase
import androidx.sqlite.db.SupportSQLiteOpenHelper
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import lar.app.data.AttachmentsMigration
import lar.app.data.MetaKeys
import net.zetetic.database.sqlcipher.SupportOpenHelperFactory
import org.junit.Test
import org.junit.runner.RunWith
import kotlin.test.assertEquals

/** Depois de atualizar, o celular pede a casa toda de novo: os anexos que ele pulou chegam. */
@RunWith(AndroidJUnit4::class)
class AttachmentsMigrationTest {
    @Test
    fun zeraSoOCursor() {
        val callback =
            object : SupportSQLiteOpenHelper.Callback(1) {
                override fun onCreate(db: SupportSQLiteDatabase) {
                    db.execSQL("CREATE TABLE local_meta (`key` TEXT PRIMARY KEY, value TEXT NOT NULL)")
                }

                override fun onUpgrade(
                    db: SupportSQLiteDatabase,
                    oldVersion: Int,
                    newVersion: Int,
                ) = Unit
            }
        val context = InstrumentationRegistry.getInstrumentation().targetContext
        val name = "attachments-migration-test.db"
        context.deleteDatabase(name)
        val configuration =
            SupportSQLiteOpenHelper.Configuration
                .builder(context)
                .name(name)
                .callback(callback)
                .build()
        System.loadLibrary("sqlcipher")
        SupportOpenHelperFactory(ByteArray(32) { 1 }).create(configuration).use { helper ->
            val db = helper.writableDatabase
            db.execSQL("INSERT INTO local_meta VALUES ('${MetaKeys.CURSOR}', '42'), ('${MetaKeys.ROLE}', 'admin')")

            AttachmentsMigration().onPostMigrate(db)

            val keys = mutableListOf<String>()
            db.query("SELECT `key` FROM local_meta").use { while (it.moveToNext()) keys.add(it.getString(0)) }
            assertEquals(listOf(MetaKeys.ROLE), keys)
        }
    }
}
