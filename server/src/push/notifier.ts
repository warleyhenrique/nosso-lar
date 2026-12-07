import type { FastifyBaseLogger } from 'fastify';
import type { Db } from '../db/pool.js';
import type { Audience } from '../sync/apply.js';
import { topicOf } from './endpoint.js';
import { encrypt } from './webpush.js';

/** Entrega um corpo já cifrado num tópico e devolve o status HTTP. */
export type Send = (topic: string, body: Buffer) => Promise<number>;

export interface PushOptions {
  /** Endereço do ntfy que os celulares enxergam. Só endereços dele são aceitos. */
  origin: string;
  send: Send;
  /** Intervalo mínimo entre dois push para o mesmo celular. */
  windowMs?: number;
}

/** O push não carrega dado nenhum: só acorda o app (ADR 0026). */
const MESSAGE = Buffer.from('1');

const ACTIVE = `from device d join "user" u on u.id = d.user_id join person p on p.id = u.person_id
  where d.revoked_at is null and d.push_endpoint is not null and u.active and p.deleted_at is null`;

/**
 * Avisa os celulares de que há algo novo. Nunca atrasa nem derruba quem gravou.
 * Rajadas são juntadas por celular: o primeiro aviso sai na hora, os seguintes viram um só no fim
 * do intervalo, de modo que sempre sai um push depois da última gravação.
 */
export class Notifier {
  private readonly windowMs: number;
  private readonly sentAt = new Map<string, number>();
  private readonly timers = new Map<string, NodeJS.Timeout>();
  private readonly running = new Set<Promise<void>>();
  private closed = false;

  constructor(
    private readonly db: Db,
    private readonly options: PushOptions,
    private readonly log: FastifyBaseLogger,
  ) {
    this.windowMs = options.windowMs ?? 2000;
  }

  /** Houve gravação. Chame depois do commit, com o celular que a fez, se foi um. */
  changed(exceptDevice: string | null, ...audiences: Audience[]): void {
    this.track(async () => {
      // Só quem pode ver o que mudou é avisado. Várias mudanças somam quem vê cada uma.
      const all = !audiences.length || audiences.includes('all');
      const adults = audiences.some((one) => one === 'adults' || Array.isArray(one));
      const children = audiences.flatMap((one) => (Array.isArray(one) ? one : []));
      const only = audiences.flatMap((one) => (typeof one === 'object' && !Array.isArray(one) ? one.only : []));
      const { rows } = await this.db.query<{ id: string }>(
        `select d.id ${ACTIVE} and d.id is distinct from $1
           and ($2 or ($3 and (u.role <> 'child' or u.id = any($4::uuid[]))) or u.id = any($5::uuid[]))`,
        [exceptDevice, all, adults, children, only],
      );
      for (const row of rows) this.wake(row.id);
    });
  }

  /** Espera os envios em andamento, sem esperar os agendados. */
  async idle(): Promise<void> {
    while (this.running.size) await Promise.all(this.running);
  }

  async close(): Promise<void> {
    this.closed = true;
    for (const timer of this.timers.values()) clearTimeout(timer);
    this.timers.clear();
    await this.idle();
  }

  private wake(deviceId: string): void {
    if (this.closed || this.timers.has(deviceId)) return;
    const wait = (this.sentAt.get(deviceId) ?? -Infinity) + this.windowMs - performance.now();
    if (wait <= 0) return this.deliver(deviceId);
    const timer = setTimeout(() => {
      this.timers.delete(deviceId);
      this.deliver(deviceId);
    }, wait);
    this.timers.set(deviceId, timer);
  }

  private deliver(deviceId: string): void {
    this.sentAt.set(deviceId, performance.now());
    this.track(async () => {
      // Lido na hora do envio: o celular pode ter sido desconectado enquanto esperava.
      const { rows } = await this.db.query<{ push_endpoint: string; push_key: string; push_auth: string }>(
        `select d.push_endpoint, d.push_key, d.push_auth ${ACTIVE} and d.id = $1`,
        [deviceId],
      );
      const target = rows[0];
      if (!target) return;
      const body = encrypt(MESSAGE, target.push_key, target.push_auth);
      const status = await this.options.send(topicOf(target.push_endpoint), body);
      // Nunca o endereço nem o tópico no log: quem os tem pode escutar o celular.
      if (status < 300) return this.log.info({ device_id: deviceId }, 'push enviado');
      this.log.warn({ device_id: deviceId, status }, 'push falhou');
      if (status === 404 || status === 410) {
        // O ntfy não conhece mais o endereço. O app o reenvia quando vir que a casa o perdeu.
        await this.db.query(
          `update device set push_endpoint = null, push_key = null, push_auth = null
           where id = $1 and push_endpoint = $2`,
          [deviceId, target.push_endpoint],
        );
      }
    }, deviceId);
  }

  private track(work: () => Promise<void>, deviceId?: string): void {
    const task: Promise<void> = work()
      .catch((error: unknown) => {
        // Só o nome do erro: a mensagem pode trazer o endereço.
        const name = error instanceof Error ? error.name : 'Error';
        this.log.warn({ device_id: deviceId, error: name }, 'push falhou');
      })
      .finally(() => this.running.delete(task));
    this.running.add(task);
  }
}
