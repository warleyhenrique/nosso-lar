import { randomBytes } from 'node:crypto';
import { mkdir, open, readdir, readFile, rename, stat, unlink } from 'node:fs/promises';
import { join } from 'node:path';

const SHA = /^[0-9a-f]{64}$/;
const missing = (error: unknown) => (error as NodeJS.ErrnoException).code === 'ENOENT';

/** A pasta de arquivos: `<dois primeiros>/<sha256>`. Quem chama já conferiu o sha. */
export class FileStore {
  constructor(readonly directory: string) {}

  private path(sha256: string): string {
    if (!SHA.test(sha256)) throw new Error('sha256 inválido');
    return join(this.directory, sha256.slice(0, 2), sha256);
  }

  /** Sem poder gravar, a API não sobe: senão as fotos ficariam presas na fila dos celulares. */
  async assertWritable(): Promise<void> {
    const probe = join(this.directory, '.probe-' + randomBytes(6).toString('hex'));
    try {
      await mkdir(this.directory, { recursive: true });
      await (await open(probe, 'wx')).close();
      await unlink(probe);
    } catch (error) {
      throw new Error(
        'A pasta de arquivos ' + this.directory + ' não aceita gravação (' +
          (error as NodeJS.ErrnoException).code + '). No servidor: sudo chown 1000:1000 /srv/lar/files',
        { cause: error },
      );
    }
  }

  /** Grava num temporário, já no disco, e devolve a função que o põe no lugar. */
  async stage(sha256: string, content: Buffer): Promise<() => Promise<void>> {
    const target = this.path(sha256);
    await mkdir(join(this.directory, sha256.slice(0, 2)), { recursive: true });
    const temporary = target + '.' + randomBytes(6).toString('hex') + '.tmp';
    const file = await open(temporary, 'wx', 0o600);
    try {
      await file.writeFile(content);
      await file.sync();
    } finally {
      await file.close();
    }
    return () => rename(temporary, target);
  }

  async read(sha256: string): Promise<Buffer | null> {
    try {
      return await readFile(this.path(sha256));
    } catch (error) {
      if (missing(error)) return null;
      throw error;
    }
  }

  async remove(sha256: string): Promise<void> {
    await unlink(this.path(sha256)).catch((error) => {
      if (!missing(error)) throw error;
    });
  }

  /** Os arquivos guardados. Apaga, de passagem, os temporários que sobraram de antes de `staleBefore`. */
  async list(staleBefore: number): Promise<string[]> {
    const found: string[] = [];
    for (const folder of await readdir(this.directory, { withFileTypes: true })) {
      if (!folder.isDirectory() || !/^[0-9a-f]{2}$/.test(folder.name)) continue;
      for (const name of await readdir(join(this.directory, folder.name))) {
        const path = join(this.directory, folder.name, name);
        if (SHA.test(name)) found.push(name);
        else if (name.endsWith('.tmp') && (await stat(path)).mtimeMs < staleBefore) await unlink(path);
      }
    }
    return found;
  }
}
