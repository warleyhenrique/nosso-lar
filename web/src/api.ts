import type { components, paths } from '@lar/contract/types';
import createClient from 'openapi-fetch';
import type { ClientOptions } from 'openapi-fetch';

export type Hello = components['schemas']['Hello'];
export type Me = components['schemas']['Me'];
export type Device = components['schemas']['Device'];
export type ApiError = components['schemas']['Error'];
export type Person = components['schemas']['Person'];
export type PersonCreate = components['schemas']['PersonCreate'];
export type PersonFields = components['schemas']['PersonFields'];
export type List = components['schemas']['LarList'];
export type ListCreate = components['schemas']['LarListCreate'];
export type ListFields = components['schemas']['LarListFields'];
export type ListItem = components['schemas']['ListItem'];
export type ListItemCreate = components['schemas']['ListItemCreate'];
export type ListItemFields = components['schemas']['ListItemFields'];
export type ListFavorite = components['schemas']['ListFavorite'];
export type ListFavoriteCreate = components['schemas']['ListFavoriteCreate'];
export type Group = components['schemas']['Group'];
export type GroupCreate = components['schemas']['GroupCreate'];
export type GroupFields = components['schemas']['GroupFields'];
export type User = components['schemas']['User'];
export type UserCreate = components['schemas']['UserCreate'];
export type UserFields = components['schemas']['UserFields'];
export type UserAccess = components['schemas']['UserAccess'];
export type TemporaryPassword = components['schemas']['TemporaryPassword'];
export type Tag = components['schemas']['Tag'];
export type Task = components['schemas']['Task'];
export type TaskCreate = components['schemas']['TaskCreate'];
export type TaskFields = components['schemas']['TaskFields'];
export type TaskCompletion = components['schemas']['TaskCompletion'];
export type TaskCompletionFields = components['schemas']['TaskCompletionFields'];
export type TagCreate = components['schemas']['TagCreate'];
export type TagFields = components['schemas']['TagFields'];
export type Recurrence = components['schemas']['Recurrence'];
export type Reminder = components['schemas']['Reminder'];
export type ReminderCreate = components['schemas']['ReminderCreate'];
export type ReminderFields = components['schemas']['ReminderFields'];
export type ReminderAck = components['schemas']['ReminderAck'];
export type ReminderAckFields = components['schemas']['ReminderAckFields'];
export type Event = components['schemas']['Event'];
// `Document` é o do navegador.
export type FamilyDocument = components['schemas']['Document'];
export type DocumentType = components['schemas']['DocumentType'];
export type DocumentTypeCreate = components['schemas']['DocumentTypeCreate'];
export type DocumentTypeFields = components['schemas']['DocumentTypeFields'];
export type DocumentCreate = components['schemas']['DocumentCreate'];
export type DocumentFields = components['schemas']['DocumentFields'];
export type Attachment = components['schemas']['Attachment'];
export type AttachmentCreate = components['schemas']['AttachmentCreate'];
export type AttachmentFields = components['schemas']['AttachmentFields'];
export type KeepOffline = components['schemas']['KeepOffline'];
export type KeepOfflineCreate = components['schemas']['KeepOfflineCreate'];
export type AccessLogEntry = components['schemas']['AccessLogEntry'];
export type EventCreate = components['schemas']['EventCreate'];
export type EventFields = components['schemas']['EventFields'];
export type EventException = components['schemas']['EventException'];
export type SearchResult = components['schemas']['SearchResult'];
export type EventExceptionFields = components['schemas']['EventExceptionFields'];

export type EmergencyCard = components['schemas']['EmergencyCard'];
export type EmergencyCardFields = components['schemas']['EmergencyCardFields'];
export type EmergencyContact = components['schemas']['EmergencyContact'];
export type HealthProfile = components['schemas']['HealthProfile'];
export type HealthProfileFields = components['schemas']['HealthProfileFields'];
export type HealthProfessional = components['schemas']['HealthProfessional'];
export type HealthProfessionalCreate = components['schemas']['HealthProfessionalCreate'];
export type HealthProfessionalFields = components['schemas']['HealthProfessionalFields'];
export type HealthPersonAccess = components['schemas']['HealthPersonAccess'];
export type Appointment = components['schemas']['Appointment'];
export type AppointmentCreate = components['schemas']['AppointmentCreate'];
export type AppointmentFields = components['schemas']['AppointmentFields'];
export type Exam = components['schemas']['Exam'];
export type ExamCreate = components['schemas']['ExamCreate'];
export type ExamFields = components['schemas']['ExamFields'];
export type ExamStatus = components['schemas']['ExamStatus'];
export type EmergencyOpening = components['schemas']['EmergencyOpeningEntry'];

export const IDLE_MS = 15 * 60_000;
export const ACTIVITY_KEY = 'lar.lastCall';

/** Quando este navegador falou com a casa pela última vez, em qualquer aba. */
export const lastCall = (): number => Number(localStorage.getItem(ACTIVITY_KEY) ?? 0);

// Só resposta autenticada que deu certo renova a sessão no servidor. Quando a sessão acaba, a marca
// some, e as outras abas ficam sabendo pelo evento `storage`.
function track(request: Request, response: Response): void {
  const path = new URL(request.url).pathname;
  if (path.endsWith('/hello')) return;
  // Sair é o único DELETE que encerra a sessão: apagar pessoa, grupo ou celular não.
  const logout = request.method === 'DELETE' && path.endsWith('/session');
  const ended = response.ok ? logout : response.status === 401 && request.method !== 'POST';
  if (ended) localStorage.removeItem(ACTIVITY_KEY);
  else if (response.ok) localStorage.setItem(ACTIVITY_KEY, String(Date.now()));
}

// A web só funciona com a casa no ar: o estado mostrado é o da última conversa com ela.
let answered = true;
const watchers = new Set<() => void>();
export const houseAnswered = (): boolean => answered;
export function onHouseAnswered(watcher: () => void): () => void {
  watchers.add(watcher);
  return () => watchers.delete(watcher);
}
function setAnswered(value: boolean): void {
  if (answered === value) return;
  answered = value;
  watchers.forEach((watcher) => watcher());
}

function client(options: ClientOptions = {}) {
  return createClient<paths>({
    baseUrl: '/api/v1',
    credentials: 'same-origin',
    headers: { 'X-Requested-With': 'lar' },
    fetch: async (request) => {
      let response: Response;
      try {
        response = await globalThis.fetch(request);
      } catch (error) {
        setAnswered(false);
        throw error;
      }
      // Erro 5xx vale como casa sem resposta, como em `failure`.
      setAnswered(response.status < 500);
      track(request, response);
      return response;
    },
    ...options,
  });
}

export async function getHello(options: ClientOptions = {}): Promise<Hello> {
  const { data } = await client(options).GET('/hello');
  if (!data) throw new Error('A casa não respondeu.');
  return data;
}

export type Result<T> = { data: T; error?: undefined } | { data?: undefined; error: ApiError };

// Sem corpo de erro reconhecível (proxy fora do ar, por exemplo), é falha de conexão.
function failure(error: unknown): { error: ApiError } {
  // Um erro interno também é "a casa não respondeu", e não sessão encerrada.
  if (error && typeof error === 'object' && 'error' in error && error.error !== 'internal') {
    return { error: error as ApiError };
  }
  throw new Error('A casa não respondeu.');
}

export async function getSession(): Promise<Result<Me>> {
  const { data, error } = await client().GET('/session');
  return data ? { data } : failure(error);
}

export async function login(body: components['schemas']['LoginRequest']): Promise<Result<Me>> {
  const { data, error } = await client().POST('/session', { body });
  return data ? { data } : failure(error);
}

export async function logout(): Promise<void> {
  const { response } = await client().DELETE('/session');
  if (!response.ok) throw new Error('Não deu para sair.');
}

export async function changePassword(newPassword: string): Promise<ApiError | null> {
  const { response, error } = await client().POST('/me/password', {
    body: { new_password: newPassword },
  });
  return response.ok ? null : failure(error).error;
}

export async function listDevices(): Promise<Result<Device[]>> {
  const { data, error } = await client().GET('/devices');
  return data ? { data } : failure(error);
}

export async function listPeople(): Promise<Result<Person[]>> {
  const { data, error } = await client().GET('/people');
  return data ? { data } : failure(error);
}

export async function createPerson(body: PersonCreate): Promise<ApiError | null> {
  const { response, error } = await client().POST('/people', { body });
  return response.ok ? null : failure(error).error;
}

export async function updatePerson(id: string, body: PersonFields): Promise<ApiError | null> {
  const { response, error } = await client().PATCH('/people/{person_id}', {
    params: { path: { person_id: id } },
    body,
  });
  return response.ok ? null : failure(error).error;
}

export const photoUrl = (sha256: string) => `/api/v1/blobs/${sha256}`;

/** Envia os bytes, se a casa ainda não os tem, e devolve o hash que os identifica. */
export async function uploadBlob(blob: Blob): Promise<Result<string>> {
  const bytes = await blob.arrayBuffer();
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  const sha256 = [...digest].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  const params = { path: { sha256 } };
  const known = await client().HEAD('/blobs/{sha256}', { params });
  if (known.response.ok) return { data: sha256 };
  const { response, error } = await client().PUT('/blobs/{sha256}', {
    params,
    // O tipo gerado diz texto; vão os bytes crus.
    body: bytes as unknown as string,
    bodySerializer: (body) => body as unknown as BodyInit,
    headers: { 'Content-Type': 'application/octet-stream' },
  });
  return response.ok ? { data: sha256 } : failure(error);
}

export async function deletePerson(id: string): Promise<ApiError | null> {
  const { response, error } = await client().DELETE('/people/{person_id}', {
    params: { path: { person_id: id } },
  });
  return response.ok ? null : failure(error).error;
}

export async function listLists(): Promise<Result<List[]>> {
  const { data, error } = await client().GET('/lists');
  return data ? { data } : failure(error);
}

export async function createList(body: ListCreate): Promise<Result<List>> {
  const { data, error } = await client().POST('/lists', { body });
  return data ? { data } : failure(error);
}

export async function updateList(id: string, body: ListFields): Promise<ApiError | null> {
  const { response, error } = await client().PATCH('/lists/{list_id}', { params: { path: { list_id: id } }, body });
  return response.ok ? null : failure(error).error;
}

export async function deleteList(id: string): Promise<ApiError | null> {
  const { response, error } = await client().DELETE('/lists/{list_id}', { params: { path: { list_id: id } } });
  return response.ok ? null : failure(error).error;
}

export async function listItems(listId: string): Promise<Result<ListItem[]>> {
  const { data, error } = await client().GET('/lists/{list_id}/items', { params: { path: { list_id: listId } } });
  return data ? { data } : failure(error);
}

export async function createItem(listId: string, body: ListItemCreate): Promise<ApiError | null> {
  const { response, error } = await client().POST('/lists/{list_id}/items', {
    params: { path: { list_id: listId } },
    body,
  });
  return response.ok ? null : failure(error).error;
}

export async function updateItem(listId: string, id: string, body: ListItemFields): Promise<ApiError | null> {
  const { response, error } = await client().PATCH('/lists/{list_id}/items/{item_id}', {
    params: { path: { list_id: listId, item_id: id } },
    body,
  });
  return response.ok ? null : failure(error).error;
}

export async function deleteItem(listId: string, id: string): Promise<ApiError | null> {
  const { response, error } = await client().DELETE('/lists/{list_id}/items/{item_id}', {
    params: { path: { list_id: listId, item_id: id } },
  });
  return response.ok ? null : failure(error).error;
}

export async function listFavorites(listId: string): Promise<Result<ListFavorite[]>> {
  const { data, error } = await client().GET('/lists/{list_id}/favorites', { params: { path: { list_id: listId } } });
  return data ? { data } : failure(error);
}

export async function createFavorite(listId: string, body: ListFavoriteCreate): Promise<ApiError | null> {
  const { response, error } = await client().POST('/lists/{list_id}/favorites', {
    params: { path: { list_id: listId } },
    body,
  });
  return response.ok ? null : failure(error).error;
}

export async function deleteFavorite(listId: string, id: string): Promise<ApiError | null> {
  const { response, error } = await client().DELETE('/lists/{list_id}/favorites/{favorite_id}', {
    params: { path: { list_id: listId, favorite_id: id } },
  });
  return response.ok ? null : failure(error).error;
}

export async function listGroups(): Promise<Result<Group[]>> {
  const { data, error } = await client().GET('/groups');
  return data ? { data } : failure(error);
}

export async function listUsers(): Promise<Result<User[]>> {
  const { data, error } = await client().GET('/users');
  return data ? { data } : failure(error);
}

export async function createUser(body: UserCreate): Promise<Result<UserAccess>> {
  const { data, error } = await client().POST('/users', { body });
  return data ? { data } : failure(error);
}

export async function updateUser(id: string, body: UserFields): Promise<ApiError | null> {
  const { response, error } = await client().PATCH('/users/{user_id}', {
    params: { path: { user_id: id } },
    body,
  });
  return response.ok ? null : failure(error).error;
}

export async function resetUserPassword(id: string): Promise<Result<TemporaryPassword>> {
  const { data, error } = await client().POST('/users/{user_id}/password', {
    params: { path: { user_id: id } },
  });
  return data ? { data } : failure(error);
}

export async function createGroup(body: GroupCreate): Promise<ApiError | null> {
  const { response, error } = await client().POST('/groups', { body });
  return response.ok ? null : failure(error).error;
}

export async function updateGroup(id: string, body: GroupFields): Promise<ApiError | null> {
  const { response, error } = await client().PATCH('/groups/{group_id}', {
    params: { path: { group_id: id } },
    body,
  });
  return response.ok ? null : failure(error).error;
}

export async function deleteGroup(id: string): Promise<ApiError | null> {
  const { response, error } = await client().DELETE('/groups/{group_id}', {
    params: { path: { group_id: id } },
  });
  return response.ok ? null : failure(error).error;
}

export async function revokeDevice(id: string): Promise<ApiError | null> {
  const { response, error } = await client().DELETE('/devices/{device_id}', {
    params: { path: { device_id: id } },
  });
  return response.ok ? null : failure(error).error;
}

export async function listTags(): Promise<Result<Tag[]>> {
  const { data, error } = await client().GET('/tags');
  return data ? { data } : failure(error);
}

export async function listTasks(): Promise<Result<Task[]>> {
  const { data, error } = await client().GET('/tasks');
  return data ? { data } : failure(error);
}

export async function listTaskCompletions(): Promise<Result<TaskCompletion[]>> {
  const { data, error } = await client().GET('/task-completions');
  return data ? { data } : failure(error);
}

/** Marcar ou pular uma ocorrência. */
export async function createTaskCompletion(body: TaskCompletionFields): Promise<ApiError | null> {
  const { response, error } = await client().POST('/task-completions', { body });
  return response.ok ? null : failure(error).error;
}

export async function deleteTaskCompletion(id: string): Promise<ApiError | null> {
  const { response, error } = await client().DELETE('/task-completions/{completion_id}', {
    params: { path: { completion_id: id } },
  });
  return response.ok ? null : failure(error).error;
}

export async function createTask(body: TaskCreate): Promise<Result<Task>> {
  const { data, error } = await client().POST('/tasks', { body });
  return data ? { data } : failure(error);
}

export async function updateTask(id: string, body: TaskFields): Promise<ApiError | null> {
  const { response, error } = await client().PATCH('/tasks/{task_id}', { params: { path: { task_id: id } }, body });
  return response.ok ? null : failure(error).error;
}

export async function deleteTask(id: string): Promise<ApiError | null> {
  const { response, error } = await client().DELETE('/tasks/{task_id}', { params: { path: { task_id: id } } });
  return response.ok ? null : failure(error).error;
}

export async function createTag(body: TagCreate): Promise<Result<Tag>> {
  const { data, error } = await client().POST('/tags', { body });
  return data ? { data } : failure(error);
}

export async function updateTag(id: string, body: TagFields): Promise<ApiError | null> {
  const { response, error } = await client().PATCH('/tags/{tag_id}', { params: { path: { tag_id: id } }, body });
  return response.ok ? null : failure(error).error;
}

export async function deleteTag(id: string): Promise<ApiError | null> {
  const { response, error } = await client().DELETE('/tags/{tag_id}', { params: { path: { tag_id: id } } });
  return response.ok ? null : failure(error).error;
}

export async function listDocumentTypes(): Promise<Result<DocumentType[]>> {
  const { data, error } = await client().GET('/document-types');
  return data ? { data } : failure(error);
}

export async function createDocumentType(body: DocumentTypeCreate): Promise<Result<DocumentType>> {
  const { data, error } = await client().POST('/document-types', { body });
  return data ? { data } : failure(error);
}

export async function updateDocumentType(id: string, body: DocumentTypeFields): Promise<ApiError | null> {
  const { response, error } = await client().PATCH('/document-types/{type_id}', {
    params: { path: { type_id: id } },
    body,
  });
  return response.ok ? null : failure(error).error;
}

export async function deleteDocumentType(id: string): Promise<ApiError | null> {
  const { response, error } = await client().DELETE('/document-types/{type_id}', {
    params: { path: { type_id: id } },
  });
  return response.ok ? null : failure(error).error;
}

export async function listDocuments(): Promise<Result<FamilyDocument[]>> {
  const { data, error } = await client().GET('/documents');
  return data ? { data } : failure(error);
}

export async function createDocument(body: DocumentCreate): Promise<Result<FamilyDocument>> {
  const { data, error } = await client().POST('/documents', { body });
  return data ? { data } : failure(error);
}

export async function updateDocument(id: string, body: DocumentFields): Promise<ApiError | null> {
  const { response, error } = await client().PATCH('/documents/{document_id}', {
    params: { path: { document_id: id } },
    body,
  });
  return response.ok ? null : failure(error).error;
}

export async function deleteDocument(id: string): Promise<ApiError | null> {
  const { response, error } = await client().DELETE('/documents/{document_id}', {
    params: { path: { document_id: id } },
  });
  return response.ok ? null : failure(error).error;
}

/** Sem `ownerId`, só os de documentos; os de consulta e exame pedem o dono (e a trava da saúde). */
export async function listAttachments(ownerId?: string): Promise<Result<Attachment[]>> {
  const { data, error } = await client().GET('/attachments', { params: { query: ownerId ? { owner_id: ownerId } : {} } });
  return data ? { data } : failure(error);
}

export async function createAttachment(body: AttachmentCreate): Promise<Result<Attachment>> {
  const { data, error } = await client().POST('/attachments', { body });
  return data ? { data } : failure(error);
}

export async function updateAttachment(id: string, body: AttachmentFields): Promise<ApiError | null> {
  const { response, error } = await client().PATCH('/attachments/{attachment_id}', {
    params: { path: { attachment_id: id } },
    body,
  });
  return response.ok ? null : failure(error).error;
}

export async function deleteAttachment(id: string): Promise<ApiError | null> {
  const { response, error } = await client().DELETE('/attachments/{attachment_id}', {
    params: { path: { attachment_id: id } },
  });
  return response.ok ? null : failure(error).error;
}

/** Os bytes de um arquivo. Cada chamada entra no "Quem abriu". */
export async function readAttachment(id: string, previous: boolean): Promise<Result<ArrayBuffer>> {
  const { data, error } = await client().GET('/attachments/{attachment_id}/file', {
    params: { path: { attachment_id: id }, query: { version: previous ? 'previous' : 'current', purpose: 'open' } },
    parseAs: 'arrayBuffer',
  });
  return data ? { data: data as unknown as ArrayBuffer } : failure(error);
}

/** `blobId` só muda o endereço quando o arquivo é trocado, para a miniatura ser pedida de novo. */
export const attachmentThumbUrl = (id: string, blobId: string) => `/api/v1/attachments/${id}/thumb#${blobId}`;

export async function listKeepOffline(): Promise<Result<KeepOffline[]>> {
  const { data, error } = await client().GET('/keep-offline');
  return data ? { data } : failure(error);
}

export async function createKeepOffline(body: KeepOfflineCreate): Promise<Result<KeepOffline>> {
  const { data, error } = await client().POST('/keep-offline', { body });
  return data ? { data } : failure(error);
}

export async function deleteKeepOffline(id: string): Promise<ApiError | null> {
  const { response, error } = await client().DELETE('/keep-offline/{keep_offline_id}', {
    params: { path: { keep_offline_id: id } },
  });
  return response.ok ? null : failure(error).error;
}

export async function getAccessLog(documentId: string): Promise<Result<AccessLogEntry[]>> {
  const { data, error } = await client().GET('/documents/{document_id}/access-log', {
    params: { path: { document_id: documentId } },
  });
  return data ? { data } : failure(error);
}

export async function listEvents(): Promise<Result<Event[]>> {
  const { data, error } = await client().GET('/events');
  return data ? { data } : failure(error);
}

export async function createEvent(body: EventCreate): Promise<Result<Event>> {
  const { data, error } = await client().POST('/events', { body });
  return data ? { data } : failure(error);
}

export async function updateEvent(id: string, body: EventFields): Promise<ApiError | null> {
  const { response, error } = await client().PATCH('/events/{event_id}', { params: { path: { event_id: id } }, body });
  return response.ok ? null : failure(error).error;
}

export async function deleteEvent(id: string): Promise<ApiError | null> {
  const { response, error } = await client().DELETE('/events/{event_id}', { params: { path: { event_id: id } } });
  return response.ok ? null : failure(error).error;
}

export async function listEventExceptions(): Promise<Result<EventException[]>> {
  const { data, error } = await client().GET('/event-exceptions');
  return data ? { data } : failure(error);
}

export async function createEventException(body: EventExceptionFields): Promise<Result<EventException>> {
  const { data, error } = await client().POST('/event-exceptions', { body });
  return data ? { data } : failure(error);
}

export async function updateEventException(id: string, body: EventExceptionFields): Promise<ApiError | null> {
  const { response, error } = await client().PATCH('/event-exceptions/{exception_id}', { params: { path: { exception_id: id } }, body });
  return response.ok ? null : failure(error).error;
}

export async function deleteEventException(id: string): Promise<ApiError | null> {
  const { response, error } = await client().DELETE('/event-exceptions/{exception_id}', { params: { path: { exception_id: id } } });
  return response.ok ? null : failure(error).error;
}

export async function listReminders(): Promise<Result<Reminder[]>> {
  const { data, error } = await client().GET('/reminders');
  return data ? { data } : failure(error);
}

export async function createReminder(body: ReminderCreate): Promise<Result<Reminder>> {
  const { data, error } = await client().POST('/reminders', { body });
  return data ? { data } : failure(error);
}

export async function updateReminder(id: string, body: ReminderFields): Promise<ApiError | null> {
  const { response, error } = await client().PATCH('/reminders/{reminder_id}', {
    params: { path: { reminder_id: id } },
    body,
  });
  return response.ok ? null : failure(error).error;
}

export async function deleteReminder(id: string): Promise<ApiError | null> {
  const { response, error } = await client().DELETE('/reminders/{reminder_id}', {
    params: { path: { reminder_id: id } },
  });
  return response.ok ? null : failure(error).error;
}

export async function listReminderAcks(): Promise<Result<ReminderAck[]>> {
  const { data, error } = await client().GET('/reminder-acks');
  return data ? { data } : failure(error);
}

/** "Feito" ou "Dispensar". */
export async function createReminderAck(body: ReminderAckFields): Promise<ApiError | null> {
  const { response, error } = await client().POST('/reminder-acks', { body });
  return response.ok ? null : failure(error).error;
}

export type ServerAlert = components['schemas']['ServerAlert'];
export type ServerStatus = components['schemas']['ServerStatus'];
export type AppRelease = components['schemas']['AppRelease'];

export async function getServerStatus(): Promise<Result<ServerStatus>> {
  const { data, error } = await client().GET('/server/status');
  return data ? { data } : failure(error);
}

/** `null` quando nada foi publicado ainda. */
export async function getAppRelease(): Promise<Result<AppRelease | null>> {
  const { data, error, response } = await client().GET('/app/release');
  if (data) return { data };
  return response.status === 404 ? { data: null } : failure(error);
}

/** Busca em tudo: o termo vai no corpo, para nunca entrar no log da casa. */
export async function searchAll(q: string, signal?: AbortSignal): Promise<Result<SearchResult[]>> {
  const { data, error } = await client().POST('/search', { body: { q }, signal });
  return data ? { data } : failure(error);
}

// --- Saúde (F2.1). Na web, `health_locked` pede a senha de novo (docs/06-seguranca.md). ---

export async function unlockHealth(password: string): Promise<ApiError | null> {
  const { response, error } = await client().POST('/session/health-unlock', { body: { password } });
  return response.ok ? null : failure(error).error;
}

export async function listHealthPeople(background = false): Promise<Result<HealthPersonAccess[]>> {
  const { data, error } = await client().GET('/health/people', {
    params: { ...(background && { query: { renew: false } }) },
  });
  return data ? { data } : failure(error);
}

export async function getEmergencyCard(personId: string): Promise<Result<EmergencyCard>> {
  const { data, error } = await client().GET('/people/{person_id}/emergency-card', {
    params: { path: { person_id: personId } },
  });
  return data ? { data } : failure(error);
}

export async function updateEmergencyCard(personId: string, body: EmergencyCardFields): Promise<Result<EmergencyCard>> {
  const { data, error } = await client().PATCH('/people/{person_id}/emergency-card', {
    params: { path: { person_id: personId } },
    body,
  });
  return data ? { data } : failure(error);
}

export async function getEmergencyOpenings(personId: string): Promise<Result<EmergencyOpening[]>> {
  const { data, error } = await client().GET('/people/{person_id}/emergency-card/openings', {
    params: { path: { person_id: personId } },
  });
  return data ? { data } : failure(error);
}

export async function getHealthProfile(personId: string): Promise<Result<HealthProfile>> {
  const { data, error } = await client().GET('/people/{person_id}/health-profile', {
    params: { path: { person_id: personId } },
  });
  return data ? { data } : failure(error);
}

export async function updateHealthProfile(personId: string, body: HealthProfileFields): Promise<Result<HealthProfile>> {
  const { data, error } = await client().PATCH('/people/{person_id}/health-profile', {
    params: { path: { person_id: personId } },
    body,
  });
  return data ? { data } : failure(error);
}

export async function listHealthProfessionals(personId?: string): Promise<Result<HealthProfessional[]>> {
  const { data, error } = await client().GET('/health-professionals', {
    params: { query: personId ? { person_id: personId } : {} },
  });
  return data ? { data } : failure(error);
}

export async function createHealthProfessional(body: HealthProfessionalCreate): Promise<Result<HealthProfessional>> {
  const { data, error } = await client().POST('/health-professionals', { body });
  return data ? { data } : failure(error);
}

export async function updateHealthProfessional(
  id: string,
  body: HealthProfessionalFields,
): Promise<ApiError | null> {
  const { response, error } = await client().PATCH('/health-professionals/{professional_id}', {
    params: { path: { professional_id: id } },
    body,
  });
  return response.ok ? null : failure(error).error;
}

export async function deleteHealthProfessional(id: string): Promise<ApiError | null> {
  const { response, error } = await client().DELETE('/health-professionals/{professional_id}', {
    params: { path: { professional_id: id } },
  });
  return response.ok ? null : failure(error).error;
}

// --- Consultas e exames (F2.2) ---

export async function listAppointments(personId: string): Promise<Result<Appointment[]>> {
  const { data, error } = await client().GET('/people/{person_id}/appointments', {
    params: { path: { person_id: personId } },
  });
  return data ? { data } : failure(error);
}

export async function createAppointment(body: AppointmentCreate): Promise<Result<Appointment>> {
  const { data, error } = await client().POST('/appointments', { body });
  return data ? { data } : failure(error);
}

export async function updateAppointment(id: string, body: AppointmentFields): Promise<Result<Appointment>> {
  const { data, error } = await client().PATCH('/appointments/{appointment_id}', {
    params: { path: { appointment_id: id } },
    body,
  });
  return data ? { data } : failure(error);
}

export async function deleteAppointment(id: string): Promise<ApiError | null> {
  const { response, error } = await client().DELETE('/appointments/{appointment_id}', {
    params: { path: { appointment_id: id } },
  });
  return response.ok ? null : failure(error).error;
}

export async function listExams(personId: string, background = false): Promise<Result<Exam[]>> {
  const { data, error } = await client().GET('/people/{person_id}/exams', {
    params: { path: { person_id: personId }, ...(background && { query: { renew: false } }) },
  });
  return data ? { data } : failure(error);
}

export async function createExam(body: ExamCreate): Promise<Result<Exam>> {
  const { data, error } = await client().POST('/exams', { body });
  return data ? { data } : failure(error);
}

export async function updateExam(id: string, body: ExamFields): Promise<Result<Exam>> {
  const { data, error } = await client().PATCH('/exams/{exam_id}', { params: { path: { exam_id: id } }, body });
  return data ? { data } : failure(error);
}

export async function deleteExam(id: string): Promise<ApiError | null> {
  const { response, error } = await client().DELETE('/exams/{exam_id}', { params: { path: { exam_id: id } } });
  return response.ok ? null : failure(error).error;
}

/** Quem abriu o resultado do exame. */
export async function getExamAccessLog(examId: string): Promise<Result<AccessLogEntry[]>> {
  const { data, error } = await client().GET('/exams/{exam_id}/access-log', {
    params: { path: { exam_id: examId } },
  });
  return data ? { data } : failure(error);
}

export type Vaccination = components['schemas']['Vaccination'];
export type VaccinationCreate = components['schemas']['VaccinationCreate'];
export type VaccinationFields = components['schemas']['VaccinationFields'];

/** `background`: a tela buscou sozinha, e isso não pode renovar a trava da saúde. */
export async function listVaccinations(personId: string, background = false): Promise<Result<Vaccination[]>> {
  const { data, error } = await client().GET('/people/{person_id}/vaccinations', {
    params: { path: { person_id: personId }, ...(background && { query: { renew: false } }) },
  });
  return data ? { data } : failure(error);
}

export async function createVaccination(body: VaccinationCreate): Promise<Result<Vaccination>> {
  const { data, error } = await client().POST('/vaccinations', { body });
  return data ? { data } : failure(error);
}

export async function updateVaccination(id: string, body: VaccinationFields): Promise<Result<Vaccination>> {
  const { data, error } = await client().PATCH('/vaccinations/{vaccination_id}', {
    params: { path: { vaccination_id: id } },
    body,
  });
  return data ? { data } : failure(error);
}

export async function deleteVaccination(id: string): Promise<ApiError | null> {
  const { response, error } = await client().DELETE('/vaccinations/{vaccination_id}', {
    params: { path: { vaccination_id: id } },
  });
  return response.ok ? null : failure(error).error;
}

// --- Remédios e doses (F2.4) ---

export type Medication = components['schemas']['Medication'];
export type MedicationCreate = components['schemas']['MedicationCreate'];
export type MedicationFields = components['schemas']['MedicationFields'];
export type Dose = components['schemas']['Dose'];
export type DoseCreate = components['schemas']['DoseCreate'];

/** `background`: a tela buscou sozinha, e isso não pode renovar a trava da saúde. */
export async function listMedications(personId: string, background = false): Promise<Result<Medication[]>> {
  const { data, error } = await client().GET('/people/{person_id}/medications', {
    params: { path: { person_id: personId }, ...(background && { query: { renew: false } }) },
  });
  return data ? { data } : failure(error);
}

export async function createMedication(body: MedicationCreate): Promise<Result<Medication>> {
  const { data, error } = await client().POST('/medications', { body });
  return data ? { data } : failure(error);
}

export async function updateMedication(id: string, body: MedicationFields): Promise<Result<Medication>> {
  const { data, error } = await client().PATCH('/medications/{medication_id}', {
    params: { path: { medication_id: id } },
    body,
  });
  return data ? { data } : failure(error);
}

export async function endMedication(id: string): Promise<Result<Medication>> {
  const { data, error } = await client().POST('/medications/{medication_id}/end', {
    params: { path: { medication_id: id } },
  });
  return data ? { data } : failure(error);
}

export async function deleteMedication(id: string): Promise<ApiError | null> {
  const { response, error } = await client().DELETE('/medications/{medication_id}', {
    params: { path: { medication_id: id } },
  });
  return response.ok ? null : failure(error).error;
}

export async function setMedicationRecipients(id: string, userIds: string[]): Promise<ApiError | null> {
  const { response, error } = await client().PUT('/medications/{medication_id}/recipients', {
    params: { path: { medication_id: id } },
    body: { recipient_user_ids: userIds },
  });
  return response.ok ? null : failure(error).error;
}

/** Sem `from`, os últimos 30 dias. */
export async function listDoses(id: string, background = false, from?: string): Promise<Result<Dose[]>> {
  const { data, error } = await client().GET('/medications/{medication_id}/doses', {
    params: { path: { medication_id: id }, query: { ...(background && { renew: false }), ...(from && { from }) } },
  });
  return data ? { data } : failure(error);
}

export async function createDose(body: DoseCreate): Promise<ApiError | null> {
  const { response, error } = await client().POST('/doses', { body });
  return response.ok ? null : failure(error).error;
}

export async function deleteDose(id: string): Promise<ApiError | null> {
  const { response, error } = await client().DELETE('/doses/{dose_id}', { params: { path: { dose_id: id } } });
  return response.ok ? null : failure(error).error;
}
