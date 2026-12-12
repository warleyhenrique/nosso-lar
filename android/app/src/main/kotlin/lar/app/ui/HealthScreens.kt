package lar.app.ui

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.delay
import kotlinx.serialization.json.JsonElement
import lar.app.HomeState
import lar.app.LarViewModel
import lar.app.R
import lar.app.agenda.Operation
import lar.app.files.FileOps
import lar.app.files.PHOTO
import lar.app.health.HealthLock
import lar.app.health.RESULT_OFFLINE
import lar.app.health.VaccineStatus
import lar.app.health.bloodText
import lar.app.health.doseChips
import lar.app.health.emergencyEntryOf
import lar.app.health.hasNoOneInCharge
import lar.app.health.isOver
import lar.app.health.professionalLine
import lar.app.health.professionalsOf
import lar.app.health.profileFields
import lar.app.health.profileId
import lar.app.health.seesHealth
import lar.app.health.today
import lar.app.lists.isChild
import lar.app.people.shownName
import lar.app.security.PinPolicy
import lar.app.sync.HEALTH_PROFILE
import lar.app.sync.LocalRow
import lar.app.ui.kit.EmptyState
import lar.app.ui.kit.LarButton
import lar.app.ui.kit.LarButtonVariant
import lar.app.ui.kit.LarCard
import lar.app.ui.kit.LarDialog
import lar.app.ui.kit.LarIconButton
import lar.app.ui.kit.LarTextField
import lar.app.ui.kit.ListRow
import lar.app.ui.kit.Notice
import lar.app.ui.kit.NoticeTone
import lar.app.ui.kit.heading
import lar.app.ui.kit.rememberDiscard
import lar.app.ui.theme.LarIcon
import lar.app.ui.theme.LarTheme
import java.time.LocalDate

// Saúde, F2.1 (docs/modulos/saude.md). Sem tela no Stitch: derivada das de Documentos e do kit.

/** Quem pede a digital para abrir a saúde. Nulo: o celular não tem, ou a pessoa não a usa. */
class HealthBiometric(
    val ask: (onSuccess: () -> Unit) -> Unit,
)

val LocalHealthBiometric = staticCompositionLocalOf<HealthBiometric?> { null }

/** O que as telas de saúde pedem para fora; sem o modelo, dá para desenhá-las num teste. */
internal class HealthActions(
    val refresh: () -> Unit = {},
    val dismissNotice: () -> Unit = {},
    val save: (String?, Map<String, JsonElement>, String) -> Unit = { _, _, _ -> },
    val delete: (String, String) -> Unit = { _, _ -> },
    /** Várias gravações numa transação só: a dose e a marca, o remédio e o lembrete. */
    val saveAll: (List<Operation>) -> Unit = {},
    /** O PIN pedido de novo: devolve o que dizer, ou nulo se estava certo. */
    val confirmPin: (String) -> String? = { null },
    val useBiometric: Boolean = false,
    val confirmBiometric: () -> Unit = {},
    /** Os arquivos de consulta e exame: os mesmos de Documentos (abrir, anexar, tirar). */
    val files: DocumentActions = DocumentActions(),
)

@Composable
internal fun HealthScreen(
    state: HomeState,
    refreshing: Boolean,
    model: LarViewModel,
    /** "pessoa:tipo:id" pedido pela Agenda (consulta ou exame); `jumped` avisa que já foi aberto. */
    jumpTo: String? = null,
    jumped: () -> Unit = {},
) {
    val biometric = LocalHealthBiometric.current
    val context = LocalContext.current
    val actions =
        remember(model, biometric, context) {
            val app = context.applicationContext
            HealthActions(
                refresh = model::refresh,
                dismissNotice = model::dismissNotice,
                save = model::saveHealth,
                delete = model::delete,
                saveAll = model::saveEvents,
                confirmPin = model.flow::confirmHealth,
                useBiometric = biometric != null && model.flow.biometricEnabled(),
                confirmBiometric = model.flow::confirmHealthByBiometric,
                files =
                    DocumentActions(
                        save = model::save,
                        delete = model::delete,
                        pick = model::pickFile,
                        attachOwned = model::attachFilesTo,
                        replace = model::replaceFile,
                        keepOffline = model::keepOffline,
                        thumb = { row, previous -> FileOps.thumb(app, row, previous)?.asImageBitmap() },
                        load = { row, previous, log -> FileOps.load(app, row, previous, log) },
                        share = { FileOps.share(context, it) },
                        closeFile = { FileOps.dropShared(app, everything = true) },
                    ),
            )
        }
    HealthContent(
        state,
        refreshing,
        today(),
        model.flow.healthLock,
        actions,
        biometric,
        jumpTo = jumpTo,
        jumped = jumped,
    )
}

@Composable
internal fun HealthContent(
    state: HomeState,
    refreshing: Boolean,
    today: LocalDate,
    lock: HealthLock,
    actions: HealthActions,
    biometric: HealthBiometric? = null,
    /** Os testes de imagem desligam o relógio que confere a trava a cada 5 s. */
    watch: Boolean = true,
    jumpTo: String? = null,
    jumped: () -> Unit = {},
) {
    // A criança não vê saúde (a dela vem na F4, só com os lembretes).
    if (isChild(state.role)) {
        EmptyState(R.drawable.ms_lock, "A saúde é só dos adultos.", "")
        return
    }
    HealthGate(lock, actions, biometric, watch) {
        // Onde a pessoa está: vazio é a lista; o resto é "tela:pessoa" ou "tela:pessoa:profissional".
        var page by rememberSaveable { mutableStateOf("") }
        val parts = page.split(':')
        val person = state.people.find { it.id == parts.getOrNull(1) }
        if (parts[0].isNotEmpty() && person == null) {
            LaunchedEffect(page) { page = "" }
            return@HealthGate
        }
        // Do perfil volta à lista; de qualquer tela de dentro, ao perfil (a ficha de quem não se vê, à lista).
        val sees = person != null && seesHealth(state.role, state.userId, state.users, person)
        BackHandler(enabled = page.isNotEmpty()) {
            page =
                when {
                    parts[0] == "profile" || !sees -> ""
                    parts[0] == "appt" -> "visits:${person?.id}:appointments"
                    parts[0] == "exam" -> "visits:${person?.id}:exams"
                    parts[0] == "dose" -> "vaccines:${person?.id}"
                    parts[0] == "med" -> "meds:${person?.id}"
                    parts[0] == "medform" ->
                        parts.getOrNull(2)?.takeIf { it.isNotEmpty() }?.let { "med:${person?.id}:$it" }
                            ?: "meds:${person?.id}"
                    parts[0] == "file" -> "${parts.getOrNull(3)}:${person?.id}:${parts.getOrNull(4)}"
                    else -> "profile:${person?.id}"
                }
        }
        // Perdeu o direito de ver o perfil com ele aberto: fica só a ficha de emergência.
        if (parts[0].isNotEmpty() && !sees && parts[0] != "ficha") {
            LaunchedEffect(page) { page = "ficha:${person?.id}" }
            return@HealthGate
        }
        val go: (String) -> Unit = { page = it }
        // Um pedido da Agenda só abre aqui dentro: com a trava de 15 minutos vencida, o PIN vem antes.
        LaunchedEffect(jumpTo) {
            val asked = jumpTo?.split(':')
            if (asked != null && asked.size == 3) {
                // A vacina abre a carteira, não o registro: um "Salvar" ali marcaria a dose como aplicada hoje.
                if (asked[1] == "vaccination") {
                    page = "vaccines:${asked[0]}"
                    jumped()
                    return@LaunchedEffect
                }
                if (asked[1] == "medication") {
                    val found = state.medications.any { it.id == asked[2] }
                    page = if (found) "med:${asked[0]}:${asked[2]}" else "meds:${asked[0]}"
                    jumped()
                    return@LaunchedEffect
                }
                val exam = asked[1] == "exam"
                // O registro ainda não chegou do sync: abre a lista, não um formulário novo.
                val known = (if (exam) state.exams else state.appointments).any { it.id == asked[2] }
                page =
                    if (known) {
                        "${if (exam) "exam" else "appt"}:${asked[0]}:${asked[2]}"
                    } else {
                        "visits:${asked[0]}:${if (exam) "exams" else "appointments"}"
                    }
                jumped()
            }
        }
        val professional = state.professionals.find { it.id == parts.getOrNull(2) }
        when {
            person == null -> HealthList(state, refreshing, actions, go)
            parts[0] == "ficha" -> FichaPage(state, person, today, go)
            parts[0] == "form" -> key(person.id) { CardForm(state, person, today, actions, go) }
            parts[0] == "pro" ->
                key(person.id, professional?.id) { ProfessionalForm(state, person, professional, actions, go) }
            parts[0] == "visits" -> VisitsPage(state, person, today, parts.getOrNull(2).orEmpty(), actions, go)
            parts[0] == "appt" ->
                key(person.id, parts.getOrNull(2)) {
                    AppointmentPage(
                        state,
                        person,
                        state.appointments.find { it.id == parts.getOrNull(2) },
                        today,
                        actions,
                        go,
                    )
                }
            parts[0] == "exam" ->
                key(person.id, parts.getOrNull(2)) {
                    ExamPage(state, person, state.exams.find { it.id == parts.getOrNull(2) }, today, actions, go)
                }
            parts[0] == "vaccines" -> VaccinesPage(state, person, today, actions, go)
            parts[0] == "dose" ->
                key(person.id, parts.getOrNull(2)) {
                    val asked = parts.getOrNull(2).orEmpty()
                    val dose = state.vaccinations.find { it.id == asked }
                    // A dose que sumiu pelo sync não pode virar o formulário de uma vacina nova.
                    if (asked.isNotEmpty() && dose == null) {
                        LaunchedEffect(page) { page = "vaccines:${person.id}" }
                    } else {
                        DosePage(state, person, dose, today, actions, go)
                    }
                }
            parts[0] == "meds" -> MedicationsPage(state, person, actions, go)
            parts[0] == "med" -> {
                val medication = state.medications.find { it.id == parts.getOrNull(2) }
                if (medication == null) {
                    LaunchedEffect(page) { page = "meds:${person.id}" }
                } else {
                    key(medication.id) { MedicationPage(state, person, medication, actions, go) }
                }
            }
            parts[0] == "medform" ->
                key(person.id, parts.getOrNull(2)) {
                    val asked = parts.getOrNull(2).orEmpty()
                    val medication = state.medications.find { it.id == asked }
                    // Apagado por outro aparelho: não vira o formulário de um remédio novo.
                    if (asked.isNotEmpty() && medication == null) {
                        LaunchedEffect(page) { page = "meds:${person.id}" }
                    } else {
                        MedicationFormPage(state, person, medication, today, actions, go)
                    }
                }
            parts[0] == "file" -> OpenedFile(state, parts, actions, go)
            else -> ProfilePage(state, person, today, actions, go)
        }
    }
}

/** Pede o PIN ou a digital de novo depois de 15 minutos sem mexer na saúde, e renova a cada toque. */
@Composable
internal fun HealthGate(
    lock: HealthLock,
    actions: HealthActions,
    biometric: HealthBiometric?,
    watch: Boolean,
    content: @Composable () -> Unit,
) {
    // Sem captura de tela nem prévia nos apps recentes enquanto a saúde está à vista.
    GuardScreen()
    var locked by remember { mutableStateOf(lock.isLocked()) }
    if (watch) {
        LaunchedEffect(lock) {
            while (true) {
                delay(WATCH_EVERY)
                if (lock.isLocked()) locked = true
            }
        }
    }
    if (locked) {
        HealthLocked(actions, biometric) { locked = lock.isLocked() }
        return
    }
    Box(
        Modifier.pointerInput(lock) {
            // Qualquer toque, mesmo o que outro componente consome, conta como mexer na saúde.
            awaitEachGesture {
                awaitFirstDown(requireUnconsumed = false, pass = PointerEventPass.Initial)
                lock.touch()
            }
        },
    ) { content() }
}

private const val WATCH_EVERY = 1_000L

@Composable
private fun HealthLocked(
    actions: HealthActions,
    biometric: HealthBiometric?,
    opened: () -> Unit,
) {
    // O PIN não vai para o estado salvo do Android.
    var pin by remember { mutableStateOf("") }
    var error by remember { mutableStateOf("") }
    Column(
        Modifier
            .safeDrawingPadding()
            .imePadding()
            .fillMaxSize()
            .padding(LarTheme.spacing.md),
        verticalArrangement = Arrangement.spacedBy(LarTheme.spacing.md, Alignment.CenterVertically),
    ) {
        EmptyState(R.drawable.ms_lock, "Confirme para abrir a saúde.", "Digite o PIN ou use a digital.")
        LarTextField(
            value = pin,
            onValueChange = { typed ->
                val digits = typed.filter { it in '0'..'9' }.take(PinPolicy.LENGTH)
                if (digits.length == PinPolicy.LENGTH) {
                    pin = ""
                    error = actions.confirmPin(digits).orEmpty()
                    if (error.isEmpty()) opened()
                } else {
                    pin = digits
                }
            },
            label = "PIN",
            modifier = Modifier.fillMaxWidth(),
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.NumberPassword, autoCorrectEnabled = false),
            secret = true,
            leadingIcon = R.drawable.ms_lock,
            isError = error.isNotEmpty(),
        )
        if (error.isNotEmpty()) Notice(error, tone = NoticeTone.Error)
        if (actions.useBiometric && biometric != null) {
            LarButton(
                "Usar a digital",
                {
                    biometric.ask {
                        actions.confirmBiometric()
                        opened()
                    }
                },
                Modifier.fillMaxWidth(),
                LarButtonVariant.Secondary,
            )
        }
    }
}

/** Uma tela por cima da lista: o perfil, a ficha e os formulários. */
@Composable
internal fun HealthColumn(content: @Composable () -> Unit) {
    Column(
        Modifier
            .safeDrawingPadding()
            .imePadding()
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(LarTheme.spacing.md),
        verticalArrangement = Arrangement.spacedBy(LarTheme.spacing.md),
    ) { content() }
}

@Composable
private fun HealthList(
    state: HomeState,
    refreshing: Boolean,
    actions: HealthActions,
    go: (String) -> Unit,
) {
    Refreshable(refreshing, actions.refresh) {
        Column(
            Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(LarTheme.spacing.md),
            verticalArrangement = Arrangement.spacedBy(LarTheme.spacing.md),
        ) {
            Text("Saúde", Modifier.heading(), style = MaterialTheme.typography.headlineLarge)
            Banners(state, actions.dismissNotice)
            if (state.people.isEmpty()) {
                EmptyState(R.drawable.ms_favorite, "Ninguém cadastrado ainda.", "Cadastre as pessoas em Família.")
            } else {
                LarCard {
                    state.people.sortedBy { shownName(it).lowercase() }.forEachIndexed { index, person ->
                        if (index > 0) HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                        val sees = seesHealth(state.role, state.userId, state.users, person)
                        val name = shownName(person)
                        ListRow(
                            name,
                            Modifier.clickable(onClickLabel = "Abrir", role = Role.Button) {
                                go(if (sees) "profile:${person.id}" else "ficha:${person.id}")
                            },
                            support = if (sees) null else "Ficha de emergência",
                            leading = {
                                Avatar(
                                    person.text("color"),
                                    name.take(1).uppercase(),
                                    person.text(PHOTO),
                                    40.dp,
                                )
                            },
                            trailing = {
                                LarIcon(
                                    R.drawable.ms_chevron_right,
                                    null,
                                    Modifier.size(24.dp),
                                    MaterialTheme.colorScheme.onSurfaceVariant,
                                )
                            },
                        )
                    }
                }
            }
        }
    }
}

/** A ficha de uma pessoa, aberta de dentro do app (adulto logado e com PIN). */
@Composable
private fun FichaPage(
    state: HomeState,
    person: LocalRow,
    today: LocalDate,
    go: (String) -> Unit,
) {
    val card = state.emergencyCards.find { it.text("person_id") == person.id }
    val entry = emergencyEntryOf(person, card, state.people, state.documents, null)
    val sees = seesHealth(state.role, state.userId, state.users, person)
    HealthColumn {
        LarIconButton(R.drawable.ms_arrow_back, "Voltar", { go(if (sees) "profile:${person.id}" else "") })
        if (!sees && hasNoOneInCharge(person, state.people, state.users)) {
            Notice("Ninguém responde pela saúde de ${shownName(person)}. Peça a um admin para definir em Família.")
        }
        EmergencyCardView(entry, photoImage(person.text(PHOTO)), person.text("color"), today, NO_PLAN_IN_APP)
    }
}

@Composable
private fun ProfilePage(
    state: HomeState,
    person: LocalRow,
    today: LocalDate,
    actions: HealthActions,
    go: (String) -> Unit,
) {
    val name = shownName(person)
    val card = state.emergencyCards.find { it.text("person_id") == person.id }
    val profile = state.healthProfiles.find { it.text("person_id") == person.id }
    val professionals = professionalsOf(person.id, state.professionals)
    val diet = profile?.text("diet_restrictions")
    val hasAnything = card != null || diet != null || professionals.isNotEmpty()
    var editingDiet by rememberSaveable { mutableStateOf(false) }
    HealthColumn {
        LarIconButton(R.drawable.ms_arrow_back, "Voltar", { go("") })
        Row(
            horizontalArrangement = Arrangement.spacedBy(LarTheme.spacing.md),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Avatar(person.text("color"), name.take(1).uppercase(), person.text(PHOTO), 48.dp)
            Text(name, Modifier.heading(), style = MaterialTheme.typography.headlineLarge)
        }
        Banners(state, actions.dismissNotice)
        if (!hasAnything) Notice("Nada guardado da saúde de $name ainda. Comece pelas alergias e pelo plano.")
        Text("Ficha de emergência", style = MaterialTheme.typography.titleMedium)
        LarCard {
            ListRow(card?.text("blood_type")?.let(::bloodText) ?: "Não informado", support = "Tipo sanguíneo")
            HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
            ListRow(card?.text("allergies") ?: NO_ALLERGY, support = "Alergias")
            card?.rejection?.let { Box(Modifier.padding(LarTheme.spacing.md)) { Rejection(it) } }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(LarTheme.spacing.sm)) {
            LarButton("Ver ficha", { go("ficha:${person.id}") }, variant = LarButtonVariant.Secondary)
            LarButton("Editar ficha", { go("form:${person.id}") }, icon = R.drawable.ms_edit)
        }
        Text("Profissionais", style = MaterialTheme.typography.titleMedium)
        if (professionals.isEmpty()) {
            Muted("Nenhum profissional ligado a $name.")
        } else {
            LarCard {
                professionals.forEachIndexed { index, professional ->
                    if (index > 0) HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                    ListRow(
                        professional.text("name").orEmpty(),
                        Modifier.clickable(
                            onClickLabel = "Abrir",
                            role = Role.Button,
                        ) { go("pro:${person.id}:${professional.id}") },
                        support = professionalLine(professional).ifEmpty { null },
                        extra = { professional.rejection?.let { Rejection(it) } },
                    )
                }
            }
        }
        LarButton("Adicionar profissional", {
            go("pro:${person.id}:")
        }, variant = LarButtonVariant.Secondary, icon = R.drawable.ms_add)
        Text("Consultas e exames", style = MaterialTheme.typography.titleMedium)
        LarCard {
            ListRow(
                "Consultas e exames de $name",
                Modifier.clickable(
                    onClickLabel = "Abrir",
                    role = Role.Button,
                ) { go("visits:${person.id}:appointments") },
                support = visitsLine(state, person.id),
                trailing = {
                    LarIcon(
                        R.drawable.ms_chevron_right,
                        null,
                        Modifier.size(24.dp),
                        MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                },
            )
        }
        Text("Vacinas", style = MaterialTheme.typography.titleMedium)
        LarCard {
            ListRow(
                "Carteira de vacinação de $name",
                Modifier.clickable(
                    onClickLabel = "Abrir",
                    role = Role.Button,
                ) { go("vaccines:${person.id}") },
                support = vaccinesLine(state, person.id, today),
                trailing = {
                    LarIcon(
                        R.drawable.ms_chevron_right,
                        null,
                        Modifier.size(24.dp),
                        MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                },
            )
        }
        Text("Remédios", style = MaterialTheme.typography.titleMedium)
        LarCard {
            ListRow(
                "Remédios de $name",
                Modifier.clickable(
                    onClickLabel = "Abrir",
                    role = Role.Button,
                ) { go("meds:${person.id}") },
                support = medicationsLine(state, person.id, today),
                trailing = {
                    LarIcon(
                        R.drawable.ms_chevron_right,
                        null,
                        Modifier.size(24.dp),
                        MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                },
            )
        }
        Text("Restrições alimentares", style = MaterialTheme.typography.titleMedium)
        LarCard {
            ListRow(
                diet ?: "Nada registrado.",
                support = "Não aparece na ficha",
                trailing = {
                    LarIconButton(
                        R.drawable.ms_edit,
                        "Editar restrições alimentares",
                        { editingDiet = true },
                    )
                },
            )
        }
    }
    if (editingDiet) DietDialog(person, profile, actions) { editingDiet = false }
}

private fun visitsLine(
    state: HomeState,
    personId: String,
): String {
    val appointments = state.appointments.count { it.text("person_id") == personId }
    val exams = state.exams.count { it.text("person_id") == personId }
    val consultas = if (appointments == 1) "consulta" else "consultas"
    val exames = if (exams == 1) "exame" else "exames"
    return "$appointments $consultas · $exams $exames"
}

private fun medicationsLine(
    state: HomeState,
    personId: String,
    today: LocalDate,
): String {
    val count = state.medications.count { it.text("person_id") == personId && !isOver(it, today) }
    return "$count em uso"
}

private fun vaccinesLine(
    state: HomeState,
    personId: String,
    today: LocalDate,
): String {
    val mine = state.vaccinations.filter { it.text("person_id") == personId }
    val chips = mine.flatMap { doseChips(it, mine, today) }
    val late = chips.count { it.status == VaccineStatus.Late }
    val applied = chips.count { it.status == VaccineStatus.Applied }
    val atrasadas = if (late == 1) "atrasada" else "atrasadas"
    val aplicadas = if (applied == 1) "aplicada" else "aplicadas"
    return "$late $atrasadas · $applied $aplicadas"
}

/** Um arquivo de consulta, exame ou vacina aberto. Voltar leva à consulta ou ao exame de onde veio. */
@Composable
private fun OpenedFile(
    state: HomeState,
    parts: List<String>,
    actions: HealthActions,
    go: (String) -> Unit,
) {
    var logged by rememberSaveable { mutableStateOf(false) }
    val file = state.attachments.find { it.id == parts.getOrNull(2) }
    val back = "${parts.getOrNull(3)}:${parts.getOrNull(1)}:${parts.getOrNull(4)}"
    if (file == null) {
        // Tirado por outro aparelho enquanto era visto.
        LaunchedEffect(parts) { go(back) }
        return
    }
    FileViewer(
        file,
        parts.getOrNull(5) == "true",
        actions.files,
        !logged,
        { logged = true },
        if (parts.getOrNull(3) == "exam") RESULT_OFFLINE else OFFLINE_FILE,
    ) { go(back) }
}

@Composable
private fun DietDialog(
    person: LocalRow,
    profile: LocalRow?,
    actions: HealthActions,
    close: () -> Unit,
) {
    // Como estava ao abrir: o que chegar pelo sync não é desfeito por quem não mexeu.
    val before = rememberSaveable(person.id) { profile?.text("diet_restrictions").orEmpty() }
    var diet by rememberSaveable { mutableStateOf(before) }
    val discard = rememberDiscard(listOf(diet), close = close)
    if (discard.asking) return
    LarDialog(
        title = "Restrições alimentares",
        onDismiss = discard.leave,
        confirm = {
            LarButton("Salvar", {
                val fields = profileFields(person.id, before, diet)
                if (fields.isNotEmpty()) actions.save(profileId(person.id), fields, HEALTH_PROFILE)
                close()
            })
        },
        dismiss = { LarButton("Cancelar", discard.leave, variant = LarButtonVariant.Ghost) },
    ) {
        LarTextField(
            value = diet,
            onValueChange = { diet = it.take(2000) },
            label = "Restrições alimentares",
            modifier = Modifier.fillMaxWidth(),
            singleLine = false,
            minLines = 3,
        )
    }
}
