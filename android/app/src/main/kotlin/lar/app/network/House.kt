package lar.app.network

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.long
import lar.api.client.AppApi
import lar.api.client.AttachmentsApi
import lar.api.client.DevicesApi
import lar.api.client.HelloApi
import lar.api.client.ServerApi
import lar.api.client.SyncApi
import lar.api.client.UsersApi
import lar.api.infrastructure.ClientError
import lar.api.infrastructure.ClientException
import lar.api.infrastructure.ServerException
import lar.api.model.AccessLogOpening
import lar.api.model.AccessLogUpload
import lar.api.model.AdultRole
import lar.api.model.Device
import lar.api.model.Error
import lar.api.model.Hello
import lar.api.model.Me
import lar.api.model.PairRequest
import lar.api.model.PairResponse
import lar.api.model.PushRegistration
import lar.api.model.SyncChangeOut
import lar.api.model.SyncEntity
import lar.api.model.SyncPushRequest
import lar.api.model.UserCreate
import lar.app.files.AccessEntry
import lar.app.files.AttachmentTransport
import lar.app.files.BlobTransport
import lar.app.files.Opening
import lar.app.health.EmergencyOpening
import lar.app.push.PushAddress
import lar.app.push.PushTransport
import lar.app.settings.BackupSummary
import lar.app.sync.APPOINTMENT
import lar.app.sync.ATTACHMENT
import lar.app.sync.DELETE
import lar.app.sync.DOCUMENT
import lar.app.sync.DOCUMENT_TYPE
import lar.app.sync.DOSE
import lar.app.sync.EMERGENCY_CARD
import lar.app.sync.EVENT
import lar.app.sync.EVENT_EXCEPTION
import lar.app.sync.EXAM
import lar.app.sync.GROUP
import lar.app.sync.HEALTH_PROFESSIONAL
import lar.app.sync.HEALTH_PROFILE
import lar.app.sync.Incoming
import lar.app.sync.KEEP_OFFLINE
import lar.app.sync.LIST
import lar.app.sync.LIST_FAVORITE
import lar.app.sync.LIST_ITEM
import lar.app.sync.MEDICATION
import lar.app.sync.Outcome
import lar.app.sync.PERSON
import lar.app.sync.Page
import lar.app.sync.PendingMutation
import lar.app.sync.REMINDER
import lar.app.sync.REMINDER_ACK
import lar.app.sync.SyncTransport
import lar.app.sync.TAG
import lar.app.sync.TASK
import lar.app.sync.TASK_COMPLETION
import lar.app.sync.UPSERT
import lar.app.sync.USER
import lar.app.sync.VACCINATION
import lar.app.today.AdminAlert
import lar.app.update.Release
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.File
import java.io.IOException
import java.security.DigestInputStream
import java.security.MessageDigest
import java.time.OffsetDateTime
import java.util.UUID
import java.util.concurrent.TimeUnit
import javax.net.ssl.SSLException

sealed class HouseException(
    cause: Throwable,
) : Exception(cause) {
    /** Não deu para falar com a casa. */
    class Offline(
        cause: Throwable,
    ) : HouseException(cause)

    /** O certificado não é o do endereço digitado. */
    class WrongAddress(
        cause: Throwable,
    ) : HouseException(cause)

    /** A casa respondeu com um erro do contrato. */
    class Refused(
        val code: String,
        val retryAfterSeconds: Int?,
        cause: Throwable,
    ) : HouseException(cause)
}

/** O que o app pede à casa. */
interface House {
    suspend fun hello(host: String): Hello

    suspend fun pair(
        host: String,
        userId: UUID,
        password: String,
        deviceName: String,
    ): PairResponse

    /** Devolve se a casa tem o endereço de push deste celular. */
    suspend fun checkDevice(
        host: String,
        token: String,
    ): Boolean

    suspend fun revoke(
        host: String,
        token: String,
        deviceId: String,
    )
}

private val ENTITIES =
    setOf(
        PERSON,
        GROUP,
        USER,
        LIST,
        LIST_ITEM,
        LIST_FAVORITE,
        TAG,
        TASK,
        TASK_COMPLETION,
        EVENT,
        EVENT_EXCEPTION,
        REMINDER,
        REMINDER_ACK,
        DOCUMENT_TYPE,
        DOCUMENT,
        ATTACHMENT,
        KEEP_OFFLINE,
        EMERGENCY_CARD,
        HEALTH_PROFILE,
        HEALTH_PROFESSIONAL,
        APPOINTMENT,
        EXAM,
        VACCINATION,
        MEDICATION,
        DOSE,
    )
private val OPS = setOf(UPSERT, DELETE, "revoke")

/** "https://Casa.Exemplo/" vira "casa.exemplo". */
fun normalizeHost(typed: String): String =
    typed
        .trim()
        .lowercase()
        .substringAfter("://")
        .substringBefore('/')

/** A situação do servidor: os avisos e o último backup. */
data class ServerReport(
    val alerts: List<AdminAlert>,
    val backup: BackupSummary?,
)

class HttpHouse(
    private val appVersion: String,
    private val baseUrl: (String) -> String = { "https://$it/api/v1" },
) : House {
    // Sem log do OkHttp: nada de token ou senha no logcat.
    private val plain =
        OkHttpClient
            .Builder()
            .connectTimeout(10, TimeUnit.SECONDS)
            .readTimeout(20, TimeUnit.SECONDS)
            // Um redirecionamento não pode levar a senha para outro lugar.
            .followRedirects(false)
            .followSslRedirects(false)
            .build()

    private fun client(token: String?): OkHttpClient =
        plain
            .newBuilder()
            .addInterceptor { chain ->
                val request =
                    chain
                        .request()
                        .newBuilder()
                        .header("X-Requested-With", "lar")
                        .header("X-Lar-App-Version", appVersion)
                if (token != null) request.header("Authorization", "Bearer $token")
                chain.proceed(request.build())
            }.build()

    override suspend fun hello(host: String): Hello = call { HelloApi(baseUrl(host), client(null)).getHello() }

    override suspend fun pair(
        host: String,
        userId: UUID,
        password: String,
        deviceName: String,
    ): PairResponse =
        call {
            DevicesApi(baseUrl(host), client(null))
                .pairDevice(PairRequest(userId, password, deviceName, appVersion))
        }

    override suspend fun checkDevice(
        host: String,
        token: String,
    ): Boolean = call { DevicesApi(baseUrl(host), client(token)).getCurrentDevice() }.device.push

    override suspend fun revoke(
        host: String,
        token: String,
        deviceId: String,
    ) {
        call { DevicesApi(baseUrl(host), client(token)).revokeDevice(UUID.fromString(deviceId)) }
    }

    /** Quem usa este celular. */
    suspend fun me(
        host: String,
        token: String,
    ): Me = call { DevicesApi(baseUrl(host), client(token)).getCurrentDevice() }.me

    /** Os avisos do servidor e do backup. Só o admin recebe. */
    suspend fun serverStatus(
        host: String,
        token: String,
    ): ServerReport {
        val status = call { ServerApi(baseUrl(host), client(token)).getServerStatus() }
        return ServerReport(
            status.alerts.map { AdminAlert(it.kind.value, it.since?.toString(), it.days, it.pct) },
            status.backup?.let {
                BackupSummary(
                    finishedAt = it.finishedAt.toString(),
                    ok = it.ok,
                    b2Ok = it.b2Ok,
                    b2LastOkAt = it.b2LastOkAt?.toString(),
                    b2SizeBytes = it.b2SizeBytes,
                    hdLastOkAt = it.hdLastOkAt?.toString(),
                    restoreTestedOn = it.restoreTestedOn,
                    diskUsedPct = it.diskUsedPct,
                )
            },
        )
    }

    /** A versão do app publicada na casa. Nulo antes da primeira publicação. */
    suspend fun release(
        host: String,
        token: String,
    ): Release? =
        try {
            val published = call { AppApi(baseUrl(host), client(token)).getAppRelease() }
            Release(published.versionCode, published.versionName, published.sha256)
        } catch (error: HouseException.Refused) {
            if (error.code != "not_found") throw error
            null
        }

    /** Grava o APK em `target`. Um arquivo diferente do anunciado não fica no celular. */
    suspend fun downloadApk(
        host: String,
        token: String,
        sha256: String,
        target: File,
    ) = call {
        val request = Request.Builder().url("${baseUrl(host)}/app/latest.apk").build()
        client(token).newCall(request).execute().use { response ->
            if (!response.isSuccessful) throw refusedBody(response.body.string())
            val digest = MessageDigest.getInstance("SHA-256")
            DigestInputStream(response.body.byteStream(), digest).use { input ->
                target.outputStream().use { input.copyTo(it) }
            }
            if (digest.digest().joinToString("") { "%02x".format(it) } != sha256) {
                target.delete()
                throw HouseException.Refused("apk_mismatch", null, IOException())
            }
        }
    }

    suspend fun devices(
        host: String,
        token: String,
    ): List<Device> = call { DevicesApi(baseUrl(host), client(token)).listDevices() }

    /** Dá acesso a uma pessoa e devolve a senha temporária. */
    suspend fun createUser(
        host: String,
        token: String,
        personId: String,
        login: String,
        role: String,
    ): String =
        call {
            val body = UserCreate(UUID.fromString(personId), login, AdultRole.entries.first { it.value == role })
            UsersApi(baseUrl(host), client(token)).createUser(body)
        }.temporaryPassword

    /** Só vai o que foi informado. */
    suspend fun updateUser(
        host: String,
        token: String,
        userId: String,
        role: String? = null,
        active: Boolean? = null,
    ) {
        val fields = mutableMapOf<String, JsonPrimitive>()
        if (role != null) fields["role"] = JsonPrimitive(role)
        if (active != null) fields["active"] = JsonPrimitive(active)
        call { UsersApi(baseUrl(host), client(token)).updateUser(UUID.fromString(userId), JsonObject(fields)) }
    }

    suspend fun resetUserPassword(
        host: String,
        token: String,
        userId: String,
    ): String =
        call { UsersApi(baseUrl(host), client(token)).resetUserPassword(UUID.fromString(userId)) }
            .temporaryPassword

    /** O endereço de push de um celular pareado. */
    fun push(
        host: String,
        token: String,
    ): PushTransport =
        object : PushTransport {
            private val api = DevicesApi(baseUrl(host), client(token))

            override suspend fun register(address: PushAddress) {
                call { api.registerPush(PushRegistration(address.endpoint, address.key, address.auth)) }
            }

            override suspend fun unregister() {
                call { api.unregisterPush() }
            }
        }

    /** Os arquivos, pelo OkHttp direto: o cliente gerado baixaria para um arquivo sem cifra. */
    fun blobs(
        host: String,
        token: String,
    ): BlobTransport =
        object : BlobTransport {
            private val http = client(token)

            private fun request(sha256: String) = Request.Builder().url("${baseUrl(host)}/blobs/$sha256")

            // A resposta ao HEAD não tem corpo: o motivo de uma recusa vem do envio ou do sync.
            override suspend fun exists(sha256: String): Boolean =
                call { http.newCall(request(sha256).head().build()).execute().use { it.isSuccessful } }

            override suspend fun upload(
                sha256: String,
                content: ByteArray,
            ) = call {
                val body = content.toRequestBody("application/octet-stream".toMediaType())
                http.newCall(request(sha256).put(body).build()).execute().use {
                    if (!it.isSuccessful) throw refusedBody(it.body.string())
                }
            }

            override suspend fun download(sha256: String): ByteArray? =
                call {
                    http.newCall(request(sha256).build()).execute().use {
                        when {
                            it.isSuccessful -> it.body.bytes()
                            it.code == 404 -> null
                            else -> throw refusedBody(it.body.string())
                        }
                    }
                }
        }

    /**
     * Os arquivos dos documentos. Saem só pelo anexo, e pelo OkHttp direto, como as fotos: nada vai
     * para o disco sem cifra.
     */
    fun attachments(
        host: String,
        token: String,
    ): AttachmentTransport =
        object : AttachmentTransport, BlobTransport by blobs(host, token) {
            private val http = client(token)
            private val api = AttachmentsApi(baseUrl(host), client(token))

            private suspend fun fetch(path: String): ByteArray? =
                call {
                    http.newCall(Request.Builder().url("${baseUrl(host)}$path").build()).execute().use {
                        when {
                            it.isSuccessful -> it.body.bytes()
                            it.code == 404 -> null
                            else -> throw refusedBody(it.body.string())
                        }
                    }
                }

            private fun version(previous: Boolean) = if (previous) "previous" else "current"

            override suspend fun file(
                attachmentId: String,
                previous: Boolean,
                keepOffline: Boolean,
            ): ByteArray? {
                val purpose = if (keepOffline) "keep_offline" else "open"
                return fetch("/attachments/$attachmentId/file?version=${version(previous)}&purpose=$purpose")
            }

            override suspend fun thumb(
                attachmentId: String,
                previous: Boolean,
            ): ByteArray? = fetch("/attachments/$attachmentId/thumb?version=${version(previous)}")

            override suspend fun send(openings: List<Opening>): List<String> {
                val entries =
                    openings.map { opening ->
                        AccessLogOpening(
                            UUID.fromString(opening.id),
                            UUID.fromString(opening.attachmentId),
                            AccessLogOpening.Version.entries.first { it.value == opening.version },
                            OffsetDateTime.parse(opening.at),
                        )
                    }
                return call { api.sendAccessLog(AccessLogUpload(entries)) }.results.map { it.id.toString() }
            }

            override suspend fun accessLog(documentId: String): List<AccessEntry> =
                call { api.getDocumentAccessLog(UUID.fromString(documentId)) }.map {
                    AccessEntry(
                        userId = it.userId.toString(),
                        deviceName = it.deviceName,
                        attachmentName = it.attachmentName,
                        downloaded = it.action.value == "downloaded",
                        previous = it.version.value == "previous",
                        at = it.at.toInstant(),
                    )
                }
        }

    /**
     * As aberturas da ficha sem login (ADR 0044). Devolve os ids que a casa respondeu, aceitos ou
     * recusados: uma recusada não passa depois, então sai da fila do mesmo jeito.
     */
    suspend fun sendEmergencyOpenings(
        host: String,
        token: String,
        openings: List<EmergencyOpening>,
    ): List<String> =
        call {
            val entries =
                JsonArray(
                    openings.map {
                        JsonObject(
                            mapOf(
                                "id" to JsonPrimitive(it.id),
                                "person_id" to JsonPrimitive(it.personId),
                                "at" to JsonPrimitive(it.at),
                            ),
                        )
                    },
                )
            val body =
                JsonObject(
                    mapOf("entries" to entries),
                ).toString().toRequestBody("application/json".toMediaType())
            val request =
                Request
                    .Builder()
                    .url("${baseUrl(host)}/emergency-card/openings")
                    .post(body)
                    .build()
            client(token).newCall(request).execute().use { response ->
                val text = response.body.string()
                if (!response.isSuccessful) throw refusedBody(text)
                Json
                    .parseToJsonElement(text)
                    .jsonObject["results"]!!
                    .jsonArray
                    .map { it.jsonObject["id"]!!.jsonPrimitive.content }
            }
        }

    /** O sync de um celular pareado. */
    fun transport(
        host: String,
        token: String,
    ): SyncTransport =
        object : SyncTransport {
            private val api = SyncApi(baseUrl(host), client(token))

            override suspend fun push(changes: List<PendingMutation>): List<Outcome> =
                call { api.pushChanges(SyncPushRequest(changes.map(::outgoing))) }.results.map { result ->
                    Outcome(
                        changeId = result.changeId.toString(),
                        accepted = result.status.value == "accepted",
                        versions = result.versions?.toVersions().orEmpty(),
                        reason = result.reason?.value,
                    )
                }

            override suspend fun pull(after: Long): Page {
                val page = call { api.pullChanges(after) }
                // Um app mais antigo que a casa pula o que não conhece, em vez de parar o sync.
                val known = page.changes.filter { it.entity.value in ENTITIES && it.op.value in OPS }
                val changes =
                    known.map {
                        Incoming(
                            entityId = it.entityId.toString(),
                            op = it.op.value,
                            fields = it.fields,
                            versions = it.versions.toVersions(),
                            entity = it.entity.value,
                        )
                    }
                return Page(changes, page.nextCursor, page.hasMore)
            }
        }

    private fun outgoing(change: PendingMutation) =
        SyncChangeOut(
            changeId = UUID.fromString(change.changeId),
            entity = SyncEntity.entries.first { it.value == change.entity },
            entityId = UUID.fromString(change.entityId),
            op = SyncChangeOut.Op.entries.first { it.value == change.op },
            fields = change.fields,
            baseVersions = JsonObject(change.baseVersions.mapValues { JsonPrimitive(it.value) }),
        )

    private fun JsonObject.toVersions(): Map<String, Long> = mapValues { it.value.jsonPrimitive.long }

    private suspend fun <T> call(block: () -> T): T =
        withContext(Dispatchers.IO) {
            try {
                block()
            } catch (error: HouseException) {
                throw error
            } catch (error: ClientException) {
                throw refused(error)
            } catch (error: SSLException) {
                throw HouseException.WrongAddress(error)
            } catch (error: IOException) {
                throw HouseException.Offline(error)
            } catch (error: ServerException) {
                throw HouseException.Offline(error)
            } catch (error: RuntimeException) {
                // Endereço que não forma uma URL, ou resposta que não é da casa.
                throw HouseException.Offline(error)
            }
        }

    private fun refused(error: ClientException): HouseException =
        refusedBody((error.response as? ClientError<*>)?.body as? String, error)

    /** Sem um erro do contrato no corpo, não foi a casa que respondeu. */
    private fun refusedBody(
        body: String?,
        cause: Throwable = IOException(),
    ): HouseException {
        val parsed =
            runCatching { Json.decodeFromString(Error.serializer(), body.orEmpty()) }.getOrNull()
                ?: return HouseException.Offline(cause)
        return HouseException.Refused(parsed.error, parsed.retryAfterSeconds, cause)
    }
}
