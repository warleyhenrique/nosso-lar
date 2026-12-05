import type pg from 'pg';
import type { Me } from '../auth/session.js';
import { canCreateOrEditPerson, canDeletePerson, PERSON_FIELDS } from '../permissions/people.js';
import type { PersonField } from '../permissions/people.js';

// Número qualquer, diferente do usado nas migrações.
const SYNC_LOCK = 727_002;

/**
 * Quem grava no registro de mudanças entra em fila até o fim da transação. Assim a ordem do
 * `seq` é a ordem em que as mudanças ficam visíveis, e um pull nunca pula uma.
 */
export async function lockSync(client: pg.PoolClient): Promise<void> {
  await client.query('select pg_advisory_xact_lock($1)', [SYNC_LOCK]);
}

export interface Writer {
  /** Nulo só no CLI, que age como admin. */
  userId: string | null;
  role: Me['role'];
  /** Nulo na web e no CLI. */
  deviceId: string | null;
}

export interface PersonChange {
  entityId: string;
  op: 'upsert' | 'delete';
  /** Já conferido contra o esquema `PersonFields` do contrato. */
  fields: Partial<Record<PersonField, string | boolean | null>>;
  baseVersions?: Record<string, unknown>;
}

export type Rejection = 'invalid' | 'forbidden' | 'deleted';

export type ApplyResult =
  | {
      status: 'accepted';
      versions: Record<string, number>;
      /** Campos que alguém mudou depois da versão que o celular conhecia. Só para o log. */
      conflicts: { field: string; base: number; current: number }[];
    }
  | { status: 'rejected'; reason: Rejection };

const rejected = (reason: Rejection): ApplyResult => ({ status: 'rejected', reason });

async function record(
  client: pg.PoolClient,
  writer: Writer,
  entityId: string,
  op: 'upsert' | 'delete',
  fields: string[],
  now: Date,
): Promise<number> {
  const { rows } = await client.query<{ seq: string }>(
    `insert into change_log (entity, entity_id, op, fields, user_id, device_id, at)
     values ('person', $1, $2, $3, $4, $5, $6) returning seq`,
    [entityId, op, fields, writer.userId, writer.deviceId, now],
  );
  // O pg devolve bigint como texto.
  return Number(rows[0]!.seq);
}

/** O único caminho de gravação de pessoa. Chamar dentro de uma transação. */
export async function applyPersonChange(
  client: pg.PoolClient,
  writer: Writer,
  { entityId, op, fields, baseVersions = {} }: PersonChange,
  now: Date,
): Promise<ApplyResult> {
  await lockSync(client);
  const allowed = op === 'delete' ? canDeletePerson(writer) : canCreateOrEditPerson(writer);
  if (!allowed) return rejected('forbidden');

  const { rows } = await client.query<{ versions: Record<string, number>; deleted_at: Date | null }>(
    'select versions, deleted_at from person where id = $1 for update',
    [entityId],
  );
  const person = rows[0];
  if (person?.deleted_at) return rejected('deleted');

  if (op === 'delete') {
    if (!person) return rejected('invalid');
    const user = await client.query('select 1 from "user" where person_id = $1 and active', [entityId]);
    if (user.rowCount) return rejected('invalid');
    await record(client, writer, entityId, 'delete', [], now);
    // Fica só a marca: o conteúdo é apagado de verdade (ADR 0028).
    await client.query(
      `update person set name = '', nickname = null, birth_date = null, kinship = null, phone = null,
         color = null, notes = null, versions = '{}', deleted_at = $2, deleted_by = $3, updated_at = $2
       where id = $1`,
      [entityId, now, writer.userId],
    );
    return { status: 'accepted', versions: {}, conflicts: [] };
  }

  const values: PersonChange['fields'] = { ...fields };
  if (!person) values.lives_here ??= true;
  // Os nomes das colunas vêm sempre desta lista, nunca do que o cliente mandou.
  const changed = PERSON_FIELDS.filter((field) => values[field] !== undefined);
  if (!changed.length || values.name === null || values.lives_here === null) return rejected('invalid');
  if (!person && !values.name) return rejected('invalid');

  // O Postgres não guarda o caractere nulo: seria um erro 500 que trava a fila do celular.
  if (changed.some((field) => String(values[field]).includes('\0'))) return rejected('invalid');

  const conflicts = changed.flatMap((field) => {
    const base = Number(baseVersions[field] ?? 0);
    const current = person?.versions[field] ?? 0;
    return base < current ? [{ field, base, current }] : [];
  });

  const seq = await record(client, writer, entityId, 'upsert', changed, now);
  const versions = Object.fromEntries(changed.map((field) => [field, seq]));

  if (person) {
    const sets = changed.map((field, i) => `${field} = $${i + 4}`).join(', ');
    await client.query(
      `update person set ${sets}, versions = versions || $2::jsonb, updated_at = $3 where id = $1`,
      [entityId, JSON.stringify(versions), now, ...changed.map((field) => values[field])],
    );
  } else {
    const holes = changed.map((_, i) => `$${i + 5}`).join(', ');
    await client.query(
      `insert into person (id, versions, created_at, updated_at, created_by, ${changed.join(', ')})
       values ($1, $2::jsonb, $3, $3, $4, ${holes})`,
      [entityId, JSON.stringify(versions), now, writer.userId, ...changed.map((field) => values[field])],
    );
  }
  // Só a versão do que veio de fora: um padrão preenchido aqui ainda tem de chegar pelo pull.
  const sent = Object.fromEntries(Object.entries(versions).filter(([field]) => field in fields));
  return { status: 'accepted', versions: sent, conflicts };
}
