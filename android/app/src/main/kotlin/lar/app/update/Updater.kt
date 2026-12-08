package lar.app.update

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.provider.Settings
import android.util.Log
import androidx.core.net.toUri
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import lar.app.BuildConfig
import lar.app.data.Local
import lar.app.network.HouseException
import lar.app.network.HttpHouse
import lar.app.sync.appVersion
import java.io.File

sealed interface UpdateStatus {
    data object Idle : UpdateStatus

    data object Downloading : UpdateStatus

    /** Baixada. `confirm` abre o instalador de novo, se o Android não o mostrou. */
    data class Ready(
        val confirm: Intent,
    ) : UpdateStatus

    data class Failed(
        val message: String,
    ) : UpdateStatus
}

private const val FAILED_INSTALL = "O Android não instalou a versão nova. Tente de novo."

/** Baixa da casa e entrega ao instalador do Android (docs/06-seguranca.md). */
object Updater {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val state = MutableStateFlow<UpdateStatus>(UpdateStatus.Idle)
    val status = state.asStateFlow()

    fun start(context: Context) {
        val app = context.applicationContext
        val current = state.value
        if (current == UpdateStatus.Downloading) return
        if (current is UpdateStatus.Ready) {
            app.startActivity(current.confirm)
            return
        }
        // "Instalar apps desconhecidos": o Android pede uma vez, numa tela dele.
        if (!app.packageManager.canRequestPackageInstalls()) {
            val settings =
                Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, "package:${app.packageName}".toUri())
            app.startActivity(settings.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            state.value = UpdateStatus.Failed("Permita a instalação e toque em Atualizar de novo.")
            return
        }
        state.value = UpdateStatus.Downloading
        scope.launch {
            val file = File(app.cacheDir, "nosso-lar.apk")
            try {
                download(app, file)
            } catch (error: CancellationException) {
                throw error
            } catch (error: HouseException.Offline) {
                state.value = UpdateStatus.Failed("Não deu para baixar. Confira a VPN e o espaço no celular.")
            } catch (error: Exception) {
                Log.w("NossoLar", "atualização falhou: ${error.javaClass.name}")
                state.value = UpdateStatus.Failed("Não deu para baixar a versão nova. Tente de novo.")
            } finally {
                // O instalador já tem a cópia dele.
                file.delete()
            }
        }
    }

    private suspend fun download(
        context: Context,
        file: File,
    ) {
        val vault = Local.store(context).peek()
        if (vault == null) {
            state.value = UpdateStatus.Idle
            return
        }
        val house = HttpHouse(appVersion)
        // Pergunta de novo: outra versão pode ter sido publicada desde o último sync.
        val release = house.release(vault.host, vault.token)
        if (release == null || release.versionCode <= BuildConfig.VERSION_CODE) {
            state.value = UpdateStatus.Failed("Não há versão nova publicada na casa.")
            return
        }
        house.downloadApk(vault.host, vault.token, release.sha256, file)
        // Antes de entregar: o que o instalador responder vale mais.
        state.value = UpdateStatus.Idle
        install(context, file)
    }

    private fun install(
        context: Context,
        file: File,
    ) {
        val installer = context.packageManager.packageInstaller
        val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL)
        params.setAppPackageName(context.packageName)
        params.setSize(file.length())
        val id = installer.createSession(params)
        try {
            write(context, installer.openSession(id), id, file)
        } catch (error: Exception) {
            installer.abandonSession(id)
            throw error
        }
    }

    private fun write(
        context: Context,
        opened: PackageInstaller.Session,
        id: Int,
        file: File,
    ) {
        opened.use { session ->
            session.openWrite("nosso-lar.apk", 0, file.length()).use { output ->
                file.inputStream().use { it.copyTo(output) }
                session.fsync(output)
            }
            // O sistema preenche o resultado: por isso o PendingIntent não pode ser imutável.
            val result =
                PendingIntent.getBroadcast(
                    context,
                    id,
                    Intent(context, InstallReceiver::class.java),
                    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE,
                )
            session.commit(result.intentSender)
        }
    }

    internal fun confirm(
        context: Context,
        intent: Intent,
    ) {
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        state.value = UpdateStatus.Ready(intent)
        // Com o app fora da frente o Android não abre: aí o botão "Atualizar" abre.
        context.startActivity(intent)
    }

    internal fun installCancelled() {
        state.value = UpdateStatus.Idle
    }

    internal fun installFailed() {
        state.value = UpdateStatus.Failed(FAILED_INSTALL)
    }
}

/** O que o instalador responde. */
class InstallReceiver : BroadcastReceiver() {
    override fun onReceive(
        context: Context,
        intent: Intent,
    ) {
        when (intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)) {
            PackageInstaller.STATUS_PENDING_USER_ACTION ->
                intent.getParcelableExtra(Intent.EXTRA_INTENT, Intent::class.java)?.let {
                    Updater.confirm(context, it)
                }
            // Deu certo, ou a pessoa cancelou.
            PackageInstaller.STATUS_SUCCESS, PackageInstaller.STATUS_FAILURE_ABORTED ->
                Updater.installCancelled()
            else -> Updater.installFailed()
        }
    }
}
