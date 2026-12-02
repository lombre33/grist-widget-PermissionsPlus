// L'impact des règles (js/acl/impact.js) : ce qui change, pour qui, entre les règles du document et celles qu'on va appliquer.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readModel } from '../js/acl/model.js';
import { applyDraft } from '../js/acl/draft.js';
import { impactOf, targetText } from '../js/acl/impact.js';
import { matrixOf } from '../js/acl/matrix.js';
import { userForPersona } from '../js/app/simulated-user.js';

const LINK = { attrName: 'Personne', tableId: 'Personnes', lookupColId: 'Email', charId: 'Email' };
const TABLES = [
  { tableId: 'Projets', columns: [{ colId: 'Nom' }, { colId: 'Service' }, { colId: 'Budget' }] },
  { tableId: 'Budgets', columns: [{ colId: 'Montant' }, { colId: 'Marge' }] },
  { tableId: 'Fournisseurs', columns: [{ colId: 'Nom' }] },
  { tableId: 'Personnes', columns: [{ colId: 'Email' }, { colId: 'Groupes' }] },
];
const SCHEMA = { tables: new Map(TABLES.map(t => [t.tableId, { ...t, summary: false }])) };
const PEOPLE_ROWS = [
  { id: 1, values: { Email: 'ana@x.fr', Groupes: ['L', 'RH'] } },
  { id: 2, values: { Email: 'ben@x.fr', Groupes: ['L', 'RH', 'Achats'] } },
  { id: 3, values: { Email: 'cle@x.fr', Groupes: ['L'] } },
];
const PEOPLE = {
  attrName: 'Personne',
  tableId: 'Personnes',
  lookupColId: 'Email',
  groupsColId: 'Groupes',
  groupsType: 'ChoiceList',
  column: { colId: 'Groupes', type: 'ChoiceList' },
  groups: [
    { value: 'RH', label: 'RH' },
    { value: 'Achats', label: 'Achats' },
  ],
  rows: PEOPLE_ROWS,
};
const PAGES = [
  { viewId: 1, name: 'Projets', indentation: 0, widgets: [{ tableId: 'Projets' }] },
  { viewId: 2, name: 'Finances', indentation: 0, widgets: [{ tableId: 'Budgets' }, { tableId: 'Fournisseurs' }] },
];

// Les règles du document : `rules` = [tableId, colIds, aclFormula, permissionsText] dans l'ordre.
function model(rules = []) {
  const keys = [...new Set(rules.map(r => `${r[0]}|${r[1]}`))];
  const resources = keys.map((k, i) => ({ id: i + 1, tableId: k.split('|')[0], colIds: k.split('|')[1] }));
  const rows = rules.map(([t, c, f, p], i) => ({
    id: i + 1,
    resource: keys.indexOf(`${t}|${c}`) + 1,
    aclFormula: f,
    permissionsText: p,
    rulePos: i + 2,
  }));
  rows.push({ id: 99, rulePos: 1, userAttributes: JSON.stringify(LINK) });
  return readModel(resources, rows);
}
const choice = (id, extra) => ({ id, audience: { kind: 'role', value: 'editors' }, ...extra });
const withDraft = (base, choices) =>
  applyDraft(base, { choices, removed: [], edits: {}, structure: null }, { people: PEOPLE, memoOf: () => 'test' });

const persona = p => ({ ...p });
const TYPES = [
  { id: 'owner', label: 'Propriétaires', group: 'type', persona: persona({ kind: 'owner', role: 'owners' }) },
  { id: 'editors', label: 'Éditeurs', group: 'type', persona: persona({ kind: 'role', value: 'editors', role: 'editors' }) },
  { id: 'viewers', label: 'Lecteurs', group: 'type', persona: persona({ kind: 'role', value: 'viewers', role: 'viewers' }) },
  {
    id: 'group:RH',
    label: 'Groupe « RH »',
    group: 'type',
    coveredBy: ['editors'],
    persona: persona({ kind: 'group', value: 'RH', role: 'editors' }),
  },
  {
    id: 'group:Achats',
    label: 'Groupe « Achats »',
    group: 'type',
    coveredBy: ['editors'],
    persona: persona({ kind: 'group', value: 'Achats', role: 'editors' }),
  },
];
const PERSONS = PEOPLE_ROWS.map(r => ({
  id: `person:${r.id}`,
  label: r.values.Email,
  group: 'person',
  persona: persona({ kind: 'person', personId: r.id, role: 'editors' }),
}));
const withUsers = list => list.map(s => ({ ...s, user: userForPersona(s.persona, LINK, PEOPLE) }));

function impact(before, after, { subjects = [...TYPES, ...PERSONS], rowsOf, pages = PAGES } = {}) {
  return impactOf({ before, after, schema: SCHEMA, subjects: withUsers(subjects), rowsOf, pages });
}
const entryOf = (result, who, kind = 'table') => result.entries.find(e => e.who.label === who && e.target.kind === kind);

test("aucun changement : rien à dire, personne n'est touché", () => {
  const base = model();
  const result = impact(base, base);
  assert.deepEqual(result.entries, []);
  assert.equal(result.opens, 0);
  assert.equal(result.closes, 0);
  assert.equal(result.types.touched.length, 0);
  assert.equal(result.people.untouched.length, 3);
});

test('cacher une table aux éditeurs : se ferme, la page disparaît, les lecteurs ne changent pas', () => {
  const base = model();
  const result = impact(base, withDraft(base, [choice('a', { effect: 'hide', scope: 'table', tableId: 'Projets' })]));
  const table = entryOf(result, 'Éditeurs');
  assert.equal(table.kind, 'closes');
  assert.deepEqual(
    table.lines.map(l => l.text),
    ['ne voit plus la table'],
  );
  assert.equal(table.before.label, 'Modifie');
  assert.equal(table.after.label, 'Rien');
  assert.deepEqual(table.target.tableIds, ['Projets']);
  assert.deepEqual(
    entryOf(result, 'Éditeurs', 'pages').lines.map(l => l.text),
    ['ne voit plus la page « Projets »'],
  );
  assert.equal(entryOf(result, 'Lecteurs'), undefined, "un lecteur n'est pas un éditeur");
  assert.equal(entryOf(result, 'Propriétaires'), undefined, 'les propriétaires gardent tout');
  assert.equal(result.opens, 0);
  assert.ok(result.types.touched.includes('Éditeurs'));
  assert.ok(result.types.untouched.includes('Lecteurs'));
});

test("une page à deux tables disparaît dès qu'une seule est cachée, et revient quand les deux sont rendues", () => {
  const base = model();
  const hidden = withDraft(base, [choice('a', { effect: 'hide', scope: 'table', tableId: 'Fournisseurs' })]);
  assert.deepEqual(
    entryOf(impact(base, hidden), 'Éditeurs', 'pages').lines.map(l => l.text),
    ['ne voit plus la page « Finances »'],
  );
  const back = entryOf(impact(hidden, base), 'Éditeurs', 'pages');
  assert.equal(back.kind, 'opens');
  assert.deepEqual(
    back.lines.map(l => l.text),
    ['voit la page « Finances »'],
  );
});

test("rendre une table : s'ouvre, avec les colonnes qui restent cachées", () => {
  const before = model([
    ['Budgets', '*', 'user.Access == EDITOR', '-CRUD'],
    ['Budgets', 'Marge', 'user.Access == EDITOR', '-RU'],
  ]);
  const after = model([['Budgets', 'Marge', 'user.Access == EDITOR', '-RU']]);
  const result = impact(before, after, { subjects: TYPES });
  const entry = entryOf(result, 'Éditeurs');
  assert.equal(entry.kind, 'opens');
  assert.deepEqual(
    entry.lines.map(l => l.text),
    ['voit la table (sauf « Marge »)'],
  );
  assert.equal(entry.before.label, 'Rien');
  assert.equal(entry.after.label, 'Modifie en partie');
  assert.equal(result.opens, 1, 'un seul accès élargi : la page « Finances » qui apparaît suit la table, elle ne compte pas en plus');
  assert.equal(result.entries.length, 2, "la table, puis la page : les groupes d'éditeurs ne sont pas redits");
  assert.equal(
    result.entries.every(e => e.who.label === 'Éditeurs'),
    true,
  );
});

test('colonnes : une masquée ferme, une rendue ouvre', () => {
  const base = model();
  const closed = withDraft(base, [choice('a', { effect: 'hide', scope: 'column', tableId: 'Budgets', colId: 'Marge' })]);
  const shut = entryOf(impact(base, closed), 'Éditeurs');
  assert.deepEqual(
    shut.lines.map(l => l.text),
    ['ne voit plus la colonne « Marge »'],
  );
  assert.equal(shut.after.sub, '1 colonne masquée');
  const open = entryOf(impact(closed, base), 'Éditeurs');
  assert.equal(open.kind, 'opens');
  assert.deepEqual(
    open.lines.map(l => l.text),
    ['voit la colonne « Marge »'],
  );
});

test('écritures : les droits retirés ensemble se disent ensemble, un droit rendu ouvre', () => {
  const base = model();
  const readonly = withDraft(base, [choice('a', { effect: 'readonly', scope: 'table', tableId: 'Projets' })]);
  const closed = entryOf(impact(base, readonly), 'Éditeurs');
  assert.deepEqual(
    closed.lines.map(l => l.text),
    ['ne peut plus ajouter, modifier ni supprimer de ligne'],
  );
  assert.equal(closed.after.label, 'Lit');
  const noDelete = withDraft(base, [choice('b', { effect: 'nodelete', scope: 'table', tableId: 'Projets' })]);
  assert.deepEqual(
    entryOf(impact(base, noDelete), 'Éditeurs').lines.map(l => l.text),
    ['ne peut plus supprimer de ligne'],
  );
  assert.equal(entryOf(impact(base, noDelete), 'Éditeurs').after.sub, 'sans suppression');
  const reopened = entryOf(impact(readonly, base), 'Éditeurs');
  assert.equal(reopened.kind, 'opens');
  assert.deepEqual(
    reopened.lines.map(l => l.text),
    ['peut ajouter, modifier et supprimer des lignes'],
  );
});

test('écritures sous condition : on passe de « sans condition » à « que sous condition »', () => {
  const base = model();
  const rows = withDraft(base, [choice('a', { effect: 'nodelete', scope: 'rows', tableId: 'Projets', condition: 'rec.Service == "RH"' })]);
  const entry = entryOf(impact(base, rows), 'Éditeurs');
  assert.deepEqual(
    entry.lines.map(l => l.text),
    ['ne peut supprimer des lignes que sous condition'],
  );
  assert.equal(entry.after.label, 'Modifie en partie');
  assert.equal(entry.after.sub, 'sous condition');
  assert.equal(entryOf(impact(rows, base), 'Éditeurs').lines[0].text, 'peut supprimer des lignes sans condition');
});

test('lignes : sans les lignes chargées, « certaines lignes » ; avec, le compte exact', () => {
  const base = model();
  const hideRh = choice('a', { effect: 'hide', scope: 'rows', tableId: 'Projets', condition: 'rec.Service == "RH"' });
  const after = withDraft(base, [hideRh]);
  const unknown = entryOf(impact(base, after), 'Éditeurs');
  assert.deepEqual(
    unknown.lines.map(l => l.text),
    ['ne voit plus que certaines lignes (selon une condition)'],
  );
  assert.equal(unknown.after.sub, 'selon les lignes');
  const rows = [
    { id: 1, Service: 'RH' },
    { id: 2, Service: 'RH' },
    { id: 3, Service: 'IT' },
    { id: 4, Service: 'IT' },
    { id: 5, Service: 'IT' },
  ];
  const known = entryOf(impact(base, after, { rowsOf: t => (t === 'Projets' ? rows : []) }), 'Éditeurs');
  assert.deepEqual(
    known.lines.map(l => l.text),
    ['voit 2 lignes de moins'],
  );
  assert.equal(known.before.sub, '5 lignes');
  assert.equal(known.after.sub, '3 lignes sur 5');
  const wider = entryOf(impact(after, base, { rowsOf: t => (t === 'Projets' ? rows : []) }), 'Éditeurs');
  assert.equal(wider.kind, 'opens');
  assert.deepEqual(
    wider.lines.map(l => l.text),
    ['voit 2 lignes de plus'],
  );
});

test("une colonne en lecture seule : se ferme, puis s'ouvre dans l'autre sens", () => {
  const base = model();
  const locked = withDraft(base, [choice('a', { effect: 'noupdate', scope: 'column', tableId: 'Budgets', colId: 'Marge' })]);
  const entry = entryOf(impact(base, locked), 'Éditeurs');
  assert.deepEqual(
    entry.lines.map(l => l.text),
    ['ne peut plus modifier la colonne « Marge »'],
  );
  assert.equal(entry.after.sub, '1 colonne en lecture seule');
  assert.equal(entryOf(impact(locked, base), 'Éditeurs').kind, 'opens');
});

test("un lecteur ne gagne jamais d'écriture, quoi que disent les règles", () => {
  const base = model([['Projets', '*', 'user.Access == VIEWER', '-CRUD']]);
  const after = model([['Projets', '*', 'user.Access == VIEWER', '+CRUD']]);
  const entry = entryOf(impact(base, after, { subjects: TYPES }), 'Lecteurs');
  assert.deepEqual(
    entry.lines.map(l => l.text),
    ['voit la table'],
  );
  assert.equal(entry.after.label, 'Lit', 'le plafond des lecteurs');
});

test("un groupe : seuls ses membres sont touchés, et une personne qui subit la même chose n'est pas redite", () => {
  const base = model();
  const result = impact(
    base,
    withDraft(base, [choice('a', { effect: 'hide', scope: 'table', tableId: 'Budgets', audience: { kind: 'group', value: 'Achats' } })]),
    { pages: [] },
  );
  assert.ok(entryOf(result, 'Groupe « Achats »'));
  assert.equal(entryOf(result, 'Groupe « RH »'), undefined);
  assert.equal(entryOf(result, 'Éditeurs'), undefined, 'les éditeurs en général ne sont pas touchés');
  assert.deepEqual(result.people.touched, ['ben@x.fr']);
  assert.deepEqual(result.people.untouched, ['ana@x.fr', 'cle@x.fr']);
  assert.equal(result.entries.length, 1, 'ben subit ce que subit « Achats » : une seule entrée');
});

test('une règle pour une personne précise : une entrée à son nom, fusionnée entre personnes qui subissent la même chose', () => {
  const base = model();
  const one = impact(
    base,
    withDraft(base, [choice('a', { effect: 'hide', scope: 'table', tableId: 'Budgets', audience: { kind: 'email', value: 'ana@x.fr' } })]),
    { pages: [] },
  );
  assert.equal(one.entries.length, 1);
  assert.equal(one.entries[0].who.label, 'ana@x.fr');
  assert.deepEqual(one.entries[0].who.names, ['ana@x.fr']);
  const two = impact(
    base,
    withDraft(base, [
      choice('a', { effect: 'hide', scope: 'table', tableId: 'Budgets', audience: { kind: 'email', value: 'ana@x.fr' } }),
      choice('b', { effect: 'hide', scope: 'table', tableId: 'Budgets', audience: { kind: 'email', value: 'cle@x.fr' } }),
    ]),
    { pages: [] },
  );
  assert.equal(two.entries.length, 1, 'même effet : une seule ligne');
  assert.deepEqual(two.entries[0].who.names, ['ana@x.fr', 'cle@x.fr']);
  assert.equal(two.entries[0].who.label, '2 personnes précises');
  assert.deepEqual(two.people.touched, ['ana@x.fr', 'cle@x.fr']);
});

test("des tables qui changent de la même façon ne font qu'une entrée", () => {
  const before = model();
  const after = model([['*', '*', 'user.Access == EDITOR', '-CUD']]);
  const entry = entryOf(impact(before, after, { subjects: TYPES, pages: [] }), 'Éditeurs');
  assert.deepEqual(entry.target.tableIds, ['Projets', 'Budgets', 'Fournisseurs', 'Personnes']);
  assert.equal(targetText(entry.target), '« Projets », « Budgets » et 2 autres tables');
  assert.equal(targetText({ kind: 'table', tableIds: ['A', 'B'] }), '« A » et « B »');
  assert.equal(targetText({ kind: 'pages' }), 'les pages');
  assert.equal(targetText({ kind: 'structure' }), 'la structure');
});

test('la structure : réservée aux propriétaires ferme, rouverte ouvre ; les lecteurs ne changent pas', () => {
  const before = model();
  const locked = model([['*', '*', 'user.Access != OWNER', '-S']]);
  const result = impact(before, locked, { subjects: TYPES, pages: [] });
  const entry = entryOf(result, 'Éditeurs', 'structure');
  assert.equal(entry.kind, 'closes');
  assert.equal(entry.before.label, 'Ouverte');
  assert.equal(entry.after.label, 'Réservée');
  assert.deepEqual(
    entry.lines.map(l => l.text),
    ['ne peut plus modifier la structure du document'],
  );
  assert.equal(entryOf(result, 'Lecteurs', 'structure'), undefined);
  const opened = entryOf(impact(locked, before, { subjects: TYPES, pages: [] }), 'Éditeurs', 'structure');
  assert.equal(opened.kind, 'opens');
});

test("ce qui s'ouvre passe avant ce qui se ferme ; une entrée qui ouvre et ferme compte comme ouverture", () => {
  const before = model([
    ['Budgets', '*', 'user.Access == EDITOR', '-CRUD'],
    ['Projets', '*', 'user.Access == EDITOR', '+R-CUD'],
  ]);
  const after = model([['Projets', '*', 'user.Access == EDITOR', '-CRUD']]);
  const result = impact(before, after, { subjects: TYPES, pages: [] });
  assert.deepEqual(
    result.entries.map(e => e.kind),
    ['opens', 'closes'],
  );
  assert.equal(result.opens, 1);
  assert.equal(result.closes, 1);
  const both = model([['Budgets', 'Marge', 'user.Access == EDITOR', '-RU']]);
  const swapped = model([
    ['Budgets', '*', 'user.Access == EDITOR', '-U'],
    ['Budgets', 'Montant', 'user.Access == EDITOR', '-R'],
  ]);
  const mixed = entryOf(impact(both, swapped, { subjects: TYPES, pages: [] }), 'Éditeurs');
  assert.deepEqual(
    mixed.lines.map(l => l.kind).sort(),
    ['closes', 'closes', 'opens'],
    "la colonne « Marge » s'ouvre, « Montant » et la modification se ferment",
  );
  assert.equal(mixed.kind, 'opens');
});

test('visiteurs sans compte : marqués publics', () => {
  const before = model([['Fournisseurs', '*', 'not user.IsLoggedIn', '-CRUD']]);
  const after = model();
  const visitors = { id: 'anon', label: 'Visiteurs sans compte', group: 'type', public: true, persona: { kind: 'anon', role: 'viewers' } };
  const result = impact(before, after, { subjects: [visitors], pages: [] });
  assert.equal(result.entries[0].public, true);
  assert.equal(result.entries[0].kind, 'opens');
  assert.equal(result.entries[0].after.label, 'Lit');
});

test("beaucoup de personnes : la comparaison s'arrête à 300 et le dit", () => {
  const many = Array.from({ length: 305 }, (_, i) => ({
    id: `person:${i + 10}`,
    label: `p${i}@x.fr`,
    group: 'person',
    persona: { kind: 'person', personId: i + 10, role: 'editors' },
  }));
  const people = { ...PEOPLE, rows: many.map((p, i) => ({ id: i + 10, values: { Email: p.label, Groupes: ['L'] } })) };
  const base = model();
  const result = impactOf({
    before: base,
    after: base,
    schema: SCHEMA,
    pages: [],
    subjects: many.map(s => ({ ...s, user: userForPersona(s.persona, LINK, people) })),
  });
  assert.equal(result.people.total, 305);
  assert.equal(result.people.capped, true);
  assert.equal(result.people.untouched.length, 300);
});

// ---- La grille « qui voit quoi » ----
function grid(rules, { subjects = TYPES, rowsOf, pages = PAGES } = {}) {
  return matrixOf({ model: model(rules), schema: SCHEMA, subjects: withUsers(subjects), rowsOf, pages });
}
const cellOf = (matrix, tableId, who) =>
  matrix.tables.find(t => t.tableId === tableId).cells[matrix.subjects.findIndex(s => s.label === who)];

test("grille : sans règle, les propriétaires et les éditeurs modifient, les lecteurs lisent, rien n'est caché", () => {
  const matrix = grid([]);
  assert.deepEqual(
    matrix.subjects.map(s => s.label),
    TYPES.map(s => s.label),
  );
  assert.deepEqual(
    matrix.tables.map(t => t.tableId),
    ['Projets', 'Budgets', 'Fournisseurs', 'Personnes'],
  );
  assert.equal(cellOf(matrix, 'Projets', 'Propriétaires').label, 'Modifie');
  assert.equal(cellOf(matrix, 'Projets', 'Éditeurs').label, 'Modifie');
  assert.equal(cellOf(matrix, 'Projets', 'Lecteurs').label, 'Lit');
  assert.deepEqual(cellOf(matrix, 'Projets', 'Éditeurs').detail, ['Toutes les lignes.', 'Peut ajouter, modifier et supprimer.']);
  assert.deepEqual(cellOf(matrix, 'Projets', 'Lecteurs').detail, ['Toutes les lignes.', 'Lecture seule.']);
  assert.ok(matrix.pages.every(p => p.cells.every(c => c.visible)));
  assert.deepEqual(
    matrix.structure.map(c => c.label),
    ['Ouverte', 'Ouverte', 'Réservée', 'Ouverte', 'Ouverte'],
    'un lecteur ne change jamais la structure',
  );
});

test('grille : une table fermée aux éditeurs, une colonne masquée, des droits retirés, et ce que cela fait aux pages', () => {
  const matrix = grid([
    ['Budgets', '*', 'user.Access == EDITOR', '-CRUD'],
    ['Projets', 'Budget', 'user.Access == EDITOR', '-RU'],
    ['Projets', '*', 'user.Access == EDITOR', '-D'],
  ]);
  const budgets = cellOf(matrix, 'Budgets', 'Éditeurs');
  assert.equal(budgets.label, 'Rien');
  assert.equal(budgets.hidden, true);
  assert.deepEqual(budgets.detail, ['La table est cachée.']);
  assert.equal(cellOf(matrix, 'Budgets', 'Lecteurs').label, 'Lit', 'les lecteurs ne sont pas visés par la règle des éditeurs');
  const projets = cellOf(matrix, 'Projets', 'Éditeurs');
  assert.equal(projets.label, 'Modifie en partie');
  assert.equal(projets.sub, '1 colonne masquée · sans suppression');
  assert.deepEqual(projets.detail, [
    'Toutes les lignes.',
    'Colonne masquée : Budget.',
    'Peut ajouter et modifier.',
    'Ne peut pas supprimer.',
  ]);
  const finances = matrix.pages.find(p => p.name === 'Finances');
  const editors = matrix.subjects.findIndex(s => s.label === 'Éditeurs');
  assert.deepEqual(
    finances.cells[editors],
    { visible: false, because: 'Budgets' },
    'la page « Finances » montre « Budgets » : elle disparaît',
  );
  assert.deepEqual(finances.cells[matrix.subjects.findIndex(s => s.label === 'Lecteurs')], { visible: true });
  assert.equal(matrix.pages.find(p => p.name === 'Projets').cells[editors].visible, true);
});

test('grille : des lignes chargées donnent le compte, des personnes précises sont des colonnes', () => {
  const rows = [
    { id: 1, Service: 'RH' },
    { id: 2, Service: 'IT' },
    { id: 3, Service: 'RH' },
  ];
  const rules = [['Projets', '*', 'user.Access == EDITOR and rec.Service == "IT"', '-R']];
  const unknown = grid(rules, { subjects: [TYPES[1]] });
  assert.equal(cellOf(unknown, 'Projets', 'Éditeurs').sub, 'selon les lignes');
  assert.deepEqual(cellOf(unknown, 'Projets', 'Éditeurs').detail[0], "Les lignes visibles dépendent d'une condition.");
  const known = grid(rules, { subjects: [TYPES[1], ...PERSONS.slice(0, 1)], rowsOf: t => (t === 'Projets' ? rows : []) });
  assert.equal(cellOf(known, 'Projets', 'Éditeurs').sub, '2 lignes sur 3');
  assert.deepEqual(
    known.subjects.map(s => [s.label, s.group]),
    [
      ['Éditeurs', 'type'],
      ['ana@x.fr', 'person'],
    ],
  );
  assert.equal(cellOf(known, 'Projets', 'ana@x.fr').sub, '2 lignes sur 3');
  assert.deepEqual(known.subjects[1].persona, { kind: 'person', personId: 1, role: 'editors' }, 'la case sait quelle personne regarder');
});
