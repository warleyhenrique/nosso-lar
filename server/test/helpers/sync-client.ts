import type { components } from '@lar/contract/types';
import type { FastifyInstance } from 'fastify';
import { uuidv7 } from '../../src/db/uuid.js';

type Change = components['schemas']['SyncChangeOut'];
type Result = components['schemas']['SyncResult'];
type Page = components['schemas']['SyncPage'];
type Fields = Record<string, unknown>;

interface Row {
  values: Fields;
  versions: Record<string, number>;
}

/** Celular simulado: estado local, fila pendente e cursor, como em docs/05-sync.md. */
export class SyncClient {
  readonly rows = new Map<string, Row>();
  pending: Change[] = [];
  cursor = 0;

  constructor(
    private readonly app: FastifyInstance,
    private readonly token: string,
    /** O relógio do celular, que o servidor tem de ignorar. */
    private readonly clock: () => number = Date.now,
  ) {}

  private headers() {
    return { authorization: `Bearer ${this.token}`, 'x-requested-with': 'lar' };
  }

  create(fields: Fields, entity: Change['entity'] = 'person'): string {
    const id = uuidv7(this.clock());
    this.change(id, fields, entity);
    return id;
  }

  remove(id: string, entity: Change['entity']): void {
    this.rows.delete(id);
    this.pending.push({
      change_id: uuidv7(this.clock()),
      entity,
      entity_id: id,
      op: 'delete',
      fields: {},
      base_versions: {},
    });
  }

  change(id: string, fields: Fields, entity: Change['entity'] = 'person'): void {
    const row = this.rows.get(id) ?? { values: {}, versions: {} };
    this.rows.set(id, row);
    const base = Object.fromEntries(Object.keys(fields).map((field) => [field, row.versions[field] ?? 0]));
    Object.assign(row.values, fields);
    this.pending.push({
      change_id: uuidv7(this.clock()),
      entity,
      entity_id: id,
      op: 'upsert',
      fields: fields as Change['fields'],
      base_versions: base as Change['base_versions'],
    });
  }

  send(changes: Change[] = this.pending) {
    return this.app.inject({
      method: 'POST',
      url: '/api/v1/sync/push',
      headers: this.headers(),
      payload: { changes },
    });
  }

  async push(): Promise<Result[]> {
    if (!this.pending.length) return [];
    const response = await this.send();
    if (response.statusCode !== 200) throw new Error(`push ${response.statusCode}: ${response.body}`);
    const { results } = response.json() as { results: Result[] };
    for (const result of results) {
      const change = this.pending.find((item) => item.change_id === result.change_id)!;
      const row = this.rows.get(change.entity_id);
      if (result.status === 'accepted' && row) Object.assign(row.versions, result.versions);
      if (result.reason === 'deleted') this.rows.delete(change.entity_id);
    }
    this.pending = [];
    return results;
  }

  async page(limit?: number): Promise<Page> {
    const response = await this.app.inject({
      method: 'GET',
      url: `/api/v1/sync/changes?after=${this.cursor}${limit ? `&limit=${limit}` : ''}`,
      headers: this.headers(),
    });
    if (response.statusCode !== 200) throw new Error(`pull ${response.statusCode}: ${response.body}`);
    return response.json() as Page;
  }

  async pull(limit?: number): Promise<void> {
    let page: Page;
    do {
      page = await this.page(limit);
      for (const change of page.changes) {
        if (change.op !== 'upsert') {
          this.rows.delete(change.entity_id);
          continue;
        }
        const row = this.rows.get(change.entity_id) ?? { values: {}, versions: {} };
        this.rows.set(change.entity_id, row);
        const versions = change.versions as Record<string, number>;
        for (const [field, value] of Object.entries(change.fields as Fields)) {
          if (versions[field]! > (row.versions[field] ?? 0)) {
            row.values[field] = value;
            row.versions[field] = versions[field]!;
          }
        }
      }
      this.cursor = page.next_cursor;
    } while (page.has_more);
  }

  async sync(): Promise<Result[]> {
    const results = await this.push();
    await this.pull();
    return results;
  }

  /** Os valores de uma pessoa, sem os campos vazios. */
  person(id: string): Fields | undefined {
    const row = this.rows.get(id);
    return row && Object.fromEntries(Object.entries(row.values).filter(([, value]) => value !== null));
  }
}
