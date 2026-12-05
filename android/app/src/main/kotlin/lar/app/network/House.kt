package lar.app.network

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.long
import lar.api.client.DevicesApi
import lar.api.client.HelloApi
import lar.api.client.SyncApi
import lar.api.client.UsersApi
import lar.api.infrastructure.ClientError
import lar.api.infrastructure.ClientException
import lar.api.infrastructure.ServerException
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
import lar.app.push.PushAddress
import lar.app.push.PushTransport
import lar.app.sync.Incoming
import lar.app.sync.Outcome
import lar.app.sync.Page
import lar.app.sync.PendingMutation
import lar.app.sync.SyncTransport
import okhttp3.OkHttpClient
import java.io.IOException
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

/** "https://Casa.Exemplo/" vira "casa.exemplo". */
fun normalizeHost(typed: String): String =
    typed
        .trim()
        .lowercase()
        .substringAfter("://")
        .substringBefore('/')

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
                val changes =
                    page.changes.map {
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

    private fun refused(error: ClientException): HouseException {
        val body = (error.response as? ClientError<*>)?.body as? String
        val parsed =
            runCatching { Json.decodeFromString(Error.serializer(), body.orEmpty()) }.getOrNull()
                ?: return HouseException.Offline(error)
        return HouseException.Refused(parsed.error, parsed.retryAfterSeconds, error)
    }
}
