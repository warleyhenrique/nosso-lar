package lar.app.sync

import android.content.Context
import android.util.Log
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import lar.app.BuildConfig
import lar.app.data.Local
import lar.app.data.LocalMeta
import lar.app.data.MetaKeys
import lar.app.data.RoomSyncStore
import lar.app.data.keepRole
import lar.app.data.toLocal
import lar.app.files.PhotoSync
import lar.app.files.Photos
import lar.app.files.referencedPhotos
import lar.app.network.HouseException
import lar.app.network.HttpHouse
import lar.app.push.RoomPushMeta
import lar.app.push.reportPush
import lar.app.reminders.AlarmCenter

enum class SyncOutcome { Done, Failed, Revoked, NotPaired }

val appVersion = "${BuildConfig.VERSION_NAME} (${BuildConfig.VERSION_CODE})"

/** Um sync por vez, venha da tela ou do WorkManager. */
object Syncer {
    private val mutex = Mutex()

    /** Avisa a tela quando a casa desconecta o celular durante um sync. */
    val revoked = MutableSharedFlow<Unit>(extraBufferCapacity = 1)

    suspend fun sync(context: Context): SyncOutcome =
        withContext(Dispatchers.IO) { mutex.withLock { run(context.applicationContext) } }

    private suspend fun run(context: Context): SyncOutcome {
        val store = Local.store(context)
        return try {
            // Sem apagar nada se o cofre não abrir: quem decide isso é a tela.
            val (vault, database) = store.openPaired() ?: return SyncOutcome.NotPaired
            val dao = database.sync()
            try {
                val house = HttpHouse(appVersion)
                val blobs = house.blobs(vault.host, vault.token)
                val photos = PhotoSync(Photos.store(context), blobs)
                val local = RoomSyncStore(database)
                val transport = house.transport(vault.host, vault.token)
                try {
                    SyncEngine(local).sync(transport, photos::upload)
                } finally {
                    // O que chegou conta mesmo se o resto falhar: um "Feito" tira a notificação.
                    AlarmCenter.after(context, database)
                }
                val people = dao.people().map { it.toLocal() }
                val wanted = referencedPhotos(people, local.pending(Int.MAX_VALUE))
                photos.download(wanted)
                photos.clean(wanted)
                Photos.changed()
                Photos.dropStaleCapture(context)
                try {
                    val me = house.me(vault.host, vault.token)
                    database.keepRole(me.role.value)
                    dao.put(LocalMeta(MetaKeys.USER_ID, me.userId.toString()))
                } catch (error: HouseException) {
                    Log.w("NossoLar", "papel não conferido: ${error.javaClass.simpleName}")
                }
                try {
                    reportPush(RoomPushMeta(database), house.push(vault.host, vault.token))
                } catch (error: HouseException) {
                    // Os dados já foram; o endereço de push vai no próximo sync.
                    Log.w("NossoLar", "endereço de push não enviado: ${error.javaClass.simpleName}")
                }
                dao.put(LocalMeta(MetaKeys.LAST_OK, System.currentTimeMillis().toString()))
                dao.clear(MetaKeys.FAILED)
                // O que chegou pode ter encerrado, mudado ou criado um alarme.
                AlarmCenter.after(context, database)
                SyncOutcome.Done
            } catch (error: HouseException) {
                val revokedByHouse = (error as? HouseException.Refused)?.code == "device_revoked"
                // Se já pareou de novo, a recusa é do token antigo: não apaga o novo.
                if (revokedByHouse && store.peek()?.token == vault.token) {
                    store.wipe()
                    store.markRevoked()
                    revoked.tryEmit(Unit)
                    SyncScheduler.cancel(context)
                    SyncOutcome.Revoked
                } else {
                    dao.put(LocalMeta(MetaKeys.FAILED, "1"))
                    SyncOutcome.Failed
                }
            }
        } catch (error: CancellationException) {
            throw error
        } catch (error: Exception) {
            // Só o tipo: a mensagem pode trazer dado da família.
            Log.e("NossoLar", "sync falhou: ${error.javaClass.name}")
            SyncOutcome.Failed
        }
    }
}
