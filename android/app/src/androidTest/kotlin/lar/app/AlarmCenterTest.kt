package lar.app

import android.Manifest
import android.app.NotificationManager
import androidx.room.Room
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonPrimitive
import lar.app.data.LarDatabase
import lar.app.data.LocalMeta
import lar.app.data.MetaKeys
import lar.app.data.RoomSyncStore
import lar.app.reminders.ACTION_DONE
import lar.app.reminders.ACTION_SNOOZE
import lar.app.reminders.AlarmCenter
import lar.app.sync.REMINDER
import lar.app.sync.SyncEngine
import org.junit.After
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import java.time.Instant
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/** O caminho inteiro no Android: do banco à notificação e às ações dela. */
@RunWith(AndroidJUnit4::class)
class AlarmCenterTest {
    private val instrumentation = InstrumentationRegistry.getInstrumentation()
    private val context = instrumentation.targetContext
    private val manager = context.getSystemService(NotificationManager::class.java)
    private val database = Room.inMemoryDatabaseBuilder(context, LarDatabase::class.java).build()

    /** O Android só mostra e tira notificação de verdade com o relógio de agora. */
    private val now = Instant.now()

    @Before
    fun prepare() {
        instrumentation.uiAutomation.grantRuntimePermission(context.packageName, Manifest.permission.POST_NOTIFICATIONS)
        manager.cancelAll()
        database.sync().put(LocalMeta(MetaKeys.USER_ID, "u-ana"))
        SyncEngine(RoomSyncStore(database)).write(
            null,
            mapOf(
                "origin" to JsonPrimitive("manual"),
                "title" to JsonPrimitive("Tirar a roupa da máquina"),
                "fires_at" to JsonPrimitive(now.minusSeconds(30).toString()),
                "recipient_user_ids" to JsonArray(listOf(JsonPrimitive("u-ana"))),
            ),
            REMINDER,
        )
    }

    @After
    fun close() {
        manager.cancelAll()
        database.close()
    }

    /** A notificação entra e sai de forma assíncrona. */
    private fun shown(expected: Int): Int {
        repeat(50) {
            if (manager.activeNotifications.size == expected) return expected
            Thread.sleep(100)
        }
        return manager.activeNotifications.size
    }

    @Test
    fun tocaComOsTresBotoesEOFeitoEncerra() {
        AlarmCenter.apply(context, database, now)
        assertEquals(1, shown(1))
        val posted = manager.activeNotifications.single()
        assertEquals(
            listOf("Feito", "Dispensar", "Adiar 10 min"),
            posted.notification.actions.map { it.title.toString() },
        )

        AlarmCenter.act(context, database, ACTION_DONE, posted.tag, now)

        assertEquals(0, shown(0))
        assertTrue(database.sync().alarms().isEmpty())
        assertEquals(
            "done",
            database
                .sync()
                .acks()
                .single()
                .action,
        )
    }

    @Test
    fun adiarTiraDaTelaEGuardaAHoraNova() {
        AlarmCenter.apply(context, database, now)
        assertEquals(1, shown(1))

        AlarmCenter.act(context, database, ACTION_SNOOZE, manager.activeNotifications.single().tag, now)

        assertEquals(0, shown(0))
        val alarm = database.sync().alarms().single()
        assertEquals(now.plusSeconds(600).toEpochMilli(), alarm.fireAt)
        assertTrue(alarm.snoozed && !alarm.fired)
    }
}
