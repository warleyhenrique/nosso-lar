import type { components } from '@lar/contract/types';
import type { FastifyInstance } from 'fastify';
import { requestSchema, responseSchema } from '../contract.js';
import type { Contract } from '../contract.js';
import { transaction } from '../db/pool.js';
import { discardFiles } from '../files/cleanup.js';
import type { Db } from '../db/pool.js';
import {
  ATTACHMENT_FIELDS,
  canSeeDocuments,
  DOCUMENT_FIELDS,
  LEGACY_DOCUMENT_PERSON_FIELD,
  DOCUMENT_TYPE_FIELDS,
  KEEP_OFFLINE_FIELDS,
} from '../permissions/documents.js';
import { EVENT_FIELDS, EXCEPTION_FIELDS } from '../permissions/events.js';
import {
  APPOINTMENT_FIELDS,
  VACCINATION_FIELDS,
  MEDICATION_FIELDS,
  DOSE_FIELDS,
  canSeeEmergencyCard,
  canSeeHealth,
  canSeeHealthEvent,
  EMERGENCY_CARD_FIELDS,
  EXAM_FIELDS,
  MASKED_EVENT_FIELDS,
  maskedTitle,
  HEALTH_PROFESSIONAL_FIELDS,
  HEALTH_PROFILE_FIELDS,
} from '../permissions/health.js';
import type { HealthPerson } from '../permissions/health.js';
import { GROUP_FIELDS } from '../permissions/groups.js';
import { canSeeList, FAVORITE_FIELDS, ITEM_FIELDS, LIST_FIELDS } from '../permissions/lists.js';
import type { ListKind } from '../permissions/lists.js';
import { visiblePersonFields } from '../permissions/people.js';
import { ACK_FIELDS, canSeeReminder, REMINDER_FIELDS } from '../permissions/reminders.js';
import type { Audienced } from '../permissions/reminders.js';
import { TAG_FIELDS } from '../permissions/tags.js';
import { canSeeTask, COMPLETION_FIELDS, TASK_FIELDS, TASK_SOURCE_FIELDS } from '../permissions/tasks.js';
import type { Assignee } from '../permissions/tasks.js';
import { visibleUserFields } from '../permissions/users.js';
import { applyChange, lockSync } from './apply.js';
import type { Audience, EntityChange } from './apply.js';
import { SYNC_SELECT } from './read.js';
import type { SyncRow } from './read.js';
import { mineOf } from './tasks.js';

type PushRequest = components['schemas']['SyncPushRequest'];
type Change = components['schemas']['SyncChangeOut'];
type Result = components['schemas']['SyncResult'];
type Incoming = components['schemas']['SyncChangeIn'];

interface Options {
  db: Db;
  now: () => Date;
  contract: Contract;
}

const MAX_BATCH = 200;
const PAGE = 500;
/** Quanto tempo o servidor lembra um `change_id` aceito. */
const MEMORY = 30 * 24 * 60 * 60_000;
// 200 pessoas com as notas cheias passam do limite padrão de 1 MB.
const BODY_LIMIT = 4 * 1024 * 1024;

const number = { type: 'string', pattern: '^[0-9]{1,15}$' } as const;

export async function syncRoutes(app: FastifyInstance, { db, now, contract }: Options) {
  app.post<{ Body: PushRequest }>(
    '/sync/push',
    {
      bodyLimit: BODY_LIMIT,
      schema: {
        body: requestSchema(contract, '/sync/push', 'post'),
        response: { 200: responseSchema(contract, '/sync/push', 'post') },
      },
      preHandler: app.requireActor({ deviceOnly: true }),
    },
    async (request, reply) => {
      const { changes } = request.body;
      if (changes.length > MAX_BATCH) return reply.code(413).send({ error: 'too_large' });
      const { me, deviceId } = request.actor!;
      // Os campos de cada mudança são conferidos um a um: uma ruim não derruba o lote.
      const validFields = {
        person: request.compileValidationSchema(requestSchema(contract, '/people/{person_id}', 'patch')),
        group: request.compileValidationSchema(requestSchema(contract, '/groups/{group_id}', 'patch')),
        list: request.compileValidationSchema(requestSchema(contract, '/lists/{list_id}', 'patch')),
        list_item: request.compileValidationSchema(
          requestSchema(contract, '/lists/{list_id}/items/{item_id}', 'patch'),
        ),
        list_favorite: request.compileValidationSchema(
          requestSchema(contract, '/lists/{list_id}/favorites/{favorite_id}', 'patch'),
        ),
        task: request.compileValidationSchema(requestSchema(contract, '/tasks/{task_id}', 'patch')),
        task_completion: request.compileValidationSchema(requestSchema(contract, '/task-completions', 'post')),
        tag: request.compileValidationSchema(requestSchema(contract, '/tags/{tag_id}', 'patch')),
        event: request.compileValidationSchema(requestSchema(contract, '/events/{event_id}', 'patch')),
        event_exception: request.compileValidationSchema(
          requestSchema(contract, '/event-exceptions/{exception_id}', 'patch'),
        ),
        reminder: request.compileValidationSchema(requestSchema(contract, '/reminders/{reminder_id}', 'patch')),
        reminder_ack: request.compileValidationSchema(requestSchema(contract, '/reminder-acks', 'post')),
        document_type: request.compileValidationSchema(requestSchema(contract, '/document-types/{type_id}', 'patch')),
        document: request.compileValidationSchema(requestSchema(contract, '/documents/{document_id}', 'patch')),
        attachment: request.compileValidationSchema(requestSchema(contract, '/attachments/{attachment_id}', 'patch')),
        keep_offline: request.compileValidationSchema(requestSchema(contract, '/keep-offline', 'post')),
        emergency_card: request.compileValidationSchema(
          requestSchema(contract, '/people/{person_id}/emergency-card', 'patch'),
        ),
        health_profile: request.compileValidationSchema(
          requestSchema(contract, '/people/{person_id}/health-profile', 'patch'),
        ),
        health_professional: request.compileValidationSchema(
          requestSchema(contract, '/health-professionals/{professional_id}', 'patch'),
        ),
        appointment: request.compileValidationSchema(requestSchema(contract, '/appointments/{appointment_id}', 'patch')),
        exam: request.compileValidationSchema(requestSchema(contract, '/exams/{exam_id}', 'patch')),
        vaccination: request.compileValidationSchema(
          requestSchema(contract, '/vaccinations/{vaccination_id}', 'patch'),
        ),
        medication: request.compileValidationSchema(requestSchema(contract, '/medications/{medication_id}', 'patch')),
        dose: request.compileValidationSchema(requestSchema(contract, '/doses', 'post')),
      };

      // Quem vê cada mudança aceita, para o push.
      const audiences: Audience[] = [];
      const removed: string[] = [];
      const apply = (change: Change) =>
        transaction(db, async (client): Promise<Result> => {
          const id = change.change_id;
          // A fila vem antes da consulta: dois reenvios ao mesmo tempo não gravam duas vezes.
          await lockSync(client);
          const known = await client.query<{ user_id: string; result: Result }>(
            'select user_id, result from applied_change where change_id = $1',
            [id],
          );
          const before = known.rows[0];
          if (before) {
            return before.user_id === me.user_id
              ? before.result
              : { change_id: id, status: 'rejected', reason: 'invalid' };
          }
          const { entity } = change;
          // A cópia de usuário é só para ler: quem muda usuário é a rota própria.
          if (entity === 'user') return { change_id: id, status: 'rejected', reason: 'forbidden' };
          const fieldsOk =
            change.op === 'delete'
              ? Object.keys(change.fields).length === 0
              : validFields[entity](change.fields);
          if (!fieldsOk) return { change_id: id, status: 'rejected', reason: 'invalid' };

          const time = now();
          const outcome = await applyChange(
            client,
            { userId: me.user_id, role: me.role, deviceId },
            {
              entity,
              entityId: change.entity_id,
              op: change.op,
              fields: change.fields as EntityChange['fields'],
              baseVersions: change.base_versions,
            },
            time,
          );
          if (outcome.status === 'rejected') {
            return { change_id: id, status: 'rejected', reason: outcome.reason };
          }
          for (const conflict of outcome.conflicts) {
            // Sem valores: o log não guarda dado da família.
            request.log.info(
              { entity: change.entity, entity_id: change.entity_id, ...conflict },
              'conflito no sync',
            );
          }
          const result: Result = { change_id: id, status: 'accepted', versions: outcome.versions };
          await client.query(
            'insert into applied_change (change_id, user_id, device_id, result, at) values ($1, $2, $3, $4, $5)',
            [id, me.user_id, deviceId, JSON.stringify(result), time],
          );
          audiences.push(outcome.audience);
          removed.push(...outcome.removedBlobs);
          return result;
        });

      const results: Result[] = [];
      try {
        for (const change of changes) results.push(await apply(change));
      } finally {
        // Depois dos commits, para o pull de quem acordar já enxergar tudo, mesmo que o lote falhe
        // no meio. Reenvio não avisa de novo.
        if (audiences.length) app.notifier?.changed(deviceId, ...audiences);
        // Também depois dos commits. O que sobrar, a limpeza de hora em hora tira.
        await discardFiles(db, app.files, removed, request.log);
      }
      await db.query('delete from applied_change where at < $1', [new Date(now().getTime() - MEMORY)]);
      return { results };
    },
  );

  app.get<{ Querystring: { after: string; limit?: string } }>(
    '/sync/changes',
    {
      schema: {
        // Na URL tudo chega como texto, e o servidor não converte sozinho.
        querystring: {
          type: 'object',
          additionalProperties: false,
          required: ['after'],
          properties: { after: number, limit: number },
        },
        response: { 200: responseSchema(contract, '/sync/changes', 'get') },
      },
      preHandler: app.requireActor({ deviceOnly: true }),
    },
    async (request, reply) => {
      const after = Number(request.query.after);
      const limit = Number(request.query.limit ?? PAGE);
      if (limit < 1 || limit > PAGE) return reply.code(400).send({ error: 'invalid_request' });
      const { me } = request.actor!;
      const visible = {
        person: visiblePersonFields(me) as readonly string[],
        group: GROUP_FIELDS as readonly string[],
        user: visibleUserFields(me) as readonly string[],
        list: LIST_FIELDS as readonly string[],
        list_item: ITEM_FIELDS as readonly string[],
        list_favorite: FAVORITE_FIELDS as readonly string[],
        tag: TAG_FIELDS as readonly string[],
        task: [...TASK_FIELDS, ...TASK_SOURCE_FIELDS] as readonly string[],
        task_completion: COMPLETION_FIELDS as readonly string[],
        // Os três últimos são só de leitura: quem os grava é a casa.
        event: [...EVENT_FIELDS, 'health_person_id', 'source_kind', 'source_id'] as readonly string[],
        event_exception: EXCEPTION_FIELDS as readonly string[],
        reminder: REMINDER_FIELDS as readonly string[],
        reminder_ack: ACK_FIELDS as readonly string[],
        document_type: DOCUMENT_TYPE_FIELDS as readonly string[],
        document: DOCUMENT_FIELDS as readonly string[],
        attachment: ATTACHMENT_FIELDS as readonly string[],
        keep_offline: KEEP_OFFLINE_FIELDS as readonly string[],
        // `medications` é só de leitura: quem grava é a casa.
        emergency_card: [...EMERGENCY_CARD_FIELDS, 'medications'] as readonly string[],
        medication: MEDICATION_FIELDS as readonly string[],
        dose: DOSE_FIELDS as readonly string[],
        health_profile: HEALTH_PROFILE_FIELDS as readonly string[],
        health_professional: HEALTH_PROFESSIONAL_FIELDS as readonly string[],
        appointment: APPOINTMENT_FIELDS as readonly string[],
        exam: EXAM_FIELDS as readonly string[],
        // Os dois últimos são só de leitura: quem os grava é a casa.
        vaccination: [...VACCINATION_FIELDS, 'due_on', 'calendar_key'] as readonly string[],
      };

      // Um a mais só para saber se há outra página.
      const log = await db.query<{
        seq: string;
        entity: keyof typeof SYNC_SELECT;
        entity_id: string;
        op: string;
        fields: string[];
      }>('select seq, entity, entity_id, op, fields from change_log where seq > $1 order by seq limit $2', [
        after,
        limit + 1,
      ]);
      const entries = log.rows.slice(0, limit);
      const byId = new Map<string, SyncRow>();
      for (const entity of Object.keys(SYNC_SELECT) as (keyof typeof SYNC_SELECT)[]) {
        const ids = entries.filter((entry) => entry.entity === entity).map((entry) => entry.entity_id);
        if (!ids.length) continue;
        const { rows } = await db.query<SyncRow>(`${SYNC_SELECT[entity]} where id = any($1::uuid[])`, [ids]);
        for (const row of rows) byId.set(`${entity}:${row.id}`, row);
      }

      const mine = me.role === 'child' ? await mineOf(db, me.user_id) : null;
      // Quem vê a saúde de quem: carregado uma vez por página, só se ela traz perfil ou profissional.
      const healthEntity = (name: string) =>
        name === 'health_profile' || name === 'health_professional' || name === 'appointment' || name === 'exam' || name === 'vaccination' || name === 'medication' || name === 'dose';
      const people = new Map<string, HealthPerson & { name: string; nickname: string | null }>();
      const healthRow = (entry: { entity: string; entity_id: string }) => {
        const row = byId.get(`${entry.entity}:${entry.entity_id}`) as
          | (SyncRow & { health_person_id?: string | null; health_owner_person_id?: string | null })
          | undefined;
        return Boolean(row?.health_person_id || row?.health_owner_person_id);
      };
      const reminds = (name: string) => name === 'reminder' || name === 'reminder_ack';
      if (entries.some((entry) => healthEntity(entry.entity) || reminds(entry.entity) || healthRow(entry))) {
        const rows = await db.query<HealthPerson & { name: string; nickname: string | null }>(
          'select id, guardian_user_ids, name, nickname from person',
        );
        for (const person of rows.rows) people.set(person.id, person);
      }
      const seesHealthOf = (personId: string) => {
        const person = people.get(personId);
        return Boolean(person) && me.role !== 'child' && canSeeHealth(me, person!);
      };
      // O lembrete de remédio e as marcas vão também a quem vê a saúde da pessoa (docs/05-sync.md).
      const reaches = (reminder: SyncRow & Audienced) => {
        const { origin, subject_person_id: personId } = reminder as SyncRow &
          Audienced & { origin?: string; subject_person_id?: string | null };
        return canSeeReminder(me.user_id, reminder) || (origin === 'medication' && !!personId && seesHealthOf(personId));
      };
      const revoked = (base: { seq: number; entity: string; entity_id: string }) =>
        [{ ...base, op: 'revoke', fields: {}, versions: {} }] as Incoming[];
      const changes = entries.flatMap((entry): Incoming[] => {
        const row = byId.get(`${entry.entity}:${entry.entity_id}`)!;
        const base = { seq: Number(entry.seq), entity: entry.entity, entity_id: row.id };
        // Nem a marca de exclusão do que não se pode ver. O cursor avança assim mesmo.
        const { kind, list_kind: listKind } = row as SyncRow & { kind?: ListKind; list_kind?: ListKind };
        const ofList = entry.entity === 'list' ? kind : listKind;
        if (ofList && !canSeeList(me, ofList)) return [];
        const ofDocuments = ['document', 'document_type', 'attachment', 'keep_offline'].includes(entry.entity);
        if (ofDocuments && !canSeeDocuments(me)) return [];
        // A marca de manter offline é só de quem a fez, inclusive a exclusão (ADR 0040).
        if (entry.entity === 'keep_offline' && (row as SyncRow & { user_id: string }).user_id !== me.user_id) return [];
        // Fora os lembretes, `grant` só existe para o celular de criança.
        const reminding =
          entry.entity === 'reminder' ||
          entry.entity === 'reminder_ack' ||
          healthEntity(entry.entity) ||
          entry.entity === 'emergency_card';
        // `grant` de evento, de anexo e de tarefa com aviso é só da saúde: refaz o que cada celular vê.
        const ofTask = entry.entity === 'task' ? (row as SyncRow & { health_person_id?: string | null }).health_person_id : null;
        const regranting = entry.entity === 'event' || entry.entity === 'attachment' || Boolean(ofTask);
        if (entry.op === 'grant' && !mine && !reminding && !regranting) return [];
        let entryFields = entry.fields;
        // A ficha vai a todos os adultos, nunca à criança. Perfil e profissional, só a quem vê a
        // saúde da pessoa (a marca de exclusão não leva conteúdo e vai a todo adulto).
        if (entry.entity === 'emergency_card' && !canSeeEmergencyCard(me)) {
          // Quem virou criança apaga o que tinha; o resto da criança não recebe nada.
          return entry.op === 'grant' ? [{ ...base, op: 'revoke', fields: {}, versions: {} }] : [];
        }
        if (entry.entity === 'emergency_card' && entry.op === 'grant' && !row.deleted_at) {
          entryFields = [...EMERGENCY_CARD_FIELDS, 'medications'].filter((field) => row.versions[field] !== undefined);
        }
        let healthPeopleSeen: string[] | null = null;
        if (healthEntity(entry.entity)) {
          if (me.role === 'child') {
            return entry.op === 'grant' ? revoked(base) : [];
          }
          if (!row.deleted_at) {
            const ofRow = row as SyncRow & { person_id?: string; person_ids?: string[] };
            const owners = entry.entity === 'health_professional' ? ofRow.person_ids! : [ofRow.person_id!];
            healthPeopleSeen = owners.filter(seesHealthOf);
            const moved =
              entry.op === 'grant' || (entry.entity === 'health_professional' && entry.fields.includes('person_ids'));
            if (!healthPeopleSeen.length) return moved ? revoked(base) : [];
            // O que passa a ser visto chega inteiro.
            if (moved) {
              const all = (
                entry.entity === 'health_profile'
                  ? HEALTH_PROFILE_FIELDS
                  : entry.entity === 'appointment'
                    ? APPOINTMENT_FIELDS
                    : entry.entity === 'exam'
                      ? EXAM_FIELDS
                      : entry.entity === 'vaccination'
                        ? [...VACCINATION_FIELDS, 'due_on', 'calendar_key']
                        : entry.entity === 'medication'
                          ? MEDICATION_FIELDS
                          : entry.entity === 'dose'
                            ? DOSE_FIELDS
                            : HEALTH_PROFESSIONAL_FIELDS
              ) as readonly string[];
              entryFields = all.filter((field) => row.versions[field] !== undefined);
            }
          }
        }
        // O anexo de uma consulta ou exame segue a saúde da pessoa; a marca de exclusão vai aos adultos.
        const healthFile = (row as SyncRow & { health_owner_person_id?: string | null }).health_owner_person_id;
        if (entry.entity === 'attachment' && healthFile && !row.deleted_at) {
          if (!seesHealthOf(healthFile)) return entry.op === 'grant' ? revoked(base) : [];
          if (entry.op === 'grant') entryFields = ATTACHMENT_FIELDS.filter((field) => row.versions[field] !== undefined);
        }
        // Evento de saúde: quem não vê a saúde da pessoa recebe só quando e de quem (docs/05-sync.md).
        let maskedFor: (HealthPerson & { name: string; nickname: string | null }) | null = null;
        const ofHealth = (row as SyncRow & { health_person_id?: string | null }).health_person_id;
        if (entry.entity === 'event' && ofHealth && !row.deleted_at) {
          const person = people.get(ofHealth);
          if (person && !canSeeHealthEvent(me, person)) {
            maskedFor = person;
            const regranted = entry.op === 'grant';
            if (!regranted && !entry.fields.some((field) => (MASKED_EVENT_FIELDS as readonly string[]).includes(field))) {
              return [];
            }
            entryFields = regranted
              ? [...EVENT_FIELDS, 'health_person_id', 'source_kind', 'source_id']
              : entry.fields.filter((field) => (MASKED_EVENT_FIELDS as readonly string[]).includes(field));
          } else if (entry.op === 'grant') {
            entryFields = [...EVENT_FIELDS, 'health_person_id', 'source_kind', 'source_id'].filter(
              (field) => row.versions[field] !== undefined,
            );
          }
        }
        // Lembrete é de quem criou e dos avisados, adulto ou não. Quem deixa de ver o apaga.
        if (entry.entity === 'reminder' && !row.deleted_at) {
          const moved = entry.op === 'grant' || entry.fields.includes('recipient_user_ids');
          if (!reaches(row as SyncRow & Audienced)) {
            return moved ? [{ ...base, op: 'revoke', fields: {}, versions: {} }] : [];
          }
          if (moved) entryFields = REMINDER_FIELDS.filter((field) => row.versions[field] !== undefined);
        }
        if (entry.entity === 'reminder_ack' && !row.deleted_at) {
          const ack = row as SyncRow & Audienced & { action: string; user_id: string };
          if (!reaches(ack)) return [];
          if (ack.action === 'dismissed' && ack.user_id !== me.user_id) return [];
          if (entry.op === 'grant') entryFields = ACK_FIELDS.filter((field) => row.versions[field] !== undefined);
        }
        // A marca de exclusão de tarefa vai sempre: a criança pode ter visto a tarefa antes, e a
        // marca não leva conteúdo.
        if (entry.entity === 'task' && mine && !row.deleted_at) {
          const moved = entry.op === 'grant' || entry.fields.some((field) => field.startsWith('assignee_'));
          if (!canSeeTask(me, row as SyncRow & Assignee, mine)) {
            return moved ? [{ ...base, op: 'revoke', fields: {}, versions: {} }] : [];
          }
          // A tarefa que passa a ser dela chega inteira.
          if (moved) entryFields = TASK_FIELDS.filter((field) => row.versions[field] !== undefined);
        }
        // O link com o aviso de saúde só vai a quem vê a saúde da pessoa (docs/02-permissoes.md). No
        // `grant` a tarefa chega inteira, e o que não se vê vai como `null` para o celular apagar.
        const hiddenSource = Boolean(ofTask) && !seesHealthOf(ofTask!);
        const isSource = (field: string) => (TASK_SOURCE_FIELDS as readonly string[]).includes(field);
        if (ofTask && !row.deleted_at && entry.op === 'grant') {
          entryFields = [...TASK_FIELDS, ...TASK_SOURCE_FIELDS].filter((field) => row.versions[field] !== undefined);
        } else if (hiddenSource) {
          entryFields = entryFields.filter((field) => !isSource(field));
        }
        // A conclusão segue a tarefa: sem ver a tarefa, não recebe. Quem perde a tarefa apaga as
        // conclusões junto; a marca de exclusão vai sempre.
        if (entry.entity === 'task_completion' && mine && !row.deleted_at) {
          if (!canSeeTask(me, row as SyncRow & Assignee, mine)) return [];
          if (entry.op === 'grant') entryFields = COMPLETION_FIELDS.filter((field) => row.versions[field] !== undefined);
        }
        if (row.deleted_at) {
          const deletedAt = row.deleted_at.toISOString();
          return [{ ...base, op: 'delete', fields: {}, versions: {}, deleted_at: deletedAt }];
        }
        const maskedHidden = (field: string) =>
          maskedFor !== null && !(MASKED_EVENT_FIELDS as readonly string[]).includes(field);
        const seen = (field: string) =>
          visible[entry.entity].includes(field) && !maskedHidden(field) && !(hiddenSource && isSource(field));
        // De usuário, o campo escondido vai como `null`: quem deixou de ser admin apaga a cópia.
        // O evento mascarado leva o que esconde como vazio, para o celular apagar o que já tinha.
        const names =
          entry.entity === 'user' || maskedFor || (ofTask && entry.op === 'grant') ? entryFields : entryFields.filter(seen);
        if (!names.length) return [];
        const source = row as unknown as Record<string, unknown>;
        const fields = Object.fromEntries(names.map((field) => [field, seen(field) ? source[field] : null]));
        const versions = Object.fromEntries(names.map((field) => [field, row.versions[field] ?? 0]));
        if (maskedFor) {
          fields.title = maskedTitle(maskedFor);
          for (const field of ['tag_ids', 'group_ids']) if (field in fields) fields[field] = [];
        }
        // Mudar o que se vê (completo, mascarado, o nome da pessoa) tem de vencer a versão que o celular
        // já tem: a do `grant` serve de versão de tudo o que vai.
        if (((maskedFor || ofHealth) && entry.entity === 'event' && entry.op === 'grant') || (ofTask && entry.op === 'grant')) {
          for (const field of names) versions[field] = Math.max(versions[field]!, Number(entry.seq));
        }
        // O profissional chega só com as pessoas que este celular vê (ADR 0041).
        if (healthPeopleSeen && entry.entity === 'health_professional' && 'person_ids' in fields) {
          fields.person_ids = healthPeopleSeen;
        }
        // Compatibilidade com o app até a versão 250, que só entende `person_id` (a primeira pessoa).
        if (entry.entity === 'document' && Array.isArray(fields.person_ids)) {
          fields[LEGACY_DOCUMENT_PERSON_FIELD] = fields.person_ids[0] ?? null;
          versions[LEGACY_DOCUMENT_PERSON_FIELD] = versions.person_ids!;
        }
        // Quem criou o lembrete nunca muda; a versão 1 faz o celular guardar uma vez.
        const creator = entry.entity === 'reminder' ? (row as SyncRow & Audienced).created_by : null;
        if (creator) {
          fields.created_by = creator;
          versions.created_by = 1;
        }
        return [{ ...base, op: 'upsert', fields, versions } as Incoming];
      });

      return {
        changes,
        next_cursor: entries.length ? Number(entries.at(-1)!.seq) : after,
        has_more: log.rows.length > limit,
        server_time: now().toISOString(),
      };
    },
  );
}
