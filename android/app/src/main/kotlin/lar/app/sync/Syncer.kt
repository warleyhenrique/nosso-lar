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
import lar.app.data.LarDatabase
import lar.app.data.Local
import lar.app.data.LocalMeta
import lar.app.data.MetaKeys
import lar.app.data.RoomSyncStore
import lar.app.data.keepRole
import lar.app.data.toLocal
import lar.app.files.AttachmentSync
import lar.app.files.AttachmentTransport
import lar.app.files.Attachments
import lar.app.files.FileOps
import lar.app.files.FileWorker
import lar.app.files.Opening
import lar.app.files.PhotoSync
import lar.app.files.Photos
import lar.app.files.referencedPhotos
import lar.app.files.sendOpenings
import lar.app.health.EmergencyFiles
import lar.app.health.rebuildEmergencyCopy
import lar.app.network.HouseException
import lar.app.network.HttpHouse
import lar.app.push.RoomPushMeta
import lar.app.push.reportPush
import lar.app.reminders.AlarmCenter
import lar.app.settings.packBackup
import lar.app.today.packAlerts
import lar.app.update.packRelease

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
            // Antes da rede: a cópia sem cifra esquecida sai mesmo com a casa longe.
            FileOps.dropShared(context)
            try {
                val house = HttpHouse(appVersion)
                val blobs = house.blobs(vault.host, vault.token)
                val photos = PhotoSync(Photos.store(context), blobs)
                val local = RoomSyncStore(database)
                val transport = house.transport(vault.host, vault.token)
                val attachments = house.attachments(vault.host, vault.token)
                val files = AttachmentSync(local, Attachments.store(context), attachments)
                try {
                    // Primeiro: se o resto falhar por um defeito deste app, o aviso ainda chega.
                    checkRelease(database, house, vault.host, vault.token)
                    SyncEngine(local).sync(transport, files, photos::upload)
                    dao.clear(MetaKeys.UPDATE_REQUIRED)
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
                    if (me.role.value == "child") {
                        FileWorker.cancel(context)
                        Attachments.clear(context)
                        FileOps.dropShared(context, everything = true)
                        EmergencyFiles.of(context).deleteAll()
                    }
                    dao.put(LocalMeta(MetaKeys.USER_ID, me.userId.toString()))
                    if (me.role.value == "admin") {
                        try {
                            val report = house.serverStatus(vault.host, vault.token)
                            dao.put(LocalMeta(MetaKeys.SERVER_STATUS, packAlerts(report.alerts)))
                            val backup = report.backup
                            if (backup == null) {
                                dao.clear(MetaKeys.SERVER_BACKUP)
                            } else {
                                dao.put(LocalMeta(MetaKeys.SERVER_BACKUP, packBackup(backup)))
                            }
                            dao.put(LocalMeta(MetaKeys.SERVER_STATUS_AT, System.currentTimeMillis().toString()))
                        } catch (error: HouseException) {
                            Log.w("NossoLar", "situação do servidor não lida: ${error.javaClass.simpleName}")
                        }
                    }
                } catch (error: HouseException) {
                    Log.w("NossoLar", "papel não conferido: ${error.javaClass.simpleName}")
                }
                try {
                    reportPush(RoomPushMeta(database), house.push(vault.host, vault.token))
                } catch (error: HouseException) {
                    // Os dados já foram; o endereço de push vai no próximo sync.
                    Log.w("NossoLar", "endereço de push não enviado: ${error.javaClass.simpleName}")
                }
                settleFiles(context, database, attachments)
                settleEmergency(context, database, house, vault.host, vault.token)
                dao.put(LocalMeta(MetaKeys.LAST_OK, System.currentTimeMillis().toString()))
                dao.clear(MetaKeys.FAILED)
                // O que chegou pode ter encerrado, mudado ou criado um alarme.
                AlarmCenter.after(context, database)
                SyncOutcome.Done
            } catch (error: HouseException) {
                if ((error as? HouseException.Refused)?.code == "app_outdated") {
                    // Nada se perde: as pendências vão depois de atualizar (docs/05-sync.md).
                    dao.put(LocalMeta(MetaKeys.UPDATE_REQUIRED, BuildConfig.VERSION_CODE.toString()))
                }
                val revokedByHouse = (error as? HouseException.Refused)?.code == "device_revoked"
                // Se já pareou de novo, a recusa é do token antigo: não apaga o novo.
                if (revokedByHouse && store.peek()?.token == vault.token) {
                    store.wipe()
                    store.markRevoked()
                    revoked.tryEmit(Unit)
                    SyncScheduler.cancel(context)
                    SyncOutcome.Revoked
                } else {
                    // O que já chegou pode ter desligado a ficha ou revogado alguém: a cópia acompanha.
                    runCatching { rebuildEmergencyCopy(context, database) }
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

    private suspend fun checkRelease(
        database: LarDatabase,
        house: HttpHouse,
        host: String,
        token: String,
    ) {
        try {
            val release = house.release(host, token)
            val dao = database.sync()
            if (release == null) {
                dao.clear(MetaKeys.APP_RELEASE)
            } else {
                dao.put(LocalMeta(MetaKeys.APP_RELEASE, packRelease(release)))
            }
        } catch (error: HouseException) {
            // Sem a casa, o sync para aqui, em vez de esperar o mesmo tempo outra vez.
            if (error is HouseException.Offline) throw error
            Log.w("NossoLar", "versão do app não lida: ${error.javaClass.simpleName}")
        }
    }

    /** Depois do pull: o histórico anotado aqui, a limpeza e o que falta enviar ou baixar. */
    private suspend fun settleFiles(
        context: Context,
        database: LarDatabase,
        house: AttachmentTransport,
    ) {
        val dao = database.attachments()
        try {
            val openings = dao.openings().map { Opening(it.id, it.attachmentId, it.version, it.at) }
            val notAccepted =
                dao
                    .attachments()
                    .filter { it.isNew }
                    .map { it.id }
                    .toSet()
            sendOpenings(openings, notAccepted, house, dao::deleteOpening)
        } catch (error: HouseException) {
            // Os dados já foram; o histórico vai no próximo sync.
            Log.w("NossoLar", "histórico não enviado: ${error.javaClass.simpleName}")
        }
        Attachments.tidy(context, database)
        if (Attachments.hasWork(database)) FileWorker.enqueue(context)
        Attachments.changed()
    }

    /** A ficha sem login: sobem as aberturas anotadas e a cópia é refeita com o que chegou. */
    private suspend fun settleEmergency(
        context: Context,
        database: LarDatabase,
        house: HttpHouse,
        host: String,
        token: String,
    ) {
        val copy = EmergencyFiles.of(context)
        try {
            copy.openings().chunked(EMERGENCY_BATCH).forEach { batch ->
                copy.removeOpenings(house.sendEmergencyOpenings(host, token, batch).toSet())
            }
        } catch (error: Exception) {
            if (error is CancellationException) throw error
            // Os dados já foram; as aberturas vão no próximo sync.
            Log.w("NossoLar", "aberturas da ficha não enviadas: ${error.javaClass.simpleName}")
        }
        try {
            rebuildEmergencyCopy(context, database)
        } catch (error: Exception) {
            // Sem refazer, a cópia antiga fica; o próximo sync tenta de novo.
            Log.e("NossoLar", "cópia da ficha não refeita: ${error.javaClass.name}")
        }
    }
}

private const val EMERGENCY_BATCH = 200
