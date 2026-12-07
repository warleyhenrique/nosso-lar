// "Etiquetas": criar, renomear, mudar a cor e apagar (docs/modulos/agenda.md). Serve à Agenda e às
// Tarefas. Não tem tela no Stitch: só componentes que já existem.
import type { FormEvent } from 'react';
import { useState } from 'react';
import { createTag, deleteTag, updateTag } from './api';
import type { ApiError, Tag, TagCreate } from './api';
import { ConfirmDialog, LarButton, LarCard, LarSelect, LarTextField, Notice, TagChip } from './components';
import { errorMessage, OFFLINE } from './messages';

const COLORS: [TagCreate['color'], string][] = [
  ['pastel-butter', 'Âmbar'],
  ['pastel-sky', 'Azul'],
  ['pastel-sage', 'Verde'],
  ['pastel-lavender', 'Rosa'],
  ['pastel-peach', 'Pêssego'],
];
/** As de fábrica que a casa não deixa renomear nem apagar. */
const FIXED = ['escola', 'saúde'];
const TAKEN = 'Já existe uma etiqueta com esse nome.';

export function TagsPanel({
  tags,
  onChanged,
  onClose,
}: {
  tags: Tag[];
  onChanged: () => Promise<void> | void;
  onClose: () => void;
}) {
  const [error, setError] = useState('');
  const [removing, setRemoving] = useState<Tag | null>(null);

  async function run(action: () => Promise<ApiError | null | undefined>): Promise<boolean> {
    try {
      const problem = await action();
      await onChanged();
      setError(!problem ? '' : problem.error === 'invalid' ? TAKEN : errorMessage(problem));
      return !problem;
    } catch {
      setError(OFFLINE);
      return false;
    }
  }

  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const name = String(data.get('name')).trim();
    if (!name) return;
    const color = String(data.get('color')) as TagCreate['color'];
    if (await run(async () => (await createTag({ name, color })).error)) form.reset();
  }

  return (
    <LarCard padding="lg" className="flex flex-col gap-4" aria-label="Etiquetas">
      <h2 className="m-0 font-display text-headline-sm text-on-surface">Etiquetas</h2>
      {error && <Notice kind="error">{error}</Notice>}
      <ul className="m-0 flex list-none flex-col gap-3 p-0">
        {tags.map((tag) => {
          const fixed = FIXED.includes(tag.name) && tag.builtin;
          return (
            <li key={tag.id} className="flex flex-wrap items-end gap-2">
              <span className="min-w-24 pb-3">
                <TagChip color={tag.color}>{tag.name}</TagChip>
              </span>
              {!fixed && (
                <LarTextField
                  label={`Nome de ${tag.name}`}
                  defaultValue={tag.name}
                  maxLength={30}
                  // Grava ao sair do campo, se mudou.
                  onBlur={(event) => {
                    const name = event.target.value.trim();
                    if (name && name.toLowerCase() !== tag.name) void run(() => updateTag(tag.id, { name }));
                  }}
                />
              )}
              <LarSelect
                label={`Cor de ${tag.name}`}
                value={tag.color}
                onChange={(event) =>
                  void run(() => updateTag(tag.id, { color: event.target.value as TagCreate['color'] }))
                }
              >
                {COLORS.map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </LarSelect>
              {!fixed && (
                <LarButton variant="ghost" onClick={() => setRemoving(tag)}>
                  Apagar {tag.name}
                </LarButton>
              )}
            </li>
          );
        })}
      </ul>
      <form className="flex flex-wrap items-end gap-2" aria-label="Nova etiqueta" onSubmit={add}>
        <LarTextField label="Nova etiqueta" name="name" maxLength={30} required />
        <LarSelect label="Cor" name="color" defaultValue="pastel-sky">
          {COLORS.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </LarSelect>
        <LarButton type="submit">Criar</LarButton>
        <LarButton variant="ghost" onClick={onClose}>
          Fechar
        </LarButton>
      </form>
      {removing && (
        <ConfirmDialog
          title={`Apagar “${removing.name}”?`}
          action="Apagar"
          onCancel={() => setRemoving(null)}
          onConfirm={() => {
            setRemoving(null);
            void run(() => deleteTag(removing.id));
          }}
        >
          Ela sai dos eventos e das tarefas, que continuam.
        </ConfirmDialog>
      )}
    </LarCard>
  );
}
