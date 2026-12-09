// Catálogo das peças da base, só no `vite dev` (/__catalogo). Serve para conferir cada uma contra o Stitch.
import type { ReactNode } from 'react';
import { useState } from 'react';
import { chooseAppearance, readAppearance } from '../appearance';
import {
  Badge,
  ChipButton,
  ColorPicker,
  ConfirmDialog,
  DescriptionList,
  EmptyState,
  FilterChips,
  IconButton,
  DayTile,
  IconTile,
  LarButton,
  LarCard,
  LarCheckbox,
  LarChip,
  MarkButton,
  TagChip,
  LarSelect,
  LarTextField,
  ListPickerItem,
  ListRow,
  Notice,
  PageHeader,
  PersonAvatar,
  Segmented,
  Snackbar,
  StatusBadge,
  Table,
  TableGroup,
  TableRow,
  Td,
  Th,
} from '../components';

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <LarCard padding="lg" className="flex flex-col gap-4">
      <h2 className="m-0 font-display text-headline-sm">{title}</h2>
      {children}
    </LarCard>
  );
}

export function Catalog() {
  const [group, setGroup] = useState('all');
  const [color, setColor] = useState('person.2');
  const [seg, setSeg] = useState('a');
  const [row, setRow] = useState('ana');
  const [appearance, setAppearance] = useState(readAppearance);
  const [dialog, setDialog] = useState(false);
  const [snack, setSnack] = useState(true);
  return (
    <main className="mx-auto flex max-w-[1180px] flex-col gap-6 bg-background p-8 font-body text-on-surface">
      <PageHeader
        title="Catálogo"
        description="As peças da base, uma de cada jeito."
        back={{ label: 'Voltar para Família', onClick: () => {} }}
        actions={<LarButton icon="add">Adicionar pessoa</LarButton>}
      />
      <Segmented
        label="Aparência"
        options={[
          { value: 'light', label: 'Claro' },
          { value: 'dark', label: 'Escuro' },
          { value: 'system', label: 'Igual ao computador' },
        ]}
        value={appearance}
        onChange={(choice) => {
          chooseAppearance(choice);
          setAppearance(choice);
        }}
      />
      <Block title="Botões">
        <div className="flex flex-wrap items-center gap-3">
          <LarButton>Entrar</LarButton>
          <LarButton variant="secondary">Editar pessoa</LarButton>
          <LarButton variant="ghost">Cancelar</LarButton>
          <LarButton variant="danger">Apagar pessoa</LarButton>
          <LarButton disabled>Salvando…</LarButton>
          <LarButton variant="secondary" size="sm">
            Mudar
          </LarButton>
          <LarButton variant="primary" icon="add">
            Nova lista
          </LarButton>
        </div>
        <div className="flex items-center gap-2">
          <IconButton icon="print" label="Imprimir" />
          <IconButton icon="options" label="Mais opções" />
          <IconButton icon="star" label="Favorito" filled tone="highlight" pressed />
          <IconButton icon="edit" label="Editar" />
          <IconButton icon="delete" label="Apagar" tone="danger" />
        </div>
      </Block>
      <Block title="Campos">
        <div className="grid max-w-xl grid-cols-2 gap-4">
          <LarTextField label="Usuário" icon="person" hint="Como a pessoa entra." />
          <LarTextField label="Senha" type="password" icon="lock" />
          <LarTextField label="Nome" error="Escreva o nome." defaultValue="" />
          <LarSelect label="Papel" hint="Quem administra a casa.">
            <option>Membro</option>
            <option>Admin</option>
          </LarSelect>
          <LarCheckbox label="Lembrar neste computador por 30 dias" defaultChecked />
          <LarCheckbox label="Sem marcar" />
        </div>
        <ColorPicker label="Cor da pessoa" value={color} onChange={setColor} />
      </Block>
      <Block title="Etiquetas, chips e filtros">
        <div className="flex flex-wrap items-center gap-2">
          <Badge>6</Badge>
          <Badge tone="role">Admin</Badge>
          <Badge>em breve</Badge>
          <Badge tone="warning">A vencer</Badge>
          <StatusBadge>Ativo</StatusBadge>
          <StatusBadge tone="neutral">Desativado</StatusBadge>
          <LarChip>Agenda</LarChip>
          <TagChip color="pastel-sage">casa</TagChip>
          <LarChip tone="lists">Compras</LarChip>
          <LarChip tone="documents">Escola</LarChip>
          <LarChip tone="health">Saúde</LarChip>
          <LarChip tone="family" icon="family">
            Família
          </LarChip>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ChipButton icon="add">Café moído</ChipButton>
          <ChipButton icon="add">Leite</ChipButton>
        </div>
        <FilterChips
          label="Grupos"
          value={group}
          onChange={setGroup}
          options={[
            { value: 'all', label: 'Todos' },
            { value: 'home', label: 'Casa' },
            { value: 'grand', label: 'Avós' },
          ]}
          trailing={<ChipButton icon="add">Novo grupo</ChipButton>}
        />
        <Segmented
          label="Modo"
          value={seg}
          onChange={setSeg}
          options={[
            { value: 'a', label: 'Lista' },
            { value: 'b', label: 'Grade' },
          ]}
        />
      </Block>
      <Block title="Pessoas">
        <div className="flex items-center gap-3">
          {(['person.1', 'person.2', 'person.3', 'person.4', 'person.5'] as const).map((token, index) => (
            <PersonAvatar key={token} name={['Ana', 'Bruno', 'Clara', 'Davi', 'Eva'][index]!} color={token} size={40} />
          ))}
          <PersonAvatar name="Vovó Lúcia" color="person.4" size={96} />
        </div>
      </Block>
      <Block title="Linhas, tabela e detalhes">
        <ListPickerItem icon="shopping" title="Mercado" support="6 faltando" selected />
        <ListPickerItem icon="pill" title="Farmácia" support="2 faltando" />
        <div>
          <ListRow
            start={<LarCheckbox label="" />}
            title="Leite"
            support="2 · pedido por Clara"
            end={<IconButton icon="star" label="Favorito" />}
          />
          <ListRow start={<LarCheckbox label="" defaultChecked />} title="Pão" done />
        </div>
        <Table
          label="Pessoas"
          head={
            <>
              <Th>Pessoa</Th>
              <Th>Parentesco</Th>
              <Th>Situação</Th>
            </>
          }
        >
          {['ana', 'bruno'].map((id) => (
            <TableRow key={id} selected={row === id} onSelect={() => setRow(id)}>
              <Td>
                <span className="inline-flex items-center gap-3">
                  <PersonAvatar name={id} size={32} decorative />
                  {id === 'ana' ? 'Ana' : 'Bruno'}
                </span>
              </Td>
              <Td>{id === 'ana' ? 'Mãe' : 'Pai'}</Td>
              <Td>
                <StatusBadge>Ativo</StatusBadge>
              </Td>
            </TableRow>
          ))}
        </Table>
        <Table label="Tarefas por etiqueta" grouped head={<Th>Tarefa</Th>}>
          <TableGroup title="escola" columns={1}>
            <TableRow>
              <Td>
                <MarkButton checked label="Feita: Assinar a agenda escolar" />
                Assinar a agenda escolar
              </Td>
            </TableRow>
          </TableGroup>
        </Table>
        <DescriptionList
          items={[
            { term: 'Parentesco', detail: 'Mãe' },
            { term: 'Como entra', detail: <LarChip tone="action">Admin</LarChip> },
            { term: 'Cor', detail: 'Âmbar' },
          ]}
        />
        <div className="flex gap-3">
          <IconTile icon="shopping" />
          <IconTile icon="family" size={48} />
          <IconTile icon="document" tone="neutral" />
          <DayTile weekday="sex" day="11" label="sex, 11/06" />
        </div>
      </Block>
      <Block title="Avisos">
        <Notice kind="error">Usuário ou senha incorretos. Confira os dados e tente novamente.</Notice>
        <Notice kind="attention">O RG de Clara vence em 20 dias.</Notice>
        <Notice kind="info">Tudo certo por aqui.</Notice>
        <Notice kind="offline" action={<LarButton variant="ghost">Tentar de novo</LarButton>}>
          Sem conexão com a casa.
        </Notice>
        <EmptyState icon="lists" title="Nenhuma lista ainda" action={<LarButton>Nova lista</LarButton>}>
          Crie a primeira lista e comece pelo mercado.
        </EmptyState>
        <div className="flex gap-3">
          <LarButton variant="danger" onClick={() => setDialog(true)}>
            Apagar pessoa…
          </LarButton>
          <LarButton variant="secondary" onClick={() => setSnack(true)}>
            Mostrar aviso
          </LarButton>
        </div>
      </Block>
      {dialog && (
        <ConfirmDialog
          title="Apagar Davi?"
          action="Apagar pessoa"
          icon="delete"
          onCancel={() => setDialog(false)}
          onConfirm={() => setDialog(false)}
        >
          <p className="m-0">Os dados de Davi saem desta casa. Isso não pode ser desfeito.</p>
        </ConfirmDialog>
      )}
      {snack && <Snackbar message="Item apagado." action="Desfazer" onAction={() => setSnack(false)} onClose={() => setSnack(false)} />}
    </main>
  );
}
