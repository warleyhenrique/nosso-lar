package lar.app

import android.app.Application
import android.net.Uri
import android.os.SystemClock
import android.util.Log
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.DefaultLifecycleObserver
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.ProcessLifecycleOwner
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.catch
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonPrimitive
import lar.api.model.Device
import lar.app.agenda.AgendaFilter
import lar.app.agenda.Operation
import lar.app.agenda.perform
import lar.app.data.LarDatabase
import lar.app.data.ListMarkCount
import lar.app.data.Local
import lar.app.data.LocalFile
import lar.app.data.LocalMeta
import lar.app.data.MetaKeys
import lar.app.data.RoomSyncStore
import lar.app.data.reminderData
import lar.app.data.toLocal
import lar.app.documents.PickedFile
import lar.app.files.Attachments
import lar.app.files.DEFAULT_LIMIT
import lar.app.files.FileOps
import lar.app.files.PHOTO
import lar.app.files.Photos
import lar.app.files.sha256
import lar.app.flow.AppFlow
import lar.app.flow.Screen
import lar.app.health.rebuildEmergencyCopy
import lar.app.lists.PendingClear
import lar.app.lists.checked
import lar.app.lists.favoriteFields
import lar.app.lists.markFields
import lar.app.lists.shouldSuggestFavorite
import lar.app.lists.textKey
import lar.app.network.HouseException
import lar.app.network.HttpHouse
import lar.app.people.ids
import lar.app.push.PushKeys
import lar.app.push.PushSetup
import lar.app.push.pushHint
import lar.app.reminders.AlarmCenter
import lar.app.reminders.Firing
import lar.app.reminders.dismiss
import lar.app.reminders.markDone
import lar.app.security.KeystorePinHasher
import lar.app.security.LockTimer
import lar.app.settings.Appearance
import lar.app.settings.AppearanceStore
import lar.app.settings.publishedText
import lar.app.sync.DELETE
import lar.app.sync.DOCUMENT
import lar.app.sync.EMERGENCY_CARD
import lar.app.sync.KEEP_OFFLINE
import lar.app.sync.LIST_FAVORITE
import lar.app.sync.LIST_ITEM
import lar.app.sync.LocalRow
import lar.app.sync.PERSON
import lar.app.sync.SyncEngine
import lar.app.sync.SyncScheduler
import lar.app.sync.Syncer
import lar.app.sync.TASK
import lar.app.sync.TASK_COMPLETION
import lar.app.sync.appVersion
import lar.app.tasks.completionFields
import lar.app.tasks.doneFields
import lar.app.tasks.dueDate
import lar.app.tasks.recurrence
import lar.app.ui.AccessApi
import lar.app.update.newerRelease
import java.time.Instant
import java.time.ZoneId

/** Ao abrir o app, um pull se o último foi há mais disto. */
private const val STALE_AFTER = 30_000L

data class HomeState(
    val people: List<LocalRow>,
    val groups: List<LocalRow>,
    val users: List<LocalRow>,
    /** Nulo até o primeiro sync depois de instalar. */
    val role: String?,
    /** O usuário deste celular. Nulo até o primeiro sync. */
    val userId: String?,
    val pending: Int,
    val lastOk: Long?,
    val failed: Boolean,
    val notice: String?,
    val firstSync: Boolean,
    val pushHint: String?,
    val lists: List<LocalRow> = emptyList(),
    /** Os itens de todas as listas. */
    val items: List<LocalRow> = emptyList(),
    val lastList: String? = null,
    /** Os favoritos de todas as listas. */
    val favorites: List<LocalRow> = emptyList(),
    val tags: List<LocalRow> = emptyList(),
    val tasks: List<LocalRow> = emptyList(),
    val completions: List<LocalRow> = emptyList(),
    val events: List<LocalRow> = emptyList(),
    val exceptions: List<LocalRow> = emptyList(),
    /** O filtro da Agenda, guardado no celular. */
    val agendaFilter: AgendaFilter = AgendaFilter(),
    val reminders: List<LocalRow> = emptyList(),
    val acks: List<LocalRow> = emptyList(),
    /** O aviso de aniversário deste celular. */
    val birthdaysOn: Boolean = true,
    val documents: List<LocalRow> = emptyList(),
    val documentTypes: List<LocalRow> = emptyList(),
    val attachments: List<LocalRow> = emptyList(),
    /** As marcas de "manter offline" de quem usa este celular. */
    val keepOffline: List<LocalRow> = emptyList(),
    /** As fichas de emergência: a de todos, para qualquer adulto. */
    val emergencyCards: List<LocalRow> = emptyList(),
    /** Os perfis de saúde e os profissionais que este celular vê. */
    val healthProfiles: List<LocalRow> = emptyList(),
    val professionals: List<LocalRow> = emptyList(),
    /** As consultas e os exames das pessoas que este celular vê. */
    val appointments: List<LocalRow> = emptyList(),
    val vaccinations: List<LocalRow> = emptyList(),
    val medications: List<LocalRow> = emptyList(),
    val doses: List<LocalRow> = emptyList(),
    val exams: List<LocalRow> = emptyList(),
    /** Os arquivos que estão neste celular, pelo hash. */
    val localFiles: Map<String, LocalFile> = emptyMap(),
    val fileLimit: Long = DEFAULT_LIMIT,
    /** O filtro do Hoje, guardado no celular. */
    val todayOnlyMine: Boolean = false,
    /** Os avisos do servidor (só o admin tem), como `packAlerts` guarda. */
    val serverStatus: String? = null,
    val serverStatusAt: Long? = null,
    /** O último backup (só o admin tem), como `packBackup` guarda. */
    val serverBackup: String? = null,
    /** A versão publicada na casa, "nome (número)". */
    val published: String? = null,
    /** O nome da versão nova publicada na casa, se for mais nova que esta. */
    val update: String? = null,
    /** A casa não aceita mais esta versão. */
    val updateRequired: Boolean = false,
)

private class HomeFiles(
    val attachments: List<LocalRow>,
    val marks: List<LocalRow>,
    val local: Map<String, LocalFile>,
    val limit: Long,
)

private fun watchHome(database: LarDatabase): Flow<HomeState> {
    val dao = database.sync()
    val family =
        combine(
            dao.watchPeople(),
            dao.watchGroups(),
            dao.watchUsers(),
            dao.watchDeleting(),
        ) { people, groups, users, deleting ->
            // O que está para ser apagado já some das telas.
            Triple(
                people.map { it.toLocal() }.filterNot { it.id in deleting },
                groups.map { it.toLocal() }.filterNot { it.id in deleting },
                users.map { it.toLocal() },
            )
        }
    val shopping =
        combine(
            dao.watchLists(),
            dao.watchItems(),
            dao.watchFavorites(),
            dao.watchDeleting(),
        ) { lists, items, favorites, deleting ->
            val kept = lists.map { it.toLocal() }.filterNot { it.id in deleting }
            val ids = kept.map { it.id }.toSet()

            // O que é de uma lista que já saiu da tela vai junto.
            fun inLists(rows: List<LocalRow>) = rows.filter { it.id !in deleting && it.text("list_id") in ids }
            Triple(kept, inLists(items.map { it.toLocal() }), inLists(favorites.map { it.toLocal() }))
        }
    val chores =
        combine(
            dao.watchTags(),
            dao.watchTasks(),
            dao.watchCompletions(),
            dao.watchDeleting(),
        ) { tags, tasks, completions, deleting ->
            // Apagar a pessoa apaga as tarefas dela: já somem junto.
            val kept =
                tasks
                    .map { it.toLocal() }
                    .filterNot { it.id in deleting || it.text("assignee_person_id") in deleting }
            // A conclusão que está para ser apagada já não conta.
            val marked = completions.map { it.toLocal() }.filterNot { it.id in deleting }
            Triple(tags.map { it.toLocal() }.filterNot { it.id in deleting }, kept, marked)
        }
    val agenda =
        combine(
            dao.watchEvents(),
            dao.watchExceptions(),
            dao.watchDeleting(),
        ) { events, exceptions, deleting ->
            // O evento só de quem está sendo apagado some junto: sem ninguém, pareceria da família.
            val kept =
                events.map { it.toLocal() }.filterNot { row ->
                    val who = row.ids("participant_ids")
                    row.id in deleting || (who.isNotEmpty() && who.all { it in deleting })
                }
            kept to exceptions.map { it.toLocal() }.filterNot { it.id in deleting }
        }
    val home =
        combine(
            family,
            shopping,
            chores,
            dao.watchPendingCount(),
            dao.watchMeta(),
        ) { (people, groups, users), (lists, items, favorites), (tags, tasks, completions), pending, rows ->
            val meta = rows.associate { it.key to it.value }
            val failed = MetaKeys.FAILED in meta
            HomeState(
                people = people,
                groups = groups,
                users = users,
                role = meta[MetaKeys.ROLE],
                userId = meta[MetaKeys.USER_ID],
                pending = pending,
                lastOk = meta[MetaKeys.LAST_OK]?.toLong(),
                failed = failed,
                notice = meta[MetaKeys.NOTICE],
                firstSync = MetaKeys.LAST_OK !in meta && !failed,
                pushHint = pushHint(meta[PushKeys.PROBLEM]),
                lists = lists,
                items = items,
                lastList = meta[MetaKeys.LAST_LIST],
                favorites = favorites,
                tags = tags,
                tasks = tasks,
                completions = completions,
                agendaFilter = AgendaFilter(meta[MetaKeys.AGENDA_PERSON], meta[MetaKeys.AGENDA_TAG]),
                birthdaysOn = meta[MetaKeys.BIRTHDAYS] != "0",
                todayOnlyMine = meta[MetaKeys.TODAY_ONLY_ME] == "1",
                serverStatus = meta[MetaKeys.SERVER_STATUS],
                serverStatusAt = meta[MetaKeys.SERVER_STATUS_AT]?.toLongOrNull(),
                serverBackup = meta[MetaKeys.SERVER_BACKUP],
                published = publishedText(meta[MetaKeys.APP_RELEASE]),
                update = newerRelease(meta[MetaKeys.APP_RELEASE], BuildConfig.VERSION_CODE.toLong())?.versionName,
                // Depois de atualizar, o número guardado já não é o desta versão.
                updateRequired = meta[MetaKeys.UPDATE_REQUIRED] == BuildConfig.VERSION_CODE.toString(),
            )
        }
    val warnings =
        combine(dao.watchReminders(), dao.watchAcks(), dao.watchDeleting()) { reminders, acks, deleting ->
            reminders.map { it.toLocal() }.filterNot { it.id in deleting } to
                acks.map { it.toLocal() }.filterNot { it.id in deleting }
        }
    val papers =
        combine(
            dao.watchDocuments(),
            dao.watchDocumentTypes(),
            dao.watchDeleting(),
        ) { documents, types, deleting ->
            // Apagar a pessoa apaga os documentos só dela: já somem junto. O dividido fica com as outras.
            val kept =
                documents
                    .map { it.toLocal() }
                    .filterNot { document ->
                        val people = document.ids("person_ids")
                        document.id in deleting || (people.isNotEmpty() && deleting.containsAll(people))
                    }
            kept to types.map { it.toLocal() }.filterNot { it.id in deleting }
        }
    val files =
        combine(
            database.attachments().watchAttachments(),
            database.attachments().watchMarks(),
            database.attachments().watchLocalFiles(),
            dao.watchDeleting(),
            dao.watchMeta(),
        ) { attachments, marks, local, deleting, meta ->
            HomeFiles(
                attachments
                    .map { it.toLocal() }
                    .filterNot { it.id in deleting || it.text("owner_id") in deleting },
                marks.map { it.toLocal() }.filterNot { it.id in deleting },
                local.associateBy { it.sha256 },
                meta.find { it.key == MetaKeys.FILE_LIMIT }?.value?.toLongOrNull() ?: DEFAULT_LIMIT,
            )
        }
    val care =
        combine(
            database.health().watchCards(),
            database.health().watchProfiles(),
            database.health().watchProfessionals(),
            dao.watchDeleting(),
        ) { cards, profiles, professionals, deleting ->
            // Apagar a pessoa apaga a saúde dela: já some junto.
            fun gone(person: String?) = person in deleting
            Triple(
                cards.map { it.toLocal() }.filterNot { it.id in deleting || gone(it.text("person_id")) },
                profiles.map { it.toLocal() }.filterNot { it.id in deleting || gone(it.text("person_id")) },
                professionals.map { it.toLocal() }.filterNot { it.id in deleting },
            )
        }
    val visits =
        combine(
            database.health().watchAppointments(),
            database.health().watchExams(),
            dao.watchVaccinations(),
            dao.watchDeleting(),
        ) { appointments, exams, vaccinations, deleting ->
            fun alive(rows: List<LocalRow>) = rows.filterNot { it.id in deleting || it.text("person_id") in deleting }
            Triple(
                alive(appointments.map { it.toLocal() }),
                alive(exams.map { it.toLocal() }),
                alive(vaccinations.map { it.toLocal() }),
            )
        }
    val kept = combine(papers, care, visits) { a, b, c -> Triple(a, b, c) }
    val remedies =
        combine(
            database.health().watchMedications(),
            database.health().watchDoses(),
            dao.watchDeleting(),
        ) { medications, doses, deleting ->
            val kept =
                medications
                    .map { it.toLocal() }
                    .filterNot { it.id in deleting || it.text("person_id") in deleting }
            kept to doses.map { it.toLocal() }.filterNot { it.id in deleting || it.text("medication_id") in deleting }
        }
    val everything =
        combine(
            home,
            agenda,
            warnings,
            kept,
            files,
        ) { state, (events, exceptions), (reminders, acks), (sheets, health, visited), stored ->
            val (documents, types) = sheets
            state.copy(
                emergencyCards = health.first,
                healthProfiles = health.second,
                professionals = health.third,
                appointments = visited.first,
                exams = visited.second,
                vaccinations = visited.third,
                attachments = stored.attachments,
                keepOffline = stored.marks,
                localFiles = stored.local,
                fileLimit = stored.limit,
                events = events,
                exceptions = exceptions,
                reminders = reminders,
                acks = acks,
                documents = documents,
                documentTypes = types,
            )
        }
    return combine(everything, remedies) { state, (medications, doses) ->
        state.copy(medications = medications, doses = doses)
    }
}

class LarViewModel(
    application: Application,
) : AndroidViewModel(application),
    DefaultLifecycleObserver {
    private val store = Local.store(application)
    val flow = AppFlow(HttpHouse(appVersion), store, KeystorePinHasher())
    private val timer = LockTimer(SystemClock::elapsedRealtime)
    private val working = MutableStateFlow(false)
    val busy = working.asStateFlow()
    private val pulling = MutableStateFlow(false)
    val refreshing = pulling.asStateFlow()

    private val atHome = flow.screen.map { it is Screen.Home }.distinctUntilChanged()

    /** O banco já foi aberto em segundo plano com o app travado. */
    private val warmed = MutableStateFlow(false)

    // Travado com o banco pronto também lê: quando o PIN passa, o Home já está montado.
    // A tela só desenha o Home fora do travado; isto não expõe nada na interface.
    private val reading =
        combine(flow.screen, warmed) { screen, ready ->
            screen is Screen.Home || (screen is Screen.Locked && ready)
        }.distinctUntilChanged()

    @OptIn(ExperimentalCoroutinesApi::class)
    val home =
        reading
            .flatMapLatest { open ->
                val database = if (open) store.current() else null
                // O banco fecha quando o celular sai da casa.
                database?.let { watchHome(it).catch { } } ?: flowOf(null)
            }.stateIn(viewModelScope, SharingStarted.Eagerly, null)

    private val appearances = AppearanceStore(application)
    private val chosenAppearance = MutableStateFlow(appearances.read())
    val appearance = chosenAppearance.asStateFlow()

    fun chooseAppearance(choice: Appearance) {
        chosenAppearance.value = choice
        appearances.choose(choice)
    }

    private val house = HttpHouse(appVersion)

    /** Usuários e celulares: nada fica pendente, ou a casa responde na hora ou não acontece. */
    val access: AccessApi =
        object : AccessApi {
            override suspend fun create(
                personId: String,
                login: String,
                role: String,
            ): String = changing { host, token -> house.createUser(host, token, personId, login, role) }

            override suspend fun update(
                userId: String,
                role: String?,
                active: Boolean?,
            ) = changing { host, token -> house.updateUser(host, token, userId, role, active) }

            override suspend fun resetPassword(userId: String): String =
                online { host, token -> house.resetUserPassword(host, token, userId) }

            override suspend fun devices(userId: String): List<Device> =
                online { host, token -> house.devices(host, token) }.filter { it.userId.toString() == userId }

            override suspend fun disconnect(device: Device) {
                // Desconectar o próprio celular é sair dele.
                if (device.current) {
                    leave()
                } else {
                    online { host, token -> house.revoke(host, token, device.id.toString()) }
                }
            }
        }

    /** O endereço da casa, para Ajustes. */
    suspend fun host(): String? = withContext(Dispatchers.IO) { store.peek()?.host }

    private suspend fun <T> online(action: suspend (String, String) -> T): T {
        val vault =
            withContext(Dispatchers.IO) { store.peek() }
                ?: throw HouseException.Offline(IllegalStateException())
        return try {
            action(vault.host, vault.token)
        } catch (error: HouseException.Refused) {
            // Quem apaga o celular desconectado é o sync.
            if (error.code == "device_revoked") viewModelScope.launch { Syncer.sync(getApplication()) }
            throw error
        }
    }

    /** Depois de mudar algo na casa, traz a mudança sem fazer a tela esperar. */
    private suspend fun <T> changing(action: suspend (String, String) -> T): T {
        val result = online(action)
        viewModelScope.launch { Syncer.sync(getApplication()) }
        return result
    }

    private var lastSync = 0L

    /** "Limpar pegos" esperando o "Desfazer". Vive aqui para não se perder ao trocar de tela. */
    val clearing = PendingClear(viewModelScope, ::deleteItems)

    /** Só volta depois de a fila ter os apagamentos, para os itens não piscarem na tela. */
    private suspend fun deleteItems(ids: List<String>) {
        val database = store.current() ?: return
        onDatabase {
            val rows = RoomSyncStore(database)
            val engine = SyncEngine(rows)
            // Quem foi desmarcado por outro durante os 4 s fica.
            ids.filter { rows.row(LIST_ITEM, it)?.checked() == true }.forEach { engine.delete(LIST_ITEM, it) }
        }
        SyncScheduler.afterWrite(getApplication())
        viewModelScope.launch { Syncer.sync(getApplication()) }
    }

    private val toSuggest = MutableStateFlow<LocalRow?>(null)

    /** O item marcado pela terceira vez, esperando o sim ou o não para virar favorito. */
    val suggested = toSuggest.asStateFlow()

    /** Marca ou desmarca. Em lista de compras, conta as marcações deste celular. */
    fun mark(
        item: LocalRow,
        shopping: Boolean,
    ) {
        val database = store.current() ?: return
        val userId = home.value?.userId
        val checked = !item.checked()
        change { engine ->
            val rows = RoomSyncStore(database)
            rows.transaction {
                // Dois toques antes de a tela mudar contam uma vez só.
                val current = rows.row(LIST_ITEM, item.id)
                if (current == null || current.checked() == checked) return@transaction
                engine.write(item.id, markFields(checked, userId), LIST_ITEM)
                if (checked && shopping) countMark(database, current)
            }
        }
    }

    private fun countMark(
        database: LarDatabase,
        item: LocalRow,
    ) {
        val dao = database.sync()
        val listId = item.text("list_id") ?: return
        val text = item.text("text") ?: return
        val key = textKey(text)
        val count = (dao.markCount(listId, key) ?: 0) + 1
        dao.put(ListMarkCount(listId, key, count))
        val favorites = dao.favoritesOf(listId).map { it.toLocal() }
        if (shouldSuggestFavorite(count, favorites, text)) toSuggest.value = item
    }

    /** Marca ou desmarca a tarefa. A casa grava a hora e quem marcou do jeito dela. */
    fun markTask(
        task: LocalRow,
        done: Boolean,
    ) {
        // Com repetição, o que se marca é a ocorrência. Desmarcar é em `unmark`.
        if (task.recurrence() == null) {
            save(task.id, doneFields(done, home.value?.userId, Instant.now()), TASK)
        } else if (done) {
            complete(task, skipped = false)
        }
    }

    fun skipTask(task: LocalRow) = complete(task, skipped = true)

    fun unmark(completion: LocalRow) = delete(TASK_COMPLETION, completion.id)

    /** `task` vem com o prazo na ocorrência aberta. */
    private fun complete(
        task: LocalRow,
        skipped: Boolean,
    ) {
        val database = store.current() ?: return
        val date = task.dueDate() ?: return
        val userId = home.value?.userId
        change { engine ->
            val rows = RoomSyncStore(database)
            rows.transaction {
                // Dois toques antes de a tela mudar marcam uma vez só.
                val taken =
                    database.sync().completionsOf(task.id).any { mark ->
                        mark.occurrenceDate == date.toString() && rows.pendingFor(mark.id).none { it.op == DELETE }
                    }
                if (!taken) {
                    val fields = completionFields(task.id, date, skipped, userId, Instant.now())
                    engine.write(null, fields, TASK_COMPLETION)
                }
            }
        }
    }

    /** Grava as operações da agenda de uma vez. */
    fun saveEvents(operations: List<Operation>) {
        val database = store.current() ?: return
        change { engine -> perform(RoomSyncStore(database), engine, operations) }
    }

    /** "Desfazer" do Hoje. `task` é a linha como estava antes de marcar. */
    fun undoTask(task: LocalRow) {
        if (task.recurrence() == null) {
            markTask(task, false)
            return
        }
        val database = store.current() ?: return
        val date = task.dueDate()?.toString() ?: return
        // Lê o banco: a conclusão recém-gravada pode ainda não ter chegado à tela.
        change { engine ->
            val rows = RoomSyncStore(database)
            rows.transaction {
                database
                    .sync()
                    .completionsOf(task.id)
                    .filter { mark ->
                        mark.occurrenceDate == date && rows.pendingFor(mark.id).none { it.op == DELETE }
                    }.forEach { engine.delete(TASK_COMPLETION, it.id) }
            }
        }
    }

    fun todayOnlyMine(on: Boolean) {
        val database = store.current() ?: return
        viewModelScope.launch {
            onDatabase { database.sync().put(LocalMeta(MetaKeys.TODAY_ONLY_ME, if (on) "1" else "0")) }
        }
    }

    fun filterAgenda(filter: AgendaFilter) {
        val database = store.current() ?: return
        viewModelScope.launch {
            onDatabase {
                val dao = database.sync()
                mapOf(MetaKeys.AGENDA_PERSON to filter.personId, MetaKeys.AGENDA_TAG to filter.tagId)
                    .forEach { (key, value) -> if (value == null) dao.clear(key) else dao.put(LocalMeta(key, value)) }
            }
        }
    }

    private val askedReminders = MutableStateFlow(false)

    /** O toque numa notificação pede a tela de Lembretes. */
    val openReminders = askedReminders.asStateFlow()

    private val askedDocument = MutableStateFlow<String?>(null)

    /** O toque num aviso de validade pede o documento. */
    val openDocument = askedDocument.asStateFlow()

    fun askDocument(id: String) {
        askedDocument.value = id
    }

    fun documentOpened() {
        askedDocument.value = null
    }

    fun askReminders() {
        askedReminders.value = true
    }

    fun remindersOpened() {
        askedReminders.value = false
    }

    /** "Feito" pela tela: o mesmo da notificação. */
    fun reminderDone(firing: Firing) {
        val database = store.current() ?: return
        val userId = home.value?.userId ?: return
        change { engine ->
            val data = database.reminderData()
            markDone(engine, data, firing.reminderId, firing.key, userId, Instant.now(), ZoneId.systemDefault())
        }
    }

    fun reminderDismiss(firing: Firing) {
        val userId = home.value?.userId ?: return
        change { engine -> dismiss(engine, firing.reminderId, firing.key, userId, Instant.now()) }
    }

    fun birthdayWarnings(on: Boolean) {
        val database = store.current() ?: return
        viewModelScope.launch {
            onDatabase { database.sync().put(LocalMeta(MetaKeys.BIRTHDAYS, if (on) "1" else "0")) }
            refreshAlarms()
        }
    }

    fun refreshAlarms() = AlarmCenter.soon(getApplication())

    fun addFavorite(item: LocalRow) = save(null, favoriteFields(item), LIST_FAVORITE)

    fun dismissSuggestion() {
        toSuggest.value = null
    }

    fun openList(id: String) {
        val database = store.current() ?: return
        viewModelScope.launch { onDatabase { database.sync().put(LocalMeta(MetaKeys.LAST_LIST, id)) } }
    }

    init {
        // Uma cópia compartilhada antes de o app ser morto não fica para trás.
        FileOps.dropShared(application, everything = true)
        flow.start()
        // Abrir o banco cifrado é o que demorava na tela em branco depois do PIN.
        viewModelScope.launch {
            warmed.value = withContext(Dispatchers.IO) { runCatching { flow.warmUp() }.getOrDefault(false) }
        }
        ProcessLifecycleOwner.get().lifecycle.addObserver(this)
        viewModelScope.launch {
            atHome.collect { open ->
                if (open) {
                    SyncScheduler.periodic(getApplication())
                    PushSetup.ensure(getApplication())
                    syncIfStale()
                }
            }
        }
        viewModelScope.launch {
            Syncer.revoked.collect {
                toSuggest.value = null
                flow.start()
            }
        }
        viewModelScope.launch {
            flow.screen.collect {
                if (it is Screen.Disconnected) SyncScheduler.cancel(getApplication())
                // Chegar ao Home já passou por `enter()`, que abre o banco.
                if (it is Screen.Home) warmed.value = true
                if (it is Screen.Connect || it is Screen.Disconnected) warmed.value = false
            }
        }
    }

    override fun onStop(owner: LifecycleOwner) = timer.onStop()

    override fun onStart(owner: LifecycleOwner) {
        if (timer.onStart()) flow.lock()
        // Voltou sem travar: a casa pode ter desconectado o celular nesse meio-tempo.
        run { checkDevice() }
        if (flow.screen.value is Screen.Home) {
            // O ntfy pode ter sido instalado enquanto o app estava fora da frente.
            PushSetup.ensure(getApplication())
            syncIfStale()
        }
    }

    override fun onCleared() = ProcessLifecycleOwner.get().lifecycle.removeObserver(this)

    private fun syncIfStale() {
        val now = SystemClock.elapsedRealtime()
        if (lastSync != 0L && now - lastSync < STALE_AFTER) return
        lastSync = now
        viewModelScope.launch { Syncer.sync(getApplication()) }
    }

    /** Puxar a tela para baixo: sync completo, na hora. */
    fun refresh() {
        if (pulling.value) return
        pulling.value = true
        viewModelScope.launch {
            try {
                Syncer.sync(getApplication())
            } finally {
                pulling.value = false
            }
        }
    }

    /** Grava no celular e agenda o sync. Nada espera a rede. */
    fun save(
        id: String?,
        fields: Map<String, JsonElement>,
        entity: String = PERSON,
    ) = change { it.write(id, fields, entity) }

    fun delete(
        entity: String,
        id: String,
    ) = change { it.delete(entity, id) }

    /**
     * Grava a saúde no celular. A ficha refaz a cópia sem login na hora: ligar ou desligar a opção
     * vale antes do próximo sync (ADR 0044).
     */
    fun saveHealth(
        id: String?,
        fields: Map<String, JsonElement>,
        entity: String,
    ) {
        val database = store.current() ?: return
        change {
            it.write(id, fields, entity)
            if (entity == EMERGENCY_CARD) rebuildEmergencyCopy(getApplication(), database)
        }
    }

    /** A imagem vai para o disco antes da mudança entrar na fila. Nulo tira a foto. */
    fun setPhoto(
        personId: String,
        jpeg: ByteArray?,
    ) = change { engine ->
        val value =
            if (jpeg == null) {
                JsonNull
            } else {
                val hash = sha256(jpeg)
                Photos.store(getApplication()).write(hash, jpeg)
                JsonPrimitive(hash)
            }
        engine.write(personId, mapOf(PHOTO to value))
        Photos.changed()
    }

    /** Lê, reduz e cifra o que foi escolhido. Lança `FileProblem`. */
    suspend fun pickFile(
        uri: Uri,
        photo: Boolean,
    ): PickedFile = withContext(Dispatchers.IO) { FileOps.pick(getApplication(), uri, photo) }

    /** Numa gravação só: o anexo nunca entra na fila antes do documento dele. */
    fun createDocument(
        id: String,
        fields: Map<String, JsonElement>,
        files: List<PickedFile>,
    ) {
        val database = store.current() ?: return
        change {
            it.write(id, fields, DOCUMENT)
            FileOps.attach(getApplication(), database, it, id, files, RoomSyncStore(database)::notify)
        }
    }

    fun attachFiles(
        documentId: String,
        files: List<PickedFile>,
    ) {
        val database = store.current() ?: return
        change {
            FileOps.attach(getApplication(), database, it, documentId, files, RoomSyncStore(database)::notify)
        }
    }

    /** Arquivo de uma consulta ou de um exame: o dono vai no `owner_kind`. */
    fun attachFilesTo(
        ownerKind: String,
        ownerId: String,
        files: List<PickedFile>,
    ) {
        val database = store.current() ?: return
        change {
            FileOps.attach(getApplication(), database, it, ownerId, files, RoomSyncStore(database)::notify, ownerKind)
        }
    }

    fun replaceFile(
        attachmentId: String,
        file: PickedFile,
    ) {
        val database = store.current() ?: return
        change {
            FileOps.replace(getApplication(), database, it, attachmentId, file, RoomSyncStore(database)::notify)
        }
    }

    fun keepOffline(
        attachmentId: String,
        on: Boolean,
    ) {
        val database = store.current() ?: return
        change { engine ->
            val deleting = database.sync().deleting().toSet()
            val marks = database.attachments().marksOf(attachmentId).filterNot { it.id in deleting }
            if (!on) {
                marks.forEach { engine.delete(KEEP_OFFLINE, it.id) }
            } else if (marks.isEmpty()) {
                engine.write(null, mapOf("attachment_id" to JsonPrimitive(attachmentId)), KEEP_OFFLINE)
            }
        }
    }

    fun fileLimit(bytes: Long) {
        val database = store.current() ?: return
        viewModelScope.launch {
            onDatabase {
                database.sync().put(LocalMeta(MetaKeys.FILE_LIMIT, bytes.toString()))
                Attachments.tidy(getApplication(), database)
            }
        }
    }

    private fun change(write: (SyncEngine) -> Unit) {
        val database = store.current() ?: return
        viewModelScope.launch {
            onDatabase { write(SyncEngine(RoomSyncStore(database))) }
            SyncScheduler.afterWrite(getApplication())
            // Com o app aberto, tenta já: sem rede o WorkManager nem roda, e a faixa não apareceria.
            delay(2_000)
            Syncer.sync(getApplication())
        }
    }

    fun notify(message: String) {
        val database = store.current() ?: return
        viewModelScope.launch { onDatabase { RoomSyncStore(database).notify(message) } }
    }

    fun dismissNotice() {
        val database = store.current() ?: return
        viewModelScope.launch { onDatabase { database.sync().clear(MetaKeys.NOTICE) } }
    }

    /** O banco pode fechar no meio, se a casa desconectar o celular. */
    private suspend fun onDatabase(work: () -> Unit) {
        withContext(Dispatchers.IO) {
            runCatching(work).onFailure { Log.e("NossoLar", "gravação falhou: ${it.javaClass.name}") }
        }
    }

    /** Não espera o pedido em andamento: sair nunca é ignorado. */
    fun leave() {
        SyncScheduler.cancel(getApplication())
        lastSync = 0
        toSuggest.value = null
        viewModelScope.launch { flow.leave() }
    }

    /** Um pedido à casa por vez: dois toques não pareiam dois celulares. */
    fun run(action: suspend AppFlow.() -> Unit) {
        if (working.value) return
        working.value = true
        viewModelScope.launch {
            try {
                flow.action()
            } finally {
                working.value = false
            }
        }
    }
}
