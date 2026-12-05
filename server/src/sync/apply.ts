import type pg from 'pg';
import type { Me } from '../auth/session.js';
import { canWriteGroup, GROUP_FIELDS } from '../permissions/groups.js';
import { canCreateOrEditPerson, canDeletePerson, canEditGuardians, PERSON_FIELDS } from '../permissions/people.js';
import type { PersonField } from '../permissions/people.js';
import { USER_FIELDS } from '../permissions/users.js';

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

type Value = string | boolean | string[] | null;
type Values = Record<string, Value | undefined>;

/** O que se grava por sync ou pela web. Usuário não está aqui: só muda por rota própria. */
export type EntityName = 'person' | 'group';

export interface EntityChange {
  entity: EntityName;
  entityId: string;
  op: 'upsert' | 'delete';
  /** Já conferido contra o esquema `PersonFields` ou `GroupFields` do contrato. */
  fields: Values;
  baseVersions?: Record<string, unknown>;
}

export interface PersonChange {
  entityId: string;
  op: 'upsert' | 'delete';
  fields: Partial<Record<PersonField, Value>>;
  baseVersions?: Record<string, unknown>;
}

export type Rejection = 'invalid' | 'forbidden' | 'deleted';

export type ApplyResult =
  | {
      status: 'accepted';
      versions: Record<string, number>;
      /** Campos que alguém mudou depois da versão que o celular conhecia. Só para o log. */
      conflicts: { field: string; base: number; current: number }[];
      /** Blobs que ficaram sem uso: apagar do disco depois do commit (`discardFiles`). */
      removedBlobs: string[];
    }
  | { status: 'rejected'; reason: Rejection };

const rejected = (reason: Rejection): ApplyResult => ({ status: 'rejected', reason });

interface Spec {
  /** Já entre aspas quando o nome é reservado. */
  table: string;
  fields: readonly string[];
  canWrite(writer: Writer, values: Values): boolean;
  canDelete(writer: Writer): boolean;
  /** Campos que não podem ser apagados com `null`. */
  required: readonly string[];
  defaults(values: Values): void;
  /** Tira o que deixou de existir enquanto a mudança esperava. Devolve os campos ajustados. */
  prune(client: pg.PoolClient, values: Values): Promise<string[]>;
  /** Regras que dependem do banco. `false` recusa a mudança como `invalid`. */
  check(client: pg.PoolClient, entityId: string, values: Values): Promise<boolean>;
  canBeDeleted(client: pg.PoolClient, entityId: string): Promise<boolean>;
  /** O `set` que apaga o conteúdo de verdade e deixa só a marca (ADR 0028). */
  blank: string;
  afterDelete(client: pg.PoolClient, writer: Writer, entityId: string, now: Date): Promise<void>;
}

/** Todos os ids existem e batem com a condição. Sem repetidos, mesmo mudando maiúsculas. */
async function allMatch(client: pg.PoolClient, sql: string, ids: string[], ...rest: string[]) {
  if (new Set(ids.map((id) => id.toLowerCase())).size !== ids.length) return false;
  const { rowCount } = await client.query(sql, [ids, ...rest]);
  return rowCount === ids.length;
}

const SPECS: Record<EntityName, Spec> = {
  person: {
    table: 'person',
    fields: PERSON_FIELDS,
    canWrite: (writer, values) =>
      canCreateOrEditPerson(writer) && (values.guardian_user_ids === undefined || canEditGuardians(writer)),
    canDelete: canDeletePerson,
    required: ['name', 'lives_here', 'guardian_user_ids'],
    defaults: (values) => {
      values.lives_here ??= true;
    },
    prune: async () => [],
    // Quem entra como responsável é um usuário adulto ativo, e ninguém responde por si mesmo.
    // Quem já era continua valendo, mesmo desativado, para a lista poder ser editada.
    check: async (client, entityId, values) => {
      // A foto tem de já estar na casa e servir de foto de perfil (ADR 0037).
      if (typeof values.photo_sha256 === 'string') {
        const photo = await client.query(
          'select 1 from blob where sha256 = $1 and width = height and width <= 512 and not has_metadata',
          [values.photo_sha256],
        );
        if (!photo.rowCount) return false;
      }
      const ids = values.guardian_user_ids as string[] | undefined;
      if (!ids) return true;
      if (new Set(ids.map((id) => id.toLowerCase())).size !== ids.length) return false;
      const { rows } = await client.query<{ guardian_user_ids: string[] }>(
        'select guardian_user_ids from person where id = $1',
        [entityId],
      );
      const kept = new Set(rows[0]?.guardian_user_ids);
      return allMatch(
        client,
        `select 1 from "user" where id = any($1::uuid[]) and active and role in ('admin', 'member')
         and person_id <> $2`,
        ids.filter((id) => !kept.has(id.toLowerCase())),
        entityId,
      );
    },
    canBeDeleted: async (client, entityId) => {
      const user = await client.query('select 1 from "user" where person_id = $1 and active', [entityId]);
      return !user.rowCount;
    },
    blank: `name = '', nickname = null, birth_date = null, kinship = null, phone = null, color = null,
      notes = null, guardian_user_ids = '{}', photo_sha256 = null`,
    // A pessoa sai dos grupos, e cada grupo mudado chega aos celulares.
    afterDelete: async (client, writer, entityId, now) => {
      const { rows } = await client.query<{ id: string }>(
        'select id from "group" where $1::uuid = any(member_person_ids) and deleted_at is null order by id',
        [entityId],
      );
      for (const { id } of rows) {
        const seq = await record(client, writer, 'group', id, 'upsert', ['member_person_ids'], now);
        await client.query(
          `update "group" set member_person_ids = array_remove(member_person_ids, $2::uuid),
             versions = versions || jsonb_build_object('member_person_ids', $3::bigint), updated_at = $4
           where id = $1`,
          [id, entityId, seq, now],
        );
      }
    },
  },
  group: {
    table: '"group"',
    fields: GROUP_FIELDS,
    canWrite: canWriteGroup,
    canDelete: canWriteGroup,
    required: ['name', 'member_person_ids'],
    defaults: () => {},
    // Uma pessoa apagada em outro lugar sai da lista, e o resto da mudança vale.
    prune: async (client, values) => {
      const ids = values.member_person_ids as string[] | undefined;
      if (!ids) return [];
      const { rows } = await client.query<{ id: string }>(
        'select id from person where id = any($1::uuid[]) and deleted_at is not null',
        [ids],
      );
      if (!rows.length) return [];
      const gone = new Set(rows.map((row) => row.id));
      values.member_person_ids = ids.filter((id) => !gone.has(id.toLowerCase()));
      return ['member_person_ids'];
    },
    check: async (client, _entityId, values) => {
      const ids = values.member_person_ids as string[] | undefined;
      if (!ids) return true;
      return allMatch(client, 'select 1 from person where id = any($1::uuid[]) and deleted_at is null', ids);
    },
    canBeDeleted: async () => true,
    blank: `name = '', color = null, member_person_ids = '{}'`,
    afterDelete: async () => {},
  },
};

/** Tira o registro do blob que ninguém mais usa. Chamar com `lockSync`. */
async function release(client: pg.PoolClient, sha256: string | null | undefined): Promise<string[]> {
  if (!sha256) return [];
  const { rowCount } = await client.query(
    'delete from blob where sha256 = $1 and not exists (select 1 from person where photo_sha256 = $1)',
    [sha256],
  );
  return rowCount ? [sha256] : [];
}

async function record(
  client: pg.PoolClient,
  writer: Pick<Writer, 'userId' | 'deviceId'>,
  entity: EntityName | 'user',
  entityId: string,
  op: 'upsert' | 'delete',
  fields: string[],
  now: Date,
): Promise<number> {
  const { rows } = await client.query<{ seq: string }>(
    `insert into change_log (entity, entity_id, op, fields, user_id, device_id, at)
     values ($1, $2, $3, $4, $5, $6, $7) returning seq`,
    [entity, entityId, op, fields, writer.userId, writer.deviceId, now],
  );
  // O pg devolve bigint como texto.
  return Number(rows[0]!.seq);
}

/** Registra um usuário criado ou mudado, para a cópia dele chegar aos celulares. */
export async function recordUser(
  client: pg.PoolClient,
  userId: string,
  now: Date,
  fields: readonly string[] = USER_FIELDS,
): Promise<void> {
  await lockSync(client);
  const seq = await record(client, { userId: null, deviceId: null }, 'user', userId, 'upsert', [...fields], now);
  const versions = Object.fromEntries(fields.map((field) => [field, seq]));
  await client.query('update "user" set versions = versions || $2::jsonb where id = $1', [
    userId,
    JSON.stringify(versions),
  ]);
}

/** O único caminho de gravação de pessoa e de grupo. Chamar dentro de uma transação. */
export async function applyChange(
  client: pg.PoolClient,
  writer: Writer,
  { entity, entityId, op, fields, baseVersions = {} }: EntityChange,
  now: Date,
): Promise<ApplyResult> {
  await lockSync(client);
  const spec = SPECS[entity];
  const allowed = op === 'delete' ? spec.canDelete(writer) : spec.canWrite(writer, fields);
  if (!allowed) return rejected('forbidden');

  const { rows } = await client.query<{ versions: Record<string, number>; deleted_at: Date | null }>(
    `select versions, deleted_at from ${spec.table} where id = $1 for update`,
    [entityId],
  );
  const row = rows[0];
  if (row?.deleted_at) return rejected('deleted');
  // A foto de antes, para sair do disco se esta mudança a deixar sem uso.
  const photo =
    entity === 'person' && row
      ? (await client.query<{ photo_sha256: string | null }>('select photo_sha256 from person where id = $1', [entityId]))
          .rows[0]?.photo_sha256
      : null;
  // Um id é de uma coisa só: o celular guarda a fila por id.
  if (!row) {
    const taken = await client.query(
      `select 1 from person where id = $1 union all select 1 from "group" where id = $1
       union all select 1 from "user" where id = $1`,
      [entityId],
    );
    if (taken.rowCount) return rejected('invalid');
  }

  if (op === 'delete') {
    if (!row || !(await spec.canBeDeleted(client, entityId))) return rejected('invalid');
    await record(client, writer, entity, entityId, 'delete', [], now);
    await client.query(
      `update ${spec.table} set ${spec.blank}, versions = '{}', deleted_at = $2, deleted_by = $3,
         updated_at = $2 where id = $1`,
      [entityId, now, writer.userId],
    );
    await spec.afterDelete(client, writer, entityId, now);
    return { status: 'accepted', versions: {}, conflicts: [], removedBlobs: await release(client, photo) };
  }

  const values: Values = { ...fields };
  if (!row) spec.defaults(values);
  // Os nomes das colunas vêm sempre desta lista, nunca do que o cliente mandou.
  const changed = spec.fields.filter((field) => values[field] !== undefined);
  if (!changed.length || spec.required.some((field) => values[field] === null)) return rejected('invalid');
  if (!row && !values.name) return rejected('invalid');

  // O Postgres não guarda o caractere nulo: seria um erro 500 que trava a fila do celular.
  if (changed.some((field) => String(values[field]).includes('\0'))) return rejected('invalid');
  const pruned = await spec.prune(client, values);
  if (!(await spec.check(client, entityId, values))) return rejected('invalid');

  const conflicts = changed.flatMap((field) => {
    const base = Number(baseVersions[field] ?? 0);
    const current = row?.versions[field] ?? 0;
    return base < current ? [{ field, base, current }] : [];
  });

  const seq = await record(client, writer, entity, entityId, 'upsert', changed, now);
  const versions = Object.fromEntries(changed.map((field) => [field, seq]));

  if (row) {
    const sets = changed.map((field, i) => `${field} = $${i + 4}`).join(', ');
    await client.query(
      `update ${spec.table} set ${sets}, versions = versions || $2::jsonb, updated_at = $3 where id = $1`,
      [entityId, JSON.stringify(versions), now, ...changed.map((field) => values[field])],
    );
  } else {
    const holes = changed.map((_, i) => `$${i + 5}`).join(', ');
    await client.query(
      `insert into ${spec.table} (id, versions, created_at, updated_at, created_by, ${changed.join(', ')})
       values ($1, $2::jsonb, $3, $3, $4, ${holes})`,
      [entityId, JSON.stringify(versions), now, writer.userId, ...changed.map((field) => values[field])],
    );
  }
  // Só a versão do que veio de fora: um padrão preenchido aqui ainda tem de chegar pelo pull.
  // Campo ajustado fica sem versão na resposta, para o celular aceitar o valor que vier pelo pull.
  const sent = Object.fromEntries(
    Object.entries(versions).filter(([field]) => field in fields && !pruned.includes(field)),
  );
  const removedBlobs = values.photo_sha256 === undefined ? [] : await release(client, photo);
  return { status: 'accepted', versions: sent, conflicts, removedBlobs };
}

export const applyPersonChange = (client: pg.PoolClient, writer: Writer, change: PersonChange, now: Date) =>
  applyChange(client, writer, { ...change, entity: 'person' }, now);
