# Prompt para o Google Stitch

Cole o bloco abaixo no Stitch (modo Web / Desktop). A única referência de estilo é o tom pastel: o resto o Stitch escolhe. Depois, peça a versão do app Android com "now design the native Android app for the same system, mobile screens".

```
Design a complete desktop web app called "Nosso Lar" (Portuguese, Brazil). It is a private family manager used by a single household at home: one family, one home server, no public users, not commercial. All interface text must be in Brazilian Portuguese. There will also be a native Android app (offline-first) with the same features and the same visual identity, so the design system must work on both desktop web and mobile; the web is the online companion for use on a computer.

The design must be beautiful, minimalist, modern and cozy, like a home: calm, welcoming, never corporate or cold. The only style direction: use soft pastel tones. Choose everything else yourself (palette, type, shapes), but keep it perfectly consistent. One single design system: every button, field, card, list row, chip, icon, table and spacing must follow the same rules, and anything that does the same job must look identical across all pages. Everything aligned, nothing broken or improvised. Accessible: readable contrast, visible focus states, comfortable click areas. No emoji.

Who uses it: the Admin (an adult who manages the family and the server), the Membro (another adult), the Criança (a child with a restricted login, app only) and people without login (small kids, grandparents, relatives who are only registered). What each person sees depends on their role; health data is the most private, visible only to the person and their guardians.

Navigation (side navigation on web, bottom bar in the app): Hoje, Agenda, Listas, Tarefas, Família, Documentos, Saúde, Mais. The signed-in person is shown with avatar and name, with "Sair". Modules not yet available show as "em breve".

Modules and pages to design:

1. Entrar: sign-in with username and password (show/hide), sign-in button, example error message. Plus the pairing screen for a new phone.

2. Hoje (home screen): the day of each person made of cards: today's events, tasks due, reminders, shopping list summary, documents about to expire, birthdays, a notice for the admin ("backup feito às 03:00"), and later health cards (next dose, appointments). A greeting by time of day, and a simpler version for children.

3. Agenda: month, week and day views, events with color by person, tags (escola, saúde, família), simple repetition (daily, weekly, monthly, yearly), automatic birthdays, create/edit event panel with who is invited and a reminder option.

4. Listas: shared lists, mainly shopping. List of lists on the side (Mercado, Farmácia, Presentes, Viagem), each with its own icon, and a button for a new list. The selected list shows name, items left and picked, print and more options, a field to add an item with quantity, the items to pick (checkbox, name, quantity, who asked, favorite star, edit, delete), a "Pegos" section with "Limpar pegos", and a block of favorites ("Sempre compramos"). Deleting shows a short "Desfazer" message.

5. Tarefas: tasks with responsible person, due date, tags, simple repetition, filters (minhas, da família, atrasadas, concluídas), quick add, completion with undo, and a detail panel.

6. Lembretes: reminders for one or more people: manual, linked to an event, to a task or to a document expiry; list of upcoming ones, and a form with when, who is notified and repeat. Show a "reforço" state for ones not yet acknowledged.

7. Família: the people of the home. Filters by group (Todos, Casa, Avós, new group), a table with person (avatar and name), parentesco, papel (Admin or Membro), how they sign in (Web, App or none) and status (Ativo). Selecting a person opens a detail area with their data, the paired phones with "Mudar" and "Desconectar", and the actions: editar pessoa, redefinir senha, remover acesso, apagar pessoa. A button to add a person.

8. Nova pessoa: form (panel) with nome, apelido, parentesco, cor da pessoa, papel, cancel and save.

9. Documentos: documents of each person (RG, CPF, passaporte, certidão, carteira de vacinação...), with type, number, expiry date, attached files (photos or PDF), a filter by person and by type, an "a vencer" alert, and a document detail page with preview.

10. Saúde (future, design it so it fits): per person profile (blood type, allergies, conditions), emergency card, appointments, exams (PDF), vaccines, medicines with doses and a daily dose checklist, and later measurements (weight, glucose, sleep, activity) and a food diary with charts. Make the privacy clear: "visível só para você e responsáveis".

11. Aparelhos: the phones paired with the family, with name, last seen, status and a disconnect action. Plus a simple Ajustes page: server status, backup status, app version, appearance (light/dark).

Also show: empty states for each module, a confirmation dialog for deleting a person, and a dark mode for the main pages.

Use realistic family data (Ana, Bruno, Clara, Vovó Lúcia). No lorem ipsum.
```
