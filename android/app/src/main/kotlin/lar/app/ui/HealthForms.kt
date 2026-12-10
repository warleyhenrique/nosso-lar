package lar.app.ui

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import lar.app.HomeState
import lar.app.R
import lar.app.documents.documentName
import lar.app.documents.shortNumber
import lar.app.documents.typeName
import lar.app.health.BLOOD_TYPES
import lar.app.health.CARD_TYPE_NAME
import lar.app.health.CardDraft
import lar.app.health.Contact
import lar.app.health.MAX_CONTACTS
import lar.app.health.ProfessionalDraft
import lar.app.health.bloodText
import lar.app.health.cardDraftOf
import lar.app.health.cardFields
import lar.app.health.cardId
import lar.app.health.cardProblem
import lar.app.health.contactsFromJson
import lar.app.health.contactsJson
import lar.app.health.inUseText
import lar.app.health.professionalDraftOf
import lar.app.health.professionalFields
import lar.app.health.professionalLine
import lar.app.health.professionalProblem
import lar.app.health.professionalsToLink
import lar.app.health.seesHealth
import lar.app.health.visitsUsing
import lar.app.health.withoutLoginAllowed
import lar.app.people.idList
import lar.app.people.ids
import lar.app.people.shownName
import lar.app.sync.EMERGENCY_CARD
import lar.app.sync.HEALTH_PROFESSIONAL
import lar.app.sync.LocalRow
import lar.app.sync.uuidV7
import lar.app.ui.kit.ConfirmDialog
import lar.app.ui.kit.LarButton
import lar.app.ui.kit.LarButtonVariant
import lar.app.ui.kit.LarCard
import lar.app.ui.kit.LarCheckbox
import lar.app.ui.kit.LarDialog
import lar.app.ui.kit.LarFilterChip
import lar.app.ui.kit.LarIconButton
import lar.app.ui.kit.LarTextField
import lar.app.ui.kit.ListRow
import lar.app.ui.kit.Notice
import lar.app.ui.kit.heading
import lar.app.ui.theme.LarTheme
import java.time.LocalDate

/** "Editar ficha": os campos da ficha de emergência de uma pessoa. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun CardForm(
    state: HomeState,
    person: LocalRow,
    today: LocalDate,
    actions: HealthActions,
    go: (String) -> Unit,
) {
    val card = state.emergencyCards.find { it.text("person_id") == person.id }
    // Como estava ao abrir: salvar não desfaz o que outro mudou e ninguém aqui tocou.
    val before = remember(person.id) { cardDraftOf(card) }
    var blood by rememberSaveable { mutableStateOf(before.bloodType) }
    var allergies by rememberSaveable { mutableStateOf(before.allergies) }
    var conditions by rememberSaveable { mutableStateOf(before.conditions) }
    var plan by rememberSaveable { mutableStateOf(before.insuranceDocumentId) }
    var contactsText by rememberSaveable { mutableStateOf(contactsJson(before.contacts).toString()) }
    var withoutLogin by rememberSaveable { mutableStateOf(before.withoutLogin) }
    var newName by rememberSaveable { mutableStateOf("") }
    var newPhone by rememberSaveable { mutableStateOf("") }
    var tried by rememberSaveable { mutableStateOf(false) }
    val contacts = contactsFromJson(contactsText)
    val draft = CardDraft(blood, allergies, conditions, plan, contacts, withoutLogin)
    val problem = cardProblem(draft)
    val name = shownName(person)
    val back = { go("profile:${person.id}") }

    HealthColumn {
        LarIconButton(R.drawable.ms_arrow_back, "Voltar", back)
        Text("Ficha de $name", Modifier.heading(), style = MaterialTheme.typography.headlineLarge)
        Text("Tipo sanguíneo", style = MaterialTheme.typography.labelLarge)
        FlowRow(horizontalArrangement = Arrangement.spacedBy(LarTheme.spacing.sm)) {
            BLOOD_TYPES.forEach { type ->
                // Tocar no que está marcado desmarca.
                LarFilterChip(bloodText(type), blood == type, { blood = if (blood == type) null else type })
            }
        }
        LarTextField(
            value = allergies,
            onValueChange = { allergies = it.take(2000) },
            label = "Alergias",
            modifier = Modifier.fillMaxWidth(),
            singleLine = false,
            minLines = 2,
            keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
        )
        LarTextField(
            value = conditions,
            onValueChange = { conditions = it.take(2000) },
            label = "Condições",
            modifier = Modifier.fillMaxWidth(),
            singleLine = false,
            minLines = 2,
            keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
        )
        Text("Plano de saúde", style = MaterialTheme.typography.labelLarge)
        val plans =
            state.documents.filter {
                typeName(it, state.documentTypes) == CARD_TYPE_NAME &&
                    (person.id in it.ids("person_ids") || it.id == plan)
            }
        if (plans.isEmpty()) {
            Muted(NO_PLAN_IN_APP)
        } else {
            FlowRow(horizontalArrangement = Arrangement.spacedBy(LarTheme.spacing.sm)) {
                plans.forEach { document ->
                    val label =
                        listOfNotNull(
                            documentName(document, state.documentTypes),
                            document.text("number")?.let(::shortNumber),
                        )
                    LarFilterChip(label.joinToString(" · "), plan == document.id, {
                        plan =
                            if (plan == document.id) null else document.id
                    })
                }
            }
        }
        Text("Contatos de emergência", style = MaterialTheme.typography.labelLarge)
        if (contacts.isEmpty()) Muted("Nenhum contato ainda. Até $MAX_CONTACTS.")
        if (contacts.isNotEmpty()) {
            LarCard {
                contacts.forEachIndexed { index, contact ->
                    val member = (contact as? Contact.Member)?.let { m -> state.people.find { it.id == m.personId } }
                    ListRow(
                        when (contact) {
                            is Contact.Member -> member?.text("name").orEmpty()
                            is Contact.Typed -> contact.name
                        },
                        support = if (contact is Contact.Typed) contact.phone else member?.text("phone"),
                        trailing = {
                            LarButton(
                                "Tirar",
                                { contactsText = contactsJson(contacts - contact).toString() },
                                variant = LarButtonVariant.Ghost,
                            )
                        },
                    )
                }
            }
        }
        if (contacts.size < MAX_CONTACTS) {
            Muted("Da família:")
            FlowRow(horizontalArrangement = Arrangement.spacedBy(LarTheme.spacing.sm)) {
                state.people.filter { it.id != person.id && Contact.Member(it.id) !in contacts }.forEach {
                    LarFilterChip(shownName(it), false, {
                        contactsText =
                            contactsJson(contacts + Contact.Member(it.id)).toString()
                    })
                }
            }
            LarTextField(
                value = newName,
                onValueChange = { newName = it.take(120) },
                label = "Nome do contato",
                modifier = Modifier.fillMaxWidth(),
                keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Words),
            )
            LarTextField(
                value = newPhone,
                onValueChange = { newPhone = it.take(40) },
                label = "Telefone do contato",
                modifier = Modifier.fillMaxWidth(),
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone),
            )
            LarButton(
                "Adicionar contato",
                {
                    contactsText = contactsJson(contacts + Contact.Typed(newName.trim(), newPhone.trim())).toString()
                    newName = ""
                    newPhone = ""
                },
                variant = LarButtonVariant.Secondary,
                enabled = newName.isNotBlank() && newPhone.isNotBlank(),
                icon = R.drawable.ms_add,
            )
        }
        // O interruptor só existe para criança (docs/02-permissoes.md).
        if (withoutLoginAllowed(person, state.users, today)) {
            LarCard {
                ListRow(
                    "Abrir a ficha sem PIN neste celular",
                    Modifier.toggleable(withoutLogin, role = Role.Checkbox, onValueChange = { withoutLogin = it }),
                    support = "Quem estiver com o celular vê a ficha de $name no PIN. Cada abertura é registrada.",
                    trailing = { LarCheckbox(withoutLogin, null) },
                )
            }
        }
        if (tried && problem != null) Notice(problem)
        Row(horizontalArrangement = Arrangement.spacedBy(LarTheme.spacing.sm)) {
            LarButton("Salvar", {
                if (problem == null) {
                    val fields = cardFields(person.id, before, draft)
                    if (fields.isNotEmpty()) actions.save(cardId(person.id), fields, EMERGENCY_CARD)
                    back()
                } else {
                    tried = true
                }
            })
            LarButton("Cancelar", back, variant = LarButtonVariant.Ghost)
        }
    }
}

/** "Novo profissional" e "Editar profissional". `row` nulo é o novo, já ligado à pessoa de onde veio. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun ProfessionalForm(
    state: HomeState,
    person: LocalRow,
    row: LocalRow?,
    actions: HealthActions,
    go: (String) -> Unit,
) {
    val before = remember(row?.id) { row?.let { professionalDraftOf(it) } }
    val start = before ?: ProfessionalDraft(personIds = listOf(person.id))
    var name by rememberSaveable { mutableStateOf(start.name) }
    var specialty by rememberSaveable { mutableStateOf(start.specialty) }
    var phone by rememberSaveable { mutableStateOf(start.phone) }
    var location by rememberSaveable { mutableStateOf(start.location) }
    var owners by rememberSaveable { mutableStateOf(start.personIds) }
    var tried by rememberSaveable { mutableStateOf(false) }
    var searching by rememberSaveable { mutableStateOf(false) }
    var query by rememberSaveable { mutableStateOf("") }
    var deleting by rememberSaveable { mutableStateOf(false) }
    val draft = ProfessionalDraft(name, specialty, phone, location, owners)
    val problem = professionalProblem(draft)
    val back = { go("profile:${person.id}") }

    HealthColumn {
        LarIconButton(R.drawable.ms_arrow_back, "Voltar", back)
        Text(
            if (row == null) "Novo profissional" else "Editar profissional",
            Modifier.heading(),
            style = MaterialTheme.typography.headlineLarge,
        )
        if (row == null) {
            LarButton(
                "Procurar quem já está cadastrado",
                { searching = !searching },
                variant = LarButtonVariant.Secondary,
                icon = R.drawable.ms_search,
            )
            if (searching) {
                LarTextField(
                    value = query,
                    onValueChange = { query = it },
                    label = "Nome ou especialidade",
                    modifier = Modifier.fillMaxWidth(),
                    leadingIcon = R.drawable.ms_search,
                )
                // Só os que este celular já pode ver (docs/modulos/saude.md).
                val found = professionalsToLink(person.id, state.professionals, query)
                if (found.isEmpty()) Muted("Ninguém cadastrado para ligar a ${shownName(person)}.")
                if (found.isNotEmpty()) {
                    LarCard {
                        found.forEach { professional ->
                            ListRow(
                                professional.text("name").orEmpty(),
                                Modifier.clickable(onClickLabel = "Ligar", role = Role.Button) {
                                    val linked = idList(professional.ids("person_ids") + person.id)
                                    actions.save(professional.id, mapOf("person_ids" to linked), HEALTH_PROFESSIONAL)
                                    back()
                                },
                                support = professionalLine(professional).ifEmpty { null },
                            )
                        }
                    }
                }
            }
        }
        LarTextField(
            value = name,
            onValueChange = { name = it.take(120) },
            label = "Nome",
            modifier = Modifier.fillMaxWidth(),
            keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Words),
        )
        LarTextField(
            value = specialty,
            onValueChange = { specialty = it.take(80) },
            label = "Especialidade",
            modifier = Modifier.fillMaxWidth(),
            keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
        )
        LarTextField(
            value = phone,
            onValueChange = { phone = it.take(40) },
            label = "Telefone",
            modifier = Modifier.fillMaxWidth(),
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone),
        )
        LarTextField(
            value = location,
            onValueChange = { location = it.take(200) },
            label = "Local",
            modifier = Modifier.fillMaxWidth(),
            keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
        )
        Text("De quem", style = MaterialTheme.typography.labelLarge)
        FlowRow(horizontalArrangement = Arrangement.spacedBy(LarTheme.spacing.sm)) {
            // Quem edita liga e desliga só as pessoas de quem vê a saúde.
            state.people.filter { seesHealth(state.role, state.userId, state.users, it) }.forEach {
                val on = it.id in owners
                LarFilterChip(shownName(it), on, { owners = if (on) owners - it.id else owners + it.id })
            }
        }
        if (tried && problem != null) Notice(problem)
        Row(horizontalArrangement = Arrangement.spacedBy(LarTheme.spacing.sm)) {
            LarButton("Salvar", {
                if (problem == null) {
                    val fields = professionalFields(before, draft)
                    if (fields.isNotEmpty()) actions.save(row?.id ?: uuidV7().toString(), fields, HEALTH_PROFESSIONAL)
                    back()
                } else {
                    tried = true
                }
            })
            LarButton("Cancelar", back, variant = LarButtonVariant.Ghost)
        }
        if (row != null) LarButton("Apagar profissional", { deleting = true }, variant = LarButtonVariant.Danger)
    }
    val using = if (row == null) emptyList() else visitsUsing(row.id, state.appointments, state.exams)
    if (deleting && row != null && using.isNotEmpty()) {
        // A casa recusaria (`in_use`): a tela diz em quais consultas e exames ele está.
        LarDialog(
            title = "Não dá para apagar",
            onDismiss = { deleting = false },
            confirm = { LarButton("Entendi", { deleting = false }) },
        ) { Text(inUseText(row.text("name").orEmpty(), using)) }
    } else if (deleting && row != null) {
        ConfirmDialog(
            title = "Apagar “${row.text("name").orEmpty()}”?",
            text = "Some da casa e dos celulares. Se alguma consulta usa este profissional, ele fica.",
            action = "Apagar",
            onConfirm = {
                actions.delete(HEALTH_PROFESSIONAL, row.id)
                back()
            },
            onDismiss = { deleting = false },
        )
    }
}
