import type { FastifyInstance } from 'fastify';
import { requestSchema, responseSchema } from '../../contract.js';
import type { Contract } from '../../contract.js';
import type { Db } from '../../db/pool.js';
import { canSeeList } from '../../permissions/lists.js';
import type { ListKind } from '../../permissions/lists.js';
import { canSeeReminder } from '../../permissions/reminders.js';
import { PER_KIND, personSearchFields, searchableKinds } from '../../permissions/search.js';
import type { SearchKind } from '../../permissions/search.js';
import { canSeeTask } from '../../permissions/tasks.js';
import { mineOf } from '../../sync/tasks.js';

interface Options {
  db: Db;
  now: () => Date;
  contract: Contract;
}

interface Result {
  kind: SearchKind;
  id: string;
  title: string;
  detail?: string;
  date?: string;
  list_id?: string;
  recurrence?: unknown;
}

/** Só o que cada módulo seleciona; o resto fica ausente. */
interface Row {
  id: string;
  title: string;
  detail?: string | null;
  date?: string | null;
  list_id?: string | null;
  recurrence?: unknown;
  // Só o que o filtro de permissão precisa.
  list_kind?: ListKind;
  assignee_person_id?: string | null;
  assignee_group_id?: string | null;
  created_by?: string | null;
  recipient_user_ids?: string[];
}

const MAX_WORDS = 5;

/**
 * Busca em tudo (docs/modulos/busca.md). Cada módulo casa só com os campos que quem pede vê, e o
 * resultado passa pelas mesmas funções de permissão da listagem do módulo. É POST para o termo
 * ficar no corpo e nunca no log.
 */
export async function searchRoutes(app: FastifyInstance, { db, contract }: Options) {
  app.post<{ Body: { q: string } }>(
    '/search',
    {
      schema: {
        body: requestSchema(contract, '/search', 'post'),
        response: { 200: responseSchema(contract, '/search', 'post') },
      },
      preHandler: app.requireActor(),
      attachValidation: true,
    },
    async (request, reply) => {
      if (request.validationError) return reply.code(400).send({ error: 'invalid_request' });
      const { me } = request.actor!;

      // O Postgres não guarda NUL em texto.
      if (request.body.q.includes('\u0000')) return reply.code(400).send({ error: 'invalid_request' });
      // A mesma normalização do banco (sem acento, caixa nem espaços repetidos) dos dois lados.
      const { rows: normalized } = await db.query<{ key: string }>('select btrim(tag_key($1)) as key', [
        request.body.q.trim(),
      ]);
      const key = normalized[0]!.key;
      const words = [...new Set(key.split(' ').filter(Boolean))].slice(0, MAX_WORDS);
      if (key.length < 2) return reply.code(400).send({ error: 'invalid_request' });

      /** Todas as palavras têm de aparecer no texto. Os parâmetros: $1 o termo inteiro, depois as palavras. */
      const params = [key, ...words];
      const matches = (haystack: string) =>
        words.map((_, index) => `strpos(tag_key(${haystack}), $${index + 2}) > 0`).join(' and ');
      const rank = (title: string) =>
        `case when starts_with(tag_key(${title}), $1) then 0
              when strpos(tag_key(${title}), ' ' || $1) > 0 then 1
              when strpos(tag_key(${title}), $1) > 0 then 2 else 3 end`;
      const run = async (title: string, haystack: string, select: string, from: string, where = 'true') => {
        const { rows } = await db.query<Row>(
          `select ${select}, ${rank(title)} as rank
             from ${from}
            where ${where} and ${matches(haystack)}
            order by rank, tag_key(${title}), 1`,
          params,
        );
        return rows;
      };
      const cut = (rows: Row[], kind: SearchKind, keep: (row: Row) => boolean = () => true): Result[] =>
        rows
          .filter(keep)
          .slice(0, PER_KIND)
          .map((row) => ({
            kind,
            id: row.id,
            title: row.title,
            ...(row.detail != null && { detail: row.detail }),
            ...(row.date != null && { date: row.date }),
            ...(row.list_id != null && { list_id: row.list_id }),
            ...(kind === 'event' && row.recurrence != null && { recurrence: row.recurrence }),
          }));

      const kinds = searchableKinds(me);
      const out: Result[] = [];

      if (kinds.includes('event')) {
        // Evento de saúde: quem não vê a saúde da pessoa busca e recebe só "Compromisso · [nome]".
        const uuid = (value: string | null | undefined) =>
          value && /^[0-9a-f-]{36}$/i.test(value) ? value : '00000000-0000-0000-0000-000000000000';
        const seen = `(e.health_person_id is null or hp.id = '${uuid(me.person_id)}'::uuid
          or '${uuid(me.user_id)}'::uuid = any(hp.guardian_user_ids))`;
        const title = `case when ${seen} then e.title else 'Compromisso · ' || coalesce(nullif(hp.nickname, ''), hp.name) end`;
        const rows = await run(
          title,
          `case when ${seen} then concat_ws(' ', e.title, e.location, e.notes) else ${title} end`,
          `e.id, ${title} as title, to_char(coalesce(e.start_date, (e.starts_at at time zone e.timezone)::date), 'YYYY-MM-DD') as date,
           e.recurrence`,
          'event e left join person hp on hp.id = e.health_person_id',
          'e.deleted_at is null',
        );
        out.push(...cut(rows, 'event'));
      }

      if (kinds.includes('list')) {
        const rows = await run(
          'l.name',
          'l.name',
          `l.id, l.name as title, case when l.archived then 'Arquivada' end as detail, l.kind as list_kind`,
          'list l',
          'l.deleted_at is null',
        );
        out.push(...cut(rows, 'list', (row) => canSeeList(me, row.list_kind!)));
      }

      if (kinds.includes('list_item')) {
        const rows = await run(
          'i.text',
          'i.text',
          `i.id, i.text as title, 'em ' || l.name as detail, l.id as list_id, l.kind as list_kind`,
          'list_item i join list l on l.id = i.list_id and l.deleted_at is null',
          'i.deleted_at is null',
        );
        out.push(...cut(rows, 'list_item', (row) => canSeeList(me, row.list_kind!)));
      }

      if (kinds.includes('task')) {
        const mine = me.role === 'child' ? await mineOf(db, me.user_id) : null;
        const rows = await run(
          't.title',
          `concat_ws(' ', t.title, t.notes)`,
          `t.id, t.title, to_char(t.due_date, 'YYYY-MM-DD') as date, t.assignee_person_id, t.assignee_group_id`,
          'task t',
          't.deleted_at is null',
        );
        out.push(
          ...cut(
            rows,
            'task',
            (row) =>
              !mine ||
              canSeeTask(
                me,
                {
                  assignee_person_id: row.assignee_person_id ?? null,
                  assignee_group_id: row.assignee_group_id ?? null,
                },
                mine,
              ),
          ),
        );
      }

      if (kinds.includes('reminder')) {
        const rows = await run(
          'r.title',
          'r.title',
          `r.id, r.title, to_char(coalesce(r.start_date, (r.fires_at at time zone r.timezone)::date), 'YYYY-MM-DD') as date,
           r.created_by, r.recipient_user_ids`,
          'reminder r',
          'r.deleted_at is null and r.title is not null',
        );
        out.push(
          ...cut(rows, 'reminder', (row) =>
            canSeeReminder(me.user_id, {
              created_by: row.created_by ?? null,
              recipient_user_ids: row.recipient_user_ids ?? [],
            }),
          ),
        );
      }

      if (kinds.includes('person')) {
        const fields = personSearchFields(me);
        const adult = fields.includes('kinship');
        const rows = await run(
          'p.name',
          `concat_ws(' ', ${fields.map((field) => `p.${field}`).join(', ')})`,
          `p.id, p.name as title, ${adult ? 'p.kinship' : 'null::text'} as detail`,
          'person p',
          'p.deleted_at is null',
        );
        out.push(...cut(rows, 'person'));
      }

      if (kinds.includes('document')) {
        const rows = await run(
          'coalesce(d.title, dt.name)',
          `concat_ws(' ', d.title, dt.name, p.names)`,
          `d.id, coalesce(d.title, dt.name) as title, dt.name as type_name, p.shown,
           to_char(d.expires_on, 'YYYY-MM-DD') as date`,
          `document d join document_type dt on dt.id = d.type_id
           cross join lateral (select coalesce(string_agg(pe.name, ' '), '') as names,
               coalesce(array_agg(pe.name order by u.ord), '{}') as shown
             from unnest(d.person_ids) with ordinality u(pid, ord) join person pe on pe.id = u.pid) p`,
          'd.deleted_at is null',
        );
        // "CNH · Ana e Bruno": os nomes na ordem do documento.
        out.push(
          ...cut(
            rows.map((row) => {
              const shown = (row as unknown as { shown: string[] }).shown;
              const names =
                shown.length > 1 ? `${shown.slice(0, -1).join(', ')} e ${shown.at(-1)}` : (shown[0] ?? '');
              return { ...row, detail: `${(row as unknown as { type_name: string }).type_name} · ${names}` };
            }),
            'document',
          ),
        );
      }

      return out;
    },
  );
}
