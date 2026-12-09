// @vitest-environment happy-dom
// Saúde na web (F2.1, docs/modulos/saude.md): critérios 9 e 10 e os textos de estado vazio.
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EmergencyCard, Person } from '../src/api';
import { HealthScreen } from '../src/health';
import { PrintCard } from '../src/health-print';
import {
  allergiesText,
  bloodText,
  cardChanges,
  conditionsText,
  contactsOf,
  contactText,
  draftOf,
  isChildAge,
} from '../src/health-rules';

const davi: Person = {
  id: 'p-davi',
  name: 'Davi Souza',
  birth_date: '2020-03-15',
  lives_here: true,
  guardian_user_ids: ['u-ana'],
};
const clara: Person = { id: 'p-clara', name: 'Clara Souza', birth_date: '2017-08-01', lives_here: true };
const ana: Person = { id: 'p-ana', name: 'Ana Souza', lives_here: true };
const card: EmergencyCard = {
  id: 'c-davi',
  person_id: 'p-davi',
  blood_type: 'O+',
  allergies: 'dipirona',
  insurance_document_id: 'd-plano',
  insurance_name: 'Unimed',
  insurance_number: '123456',
  emergency_contacts: [{ person_id: 'p-ana' }, { name: 'Vó Helena', phone: '11 98888-7777' }],
  without_login: false,
  updated_at: '2027-06-10T12:00:00.000Z',
};
const print = vi.fn();

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('regras da ficha', () => {
  it('textos: vazio não é "sem alergias"', () => {
    expect(allergiesText({})).toBe('Nenhuma alergia registrada.');
    expect(conditionsText({})).toBe('Nenhuma condição registrada.');
    expect(allergiesText(card)).toBe('dipirona');
    expect(bloodText('unknown')).toBe('Não sei');
    expect(bloodText(undefined)).toBe('—');
  });
  it('criança é menor de 18 anos com data de nascimento', () => {
    const today = new Date(2027, 5, 10);
    expect(isChildAge('2020-03-15', today)).toBe(true);
    expect(isChildAge('2009-06-10', today)).toBe(false);
    expect(isChildAge(undefined, today)).toBe(false);
  });
  it('contatos: vazios saem, nome sem telefone é erro, mais de 5 é erro', () => {
    const base = draftOf(card);
    expect(contactsOf({ ...base, contacts: [{ kind: 'typed', personId: '', name: '', phone: '' }] })).toEqual([]);
    expect(contactsOf({ ...base, contacts: [{ kind: 'typed', personId: '', name: 'X', phone: '' }] })).toBe('incomplete');
    const six = Array.from({ length: 6 }, () => ({ kind: 'person' as const, personId: 'p-ana', name: '', phone: '' }));
    expect(contactsOf({ ...base, contacts: six })).toBe('too_many');
  });
  it('só vai o que mudou', () => {
    const before = draftOf(card);
    expect(cardChanges(before, { ...before, allergies: 'dipirona e látex' })).toEqual({ allergies: 'dipirona e látex' });
    expect(cardChanges(before, { ...before, allergies: '' })).toEqual({ allergies: null });
    expect(cardChanges(before, before)).toEqual({});
  });
  it('o contato mostra a pessoa da família ou o nome digitado', () => {
    expect(contactText({ person_id: 'p-ana' }, [ana])).toBe('Ana');
    expect(contactText({ name: 'Vó Helena', phone: '11 98888-7777' }, [])).toBe('Vó Helena · 11 98888-7777');
  });
});

describe('critério 10: a ficha impressa', () => {
  beforeEach(() => {
    print.mockClear();
    vi.stubGlobal('print', print);
    vi.stubGlobal('fetch', async (request: Request) =>
      Response.json(new URL(request.url).pathname.endsWith('/emergency-card') ? card : [davi, clara, ana]),
    );
  });

  it('tem os campos da ficha e nenhum de exames, consultas, restrições ou profissionais', async () => {
    render(<PrintCard personId="p-davi" onExpired={() => {}} />);
    await screen.findByRole('heading', { name: 'Ficha de emergência' });
    const text = document.body.textContent ?? '';
    for (const wanted of ['Davi Souza', 'O+', 'dipirona', 'Unimed · 123456', 'Vó Helena', 'Atualizada em']) {
      expect(text).toContain(wanted);
    }
    for (const forbidden of [/exame/i, /consulta/i, /restri/i, /profissional/i, /documento/i]) {
      expect(text).not.toMatch(forbidden);
    }
    await waitFor(() => expect(print).toHaveBeenCalledTimes(1));
  });
});

describe('critério 9: a trava da saúde na web', () => {
  it('health_locked mostra o pedido de senha; com a senha certa a tela abre', async () => {
    let unlocked = false;
    vi.stubGlobal('fetch', async (request: Request) => {
      const { pathname } = new URL(request.url);
      if (pathname.endsWith('/session/health-unlock')) {
        unlocked = true;
        return new Response(null, { status: 204 });
      }
      if (pathname.endsWith('/health/people') && !unlocked) return Response.json({ error: 'health_locked' }, { status: 403 });
      if (pathname.endsWith('/health/people')) return Response.json([{ person_id: 'p-davi', access: 'full', needs_guardian: false }]);
      if (pathname.endsWith('/people')) return Response.json([davi]);
      return Response.json([]);
    });
    render(<HealthScreen onExpired={() => {}} />);
    await screen.findByText('Confirme sua senha para abrir a saúde.');
    fireEvent.change(screen.getByLabelText('Senha'), { target: { value: 'janela-verde-42' } });
    fireEvent.click(screen.getByRole('button', { name: 'Abrir a saúde' }));
    await screen.findByRole('heading', { name: 'Saúde' });
    await screen.findByText('Davi');
  });
});
