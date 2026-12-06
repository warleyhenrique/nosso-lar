// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Me, Person } from '../src/api';
import { PeopleSection } from '../src/people';
import { cropSquare } from '../src/photo';

// O navegador de teste não desenha: decodificar e recortar são trocados.
vi.mock('../src/photo-canvas', () => ({
  decode: async () => ({ width: 1200, height: 800 }),
  draw: async () => ({ blob: new Blob(['jpeg novo']), preview: 'data:image/jpeg;base64,AA==' }),
}));

const old = 'a'.repeat(64);
const davi: Person = { id: '019c0000-0000-7000-8000-000000000004', name: 'Davi Souza', photo_sha256: old };
const me: Me = {
  user_id: '019c0000-0000-7000-8000-00000000000a',
  person_id: '019c0000-0000-7000-8000-000000000001',
  login: 'ana',
  name: 'Ana',
  initial: 'A',
  color: 'person.2',
  role: 'admin',
  must_change_password: false,
};

let calls: Request[];
let blobKnown: boolean;
let refusal: { status: number; error: string; method: string } | null;

beforeEach(() => {
  calls = [];
  blobKnown = false;
  refusal = null;
  vi.stubGlobal('fetch', async (request: Request) => {
    calls.push(request.clone());
    if (refusal?.method === request.method) {
      return Response.json({ error: refusal.error }, { status: refusal.status });
    }
    if (request.method === 'HEAD') return new Response(null, { status: blobKnown ? 200 : 404 });
    if (request.method === 'PUT') return new Response(null, { status: 201 });
    if (request.method !== 'GET') return Response.json(davi);
    return Response.json(new URL(request.url).pathname.endsWith('/people') ? [davi] : []);
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const edit = async () => {
  render(<PeopleSection me={me} onExpired={() => {}} />);
  press((await screen.findByRole('button', { name: 'Davi' })).textContent!);
  press('Editar pessoa');
};
const choose = async (type = 'image/jpeg') => {
  const input = document.querySelector<HTMLInputElement>('input[type="file"]')!;
  fireEvent.change(input, { target: { files: [new File(['x'], 'foto.jpg', { type })] } });
};
const methods = () => calls.map((call) => call.method).filter((method) => method !== 'GET');
const patched = async () => (await calls.find((call) => call.method === 'PATCH')!.json()) as object;
const save = async () => {
  press('Salvar');
  await waitFor(() => expect(calls.some((call) => call.method === 'PATCH')).toBe(true));
};

describe('recorte', () => {
  it('desliza o quadrado pelo lado maior e não passa de 512', () => {
    expect(cropSquare(1200, 800, 0.5)).toEqual({ x: 200, y: 0, side: 800, size: 512 });
    expect(cropSquare(800, 1200, 1)).toEqual({ x: 0, y: 400, side: 800, size: 512 });
    expect(cropSquare(300, 400, -1)).toEqual({ x: 0, y: 0, side: 300, size: 300 });
  });
});

describe('foto de perfil', () => {
  it('aparece no avatar, e a que não carrega vira a inicial', async () => {
    render(<PeopleSection me={me} onExpired={() => {}} />);
    await screen.findByRole('button', { name: 'Davi' });
    const image = document.querySelector('.lar-avatar img')!;
    expect(image.getAttribute('src')).toBe(`/api/v1/blobs/${old}`);
    fireEvent.error(image);
    expect(document.querySelector('.lar-avatar')!.textContent).toBe('D');
  });

  it('envia os bytes e depois dá o hash à pessoa', async () => {
    await edit();
    await choose();
    await screen.findByRole('slider', { name: 'Enquadrar' });
    await save();
    expect(methods()).toEqual(['HEAD', 'PUT', 'PATCH']);
    const upload = calls.find((call) => call.method === 'PUT')!;
    expect(upload.headers.get('content-type')).toBe('application/octet-stream');
    expect(upload.headers.get('x-requested-with')).toBe('lar');
    expect(await upload.text()).toBe('jpeg novo');
    const sha = new URL(upload.url).pathname.split('/').pop()!;
    expect(sha).toMatch(/^[0-9a-f]{64}$/);
    expect(await patched()).toEqual({ photo_sha256: sha });
  });

  it('não envia de novo o que a casa já tem', async () => {
    blobKnown = true;
    await edit();
    await choose();
    await screen.findByRole('slider', { name: 'Enquadrar' });
    await save();
    expect(methods()).toEqual(['HEAD', 'PATCH']);
  });

  it('remover a foto manda null', async () => {
    await edit();
    press('Remover foto');
    await save();
    expect(await patched()).toEqual({ photo_sha256: null });
  });

  it('editar outra coisa não manda a foto', async () => {
    await edit();
    fireEvent.change(screen.getByLabelText('Apelido'), { target: { value: 'Dadá' } });
    await save();
    expect(await patched()).toEqual({ nickname: 'Dadá' });
  });

  it('recusa o que não é JPG nem PNG antes de enviar', async () => {
    await edit();
    await choose('application/pdf');
    await screen.findByText('Só dá para usar foto JPG ou PNG.');
    expect(methods()).toEqual([]);
  });

  it('diz quando a casa recusa a imagem', async () => {
    refusal = { method: 'PATCH', status: 400, error: 'invalid' };
    await edit();
    await choose();
    await screen.findByRole('slider', { name: 'Enquadrar' });
    press('Salvar');
    await screen.findByText('Essa foto não ficou boa para o perfil. Escolha outra.');
  });
});
