import test from 'node:test';
import assert from 'node:assert/strict';
import { widgetState } from '../js/ui/stage/pages-view.js';
import { STORAGE_TABLE } from '../js/app/actions/storage.js';
import { buildSchema } from '../js/grist/schema.js';
import {
  currentSelection,
  hiddenPages,
  pageRows,
  pageTree,
  rawOnlyTables,
  splitPageInitial,
  isPageHidden,
} from '../js/app/pages/pages-tree.js';
import { formNotes, defaultLayout, references } from '../js/ui/views/form-view.js';
import { widgetNotes, hostOf } from '../js/ui/widget/widget-frame.js';

const view = (o = {}) => ({
  hidden: false,
  hiddenColumns: [],
  table: { read: 'allow', create: 'allow', update: 'allow' },
  colState: {},
  ...o,
});
const table = { columns: [{ colId: 'A' }, { colId: 'B' }] };

test('vue : visible, partielle, masquée', () => {
  assert.equal(widgetState({ fields: ['A'], kind: 'record' }, view(), table).text, 'Visible');
  const partial = widgetState({ fields: ['A', 'B'], kind: 'record' }, view({ hiddenColumns: ['B'] }), table);
  assert.equal(partial.text, 'Partiellement visible');
  assert.deepEqual(partial.notes, ['Colonnes cachées : B']);
  assert.equal(widgetState({ fields: [], kind: 'record' }, view({ hidden: true }), table).cls, 'bad');
  assert.equal(
    widgetState({ fields: ['A'], kind: 'record' }, view({ hiddenColumns: ['B'] }), table).text,
    'Visible',
    "une colonne qui n'est pas dans la vue ne compte pas",
  );
});

test("formulaire : l'état dit publié ou inutilisable, sans répéter les notes que le formulaire écrit lui-même", () => {
  const noCreate = view({ table: { read: 'allow', create: 'deny', update: 'allow' } });
  assert.match(widgetState({ fields: ['A'], kind: 'form' }, noCreate, table).text, /inutilisable/);
  assert.equal(widgetState({ fields: ['A'], kind: 'form' }, view(), table).text, 'Visible');
  assert.match(
    widgetState({ fields: ['A'], kind: 'form', published: true }, noCreate, table).text,
    /lien public ignore les règles/,
    'publié : le lien public passe outre les règles du document',
  );
  assert.deepEqual(
    widgetState({ fields: ['A', 'B'], kind: 'form' }, view({ hiddenColumns: ['B'] }), table).notes,
    [],
    'les champs retirés sont dits par le formulaire',
  );
});

test('widget personnalisé : son état ne répète pas ce que son cadre dit', () => {
  assert.deepEqual(widgetState({ fields: [], kind: 'custom', custom: true }, view({ hiddenColumns: ['B'] }), table).notes, []);
});

test("formulaire : ce que les droits changent à l'envoi", () => {
  const widget = { published: false };
  const ok = view();
  assert.equal(formNotes({ widget, view: ok, tableId: 'T', removed: [] })[0].kind, 'good');
  const no = view({ table: { read: 'allow', create: 'deny', update: 'allow' } });
  assert.equal(formNotes({ widget, view: no, tableId: 'T', removed: [] })[0].kind, 'bad', "pas d'ajout : Grist refuserait la ligne");
  const published = formNotes({ widget: { published: true }, view: no, tableId: 'T', removed: [] });
  assert.equal(published[0].kind, 'warn');
  assert.match(published[0].text, /sans compte/);
  assert.match(
    published[0].tip,
    /ne s'y appliquent pas, même celle qui refuse l'ajout ici/,
    'le refus des règles ne tient pas par le lien public',
  );
  assert.match(formNotes({ widget, view: ok, tableId: 'T', removed: ['Salaire', 'Note'] }).at(-1).text, /Champs retirés.*Salaire, Note/);
});

test('formulaire : sans mise en page enregistrée, la même que Grist construit (titre, description, section avec son titre et sa description puis neuf champs, envoi)', () => {
  const fieldDefs = Array.from({ length: 12 }, (_, i) => ({ id: 100 + i, colId: `C${i}`, options: {} }));
  const layout = defaultLayout({ fieldDefs });
  assert.deepEqual(
    layout.children.map(n => n.type),
    ['Paragraph', 'Paragraph', 'Section', 'Submit'],
  );
  const section = layout.children[2].children;
  assert.deepEqual(
    section.map(n => n.type),
    ['Paragraph', 'Paragraph', ...Array(9).fill('Field')],
    'la section ouvre sur son titre et sa description, comme celle de Grist',
  );
  assert.deepEqual(section[2], { type: 'Field', leaf: 100 });
});

test("formulaire : les choix d'une référence sont les fiches que la personne lit, par la valeur montrée", () => {
  const rows = new Map([
    [
      'Structures',
      [
        { id: 1, Nom: 'RH' },
        { id: 2, Nom: 'Tech' },
        { id: 3, Nom: 'Compta' },
      ],
    ],
  ]);
  const store = { state: { rows }, rowsOf: id => rows.get(id) || [] };
  const column = { colId: 'Structure', type: 'Ref:Structures', visible: 'Nom' };
  const sim = removed => ({ tables: new Map([['Structures', { hidden: false, removedRows: removed }]]) });
  assert.deepEqual(references(store, sim([]), column), ['RH', 'Tech', 'Compta']);
  assert.deepEqual(references(store, sim([2]), column), ['RH', 'Compta'], "une ligne cachée à cette personne n'est pas proposée");
  assert.deepEqual(
    references(store, { tables: new Map([['Structures', { hidden: true, removedRows: [] }]]) }, column),
    [],
    'une table cachée ne propose rien',
  );
  assert.deepEqual(
    references(store, sim([]), { ...column, visible: null }),
    ['#1', '#2', '#3'],
    'sans colonne montrée : le numéro, faute de mieux',
  );
  assert.deepEqual(references({ state: { rows: new Map() }, rowsOf: () => [] }, sim([]), column), [], 'tables pas encore chargées');
});

test("widget personnalisé : ce qu'il reçoit selon son niveau d'accès et les droits de la personne", () => {
  const tbl = { tableId: 'T', columns: [{ colId: 'A' }, { colId: 'B' }] };
  const base = {
    widget: { fields: [], customView: { access: 'none' } },
    table: tbl,
    view: view(),
    user: { Access: 'editors' },
    tables: ['T', 'U'],
  };
  assert.match(widgetNotes(base)[0].text, /aucune donnée/, 'aucun accès : les règles ne changent rien');
  const read = widgetNotes({ ...base, widget: { fields: [], customView: { access: 'read table' } }, view: view({ hiddenColumns: ['B'] }) });
  assert.equal(read.length, 1);
  assert.match(read[0].text, /1 colonne ; ne lui parviennent pas : B/);
  const full = widgetNotes({ ...base, widget: { fields: [], customView: { access: 'full' } } });
  assert.match(full[1].text, /autres tables.*\(U\)/);
  assert.equal(
    full.some(n => n.kind === 'bad'),
    false,
    "un éditeur : pas d'alerte sur les règles",
  );
  const owner = widgetNotes({ ...base, widget: { fields: [], customView: { access: 'full' } }, user: { Access: 'owners' } });
  assert.match(owner.at(-1).text, /changer les règles d'accès/, 'ouvert par un propriétaire, il peut changer les règles');
  assert.match(
    widgetNotes({ ...base, widget: { fields: [], customView: { access: 'read table' } }, view: view({ hidden: true }) })[0].text,
    /cachée/,
  );
  assert.equal(hostOf('https://gristlabs.github.io/grist-widget/calendar/index.html'), 'gristlabs.github.io');
  assert.equal(hostOf('pas une adresse'), 'pas une adresse');
});

test('schéma : les colonnes affichées par chaque vue', () => {
  const s = buildSchema({
    tables: [{ id: 1, tableId: 'T' }],
    columns: [
      { id: 1, parentId: 1, colId: 'A', parentPos: 1 },
      { id: 2, parentId: 1, colId: 'B', parentPos: 2 },
    ],
    views: [{ id: 5, name: 'P' }],
    sections: [{ id: 9, parentId: 5, tableRef: 1, parentKey: 'form', rawViewSectionRef: 3 }],
    pages: [{ viewRef: 5, pagePos: 1 }],
    fields: [
      { parentId: 9, colRef: 2, parentPos: 1 },
      { parentId: 9, colRef: 1, parentPos: 2 },
    ],
  });
  assert.deepEqual(s.widgets[0].fields, ['B', 'A']);
  assert.equal(s.widgets[0].kind, 'form');
});

test("pages : l'arbre du volet de gauche, pages imbriquées et repliées", () => {
  const s = buildSchema({
    tables: [
      { id: 1, tableId: 'T' },
      { id: 2, tableId: 'U' },
    ],
    columns: [
      { id: 1, parentId: 1, colId: 'A' },
      { id: 2, parentId: 2, colId: 'B' },
    ],
    views: [
      { id: 5, name: 'Parent' },
      { id: 6, name: 'Enfant' },
      { id: 7, name: 'Petit-enfant' },
      { id: 8, name: 'Autre' },
      { id: 9, name: 'Vide' },
    ],
    sections: [
      { id: 15, parentId: 5, tableRef: 1, parentKey: 'record' },
      { id: 16, parentId: 6, tableRef: 2, parentKey: 'record' },
      { id: 17, parentId: 7, tableRef: 2, parentKey: 'record' },
      { id: 18, parentId: 8, tableRef: 1, parentKey: 'record' },
    ],
    pages: [
      { viewRef: 8, pagePos: 5, indentation: 0 },
      { viewRef: 6, pagePos: 2, indentation: 1 },
      { viewRef: 5, pagePos: 1, indentation: 0 },
      { viewRef: 7, pagePos: 3, indentation: 2 },
      { viewRef: 6, pagePos: 9, indentation: 0 },
      { viewRef: 9, pagePos: 4, indentation: 0 },
    ],
    fields: [],
  });
  assert.deepEqual(
    s.pages.map(p => [p.name, p.indentation]),
    [
      ['Parent', 0],
      ['Enfant', 1],
      ['Petit-enfant', 2],
      ['Vide', 0],
      ['Autre', 0],
    ],
    "dans l'ordre des pages, une vue en double n'est gardée qu'une fois, une page vide reste",
  );
  assert.deepEqual(
    s.pages[0].widgets.map(w => w.tableId),
    ['T'],
  );
  const hiddenU = {
    tables: new Map([
      ['T', { hidden: false }],
      ['U', { hidden: true }],
    ]),
  };
  const visible = {
    tables: new Map([
      ['T', { hidden: false }],
      ['U', { hidden: false }],
    ]),
  };
  const store = (collapsed = []) => ({ state: { schema: s, collapsed: new Set(collapsed) } });
  assert.deepEqual(
    pageRows(store(), visible).map(r => [r.page.name, r.depth, r.hasChildren]),
    [
      ['Parent', 0, true],
      ['Enfant', 1, true],
      ['Petit-enfant', 2, false],
      ['Vide', 0, false],
      ['Autre', 0, false],
    ],
  );
  assert.deepEqual(
    pageRows(store([5]), visible).map(r => r.page.name),
    ['Parent', 'Vide', 'Autre'],
    'une page repliée cache ses pages imbriquées',
  );
  assert.deepEqual(
    pageRows(store([6]), visible).map(r => r.page.name),
    ['Parent', 'Enfant', 'Vide', 'Autre'],
  );
  assert.deepEqual(
    pageRows(store(), hiddenU).map(r => r.page.name),
    ['Parent', 'Vide', 'Autre'],
    "les pages dont une table est cachée n'existent pas pour ce type d'utilisateur",
  );
});

test("pages : une page disparaît dès qu'une de ses tables est cachée (mesuré dans Grist)", () => {
  const s = buildSchema({
    tables: [
      { id: 1, tableId: 'T' },
      { id: 2, tableId: 'U' },
    ],
    columns: [
      { id: 1, parentId: 1, colId: 'A' },
      { id: 2, parentId: 2, colId: 'B' },
    ],
    views: [
      { id: 5, name: 'Double' },
      { id: 6, name: 'Simple' },
      { id: 7, name: 'Vide' },
    ],
    sections: [
      { id: 15, parentId: 5, tableRef: 1, parentKey: 'record' },
      { id: 16, parentId: 5, tableRef: 2, parentKey: 'record' },
      { id: 17, parentId: 6, tableRef: 1, parentKey: 'record' },
    ],
    pages: [
      { viewRef: 5, pagePos: 1, indentation: 0 },
      { viewRef: 6, pagePos: 2, indentation: 0 },
      { viewRef: 7, pagePos: 3, indentation: 0 },
    ],
    fields: [],
  });
  const store = { state: { schema: s, collapsed: new Set() } };
  const sim = hiddenTables => ({
    tables: new Map([
      ['T', { hidden: hiddenTables.includes('T') }],
      ['U', { hidden: hiddenTables.includes('U') }],
    ]),
  });
  assert.deepEqual(
    pageRows(store, sim([])).map(r => r.page.name),
    ['Double', 'Simple', 'Vide'],
  );
  assert.deepEqual(
    pageRows(store, sim(['U'])).map(r => r.page.name),
    ['Simple', 'Vide'],
    'une seule table cachée suffit à retirer la page à deux vues',
  );
  assert.deepEqual(
    pageRows(store, sim(['T'])).map(r => r.page.name),
    ['Vide'],
    'T cachée retire la page à deux vues et la page de T',
  );
  assert.equal(isPageHidden(s.pages[2], sim(['T', 'U'])), false, 'une page vide reste');
  assert.equal(isPageHidden({ widgets: [{ tableId: 'Inconnue' }] }, sim([])), false, 'une table inconnue ne cache pas la page');
});

test("pages : la tuile d'une page, découpée comme Grist (emoji en tête, sinon première lettre)", () => {
  assert.deepEqual(
    splitPageInitial('👋 Bienvenue'),
    { initial: '👋', displayName: 'Bienvenue', hasEmoji: true },
    "l'emoji est la tuile et n'est pas répété dans le nom",
  );
  assert.deepEqual(
    splitPageInitial('🗃️ DATA SUPPORT'),
    { initial: '🗃️', displayName: 'DATA SUPPORT', hasEmoji: true },
    'un emoji suivi du sélecteur de variante reste entier',
  );
  assert.deepEqual(
    splitPageInitial('🇫🇷 France'),
    { initial: '🇫🇷', displayName: 'France', hasEmoji: true },
    'un drapeau se compose de deux lettres régionales',
  );
  assert.deepEqual(
    splitPageInitial('👨\u200d👩\u200d👧 Famille'),
    { initial: '👨\u200d👩\u200d👧', displayName: 'Famille', hasEmoji: true },
    'un emoji composé (liés par des jonctions) reste entier',
  );
  assert.deepEqual(splitPageInitial('Interface Suivi'), { initial: 'I', displayName: 'Interface Suivi', hasEmoji: false });
  assert.deepEqual(
    splitPageInitial('fournisseurs'),
    { initial: 'f', displayName: 'fournisseurs', hasEmoji: false },
    'la lettre garde sa casse',
  );
  assert.deepEqual(
    splitPageInitial('2024 budget'),
    { initial: '2', displayName: '2024 budget', hasEmoji: false },
    "un chiffre n'est pas un emoji et le nom le garde",
  );
  assert.deepEqual(splitPageInitial('Émile'), { initial: 'É', displayName: 'Émile', hasEmoji: false });
  assert.deepEqual(splitPageInitial(''), { initial: '', displayName: '', hasEmoji: false });
  assert.deepEqual(splitPageInitial('😀'), { initial: '😀', displayName: '', hasEmoji: true });
});

// Un document aux pages imbriquées : [nom, retrait, repliée par défaut, table].
function treeSchema(pages, extra = {}) {
  return buildSchema({
    tables: [
      { id: 1, tableId: 'T' },
      { id: 2, tableId: 'U' },
    ],
    columns: [
      { id: 1, parentId: 1, colId: 'A' },
      { id: 2, parentId: 2, colId: 'B' },
    ],
    views: pages.map(([name], i) => ({ id: 100 + i, name })),
    sections: pages.map(([, , , table], i) => ({ id: 200 + i, parentId: 100 + i, tableRef: table === 'U' ? 2 : 1, parentKey: 'record' })),
    pages: pages.map(([, indentation, collapsed], i) => ({
      viewRef: 100 + i,
      pagePos: i + 1,
      indentation,
      ...(collapsed ? { options: JSON.stringify({ collapsed: true }) } : {}),
    })),
    fields: [],
    ...extra,
  });
}
const noneHidden = {
  tables: new Map([
    ['T', { hidden: false }],
    ['U', { hidden: false }],
  ]),
};
const uHidden = {
  tables: new Map([
    ['T', { hidden: false }],
    ['U', { hidden: true }],
  ]),
};
const rowsOf = (schema, sim, collapsed = []) =>
  pageRows({ state: { schema, collapsed: new Set(collapsed) } }, sim).map(r => [r.page.name, r.depth, r.hasChildren, r.collapsed]);

test("pages : une branche cachée l'est en entier (comme menuPages de Grist) et les retraits sont corrigés (fixIndents)", () => {
  const s = treeSchema([
    ['A', 0, false, 'T'],
    ['B', 1, false, 'U'],
    ['C', 2, false, 'T'],
    ['D', 1, false, 'T'],
    ['E', 0, false, 'T'],
  ]);
  assert.deepEqual(
    pageTree({ state: { schema: s } }, noneHidden).map(r => [r.page.name, r.depth, r.hasChildren]),
    [
      ['A', 0, true],
      ['B', 1, true],
      ['C', 2, false],
      ['D', 1, false],
      ['E', 0, false],
    ],
  );
  // B est cachée : sa sous-page C l'est aussi (Grist retire toute la branche), mais D, sœur de B, reste.
  assert.deepEqual(
    pageTree({ state: { schema: s } }, uHidden).map(r => [r.page.name, r.depth, r.hasChildren]),
    [
      ['A', 0, true],
      ['D', 1, false],
      ['E', 0, false],
    ],
    "la sous-page d'une page cachée disparaît avec elle",
  );
  // Un document où le retrait saute un niveau (0 puis 2) ou commence en dessous de 0 : Grist ne monte que d'un niveau à la fois.
  const odd = treeSchema([
    ['A', 2, false, 'T'],
    ['B', 3, false, 'T'],
    ['C', 1, false, 'T'],
    ['D', 5, false, 'T'],
  ]);
  assert.deepEqual(
    pageTree({ state: { schema: odd } }, noneHidden).map(r => [r.page.name, r.depth]),
    [
      ['A', 0],
      ['B', 1],
      ['C', 1],
      ['D', 2],
    ],
  );
  // Les pages à part (visite guidée, tutoriel) ne sont pas dans le volet.
  const special = treeSchema([
    ['GristDocTour', 0, false, 'T'],
    ['A', 0, false, 'T'],
    ['GristDocTutorial', 1, false, 'T'],
  ]);
  assert.deepEqual(
    pageTree({ state: { schema: special } }, noneHidden).map(r => r.page.name),
    ['A'],
  );
});

test('pages : les pages repliées (par défaut dans le document, puis à la main) cachent leurs sous-pages', () => {
  const s = treeSchema([
    ['Données', 0, false, 'T'],
    ['Fournisseurs', 1, false, 'T'],
    ['Programmes', 1, true, 'T'],
    ['Actions', 2, false, 'T'],
    ['Annuaires', 1, false, 'T'],
    ['Suivi', 0, false, 'T'],
  ]);
  assert.deepEqual(
    s.pages.map(p => p.collapsed),
    [false, false, true, false, false, false],
    "l'état replié du document est lu dans _grist_Pages.options",
  );
  assert.deepEqual(rowsOf(s, noneHidden, [102]), [
    ['Données', 0, true, false],
    ['Fournisseurs', 1, false, false],
    ['Programmes', 1, true, true],
    ['Annuaires', 1, false, false],
    ['Suivi', 0, false, false],
  ]);
  assert.deepEqual(
    rowsOf(s, noneHidden, [100]).map(r => r[0]),
    ['Données', 'Suivi'],
    'replier le parent cache toute la descendance, même une page elle-même dépliée',
  );
  assert.deepEqual(
    rowsOf(s, noneHidden, [100, 102]).map(r => r[3]),
    [true, false],
    "replié ou non, l'état d'une page cachée ne compte pas",
  );
  // Une page sans sous-page n'a pas de flèche : la replier ne change rien.
  assert.deepEqual(rowsOf(s, noneHidden, [101]).length, 6);
});

test("pages : ce qui n'est pas dans le volet est dit, avec la raison (table cachée, ou sous une page cachée)", () => {
  const s = treeSchema([
    ['A', 0, false, 'T'],
    ['B', 1, false, 'U'],
    ['C', 2, false, 'T'],
    ['D', 1, false, 'T'],
    ['E', 0, false, 'U'],
    ['F', 1, false, 'T'],
    ['GristDocTour', 0, false, 'U'],
  ]);
  const gone = hiddenPages({ state: { schema: s } }, uHidden).map(h => [h.page.name, h.why, h.why === 'table' ? h.tables : h.parent.name]);
  assert.deepEqual(
    gone,
    [
      ['B', 'table', ['U']],
      ['C', 'branch', 'B'],
      ['E', 'table', ['U']],
      ['F', 'branch', 'E'],
    ],
    "une page dont la table est cachée, puis celles qui en dépendent ; la visite guidée n'est jamais comptée",
  );
  assert.deepEqual(hiddenPages({ state: { schema: s } }, noneHidden), [], 'rien de caché pour qui voit tout');
  const shown = pageTree({ state: { schema: s } }, uHidden).map(r => r.page.name);
  assert.deepEqual(
    [...shown, ...gone.map(g => g[0])].sort(),
    ['A', 'B', 'C', 'D', 'E', 'F'],
    'chaque page est dans le volet ou dans la liste des cachées, jamais perdue',
  );
});

test("pages : la page de la table technique de Permissions+ n'est pas dite « cachée » (comme sa table)", () => {
  const s = buildSchema({
    tables: [
      { id: 1, tableId: 'T' },
      { id: 2, tableId: STORAGE_TABLE },
    ],
    columns: [
      { id: 1, parentId: 1, colId: 'A' },
      { id: 2, parentId: 2, colId: 'B' },
    ],
    views: [
      { id: 5, name: 'Données' },
      { id: 6, name: 'Sauvegardes' },
    ],
    sections: [
      { id: 15, parentId: 5, tableRef: 1, parentKey: 'record' },
      { id: 16, parentId: 6, tableRef: 2, parentKey: 'record' },
    ],
    pages: [
      { viewRef: 5, pagePos: 1, indentation: 0 },
      { viewRef: 6, pagePos: 2, indentation: 0 },
    ],
    fields: [],
  });
  const sim = {
    tables: new Map([
      ['T', { hidden: false }],
      [STORAGE_TABLE, { hidden: true }],
    ]),
  };
  const store = { state: { schema: s, collapsed: new Set() } };
  assert.deepEqual(
    pageTree(store, sim).map(r => r.page.name),
    ['Données'],
    'Grist retire la page de cette table à un éditeur',
  );
  assert.deepEqual(hiddenPages(store, sim), [], "mais ce n'est pas un choix de la personne : rien n'est dit");
});

// Un document où l'on retrouve chaque façon d'être « seulement dans Données source » : V n'a aucune page, W n'est que sur une page sous une page cachée, X que sur la visite guidée,
// Y est une table de synthèse sans page, et U (cachée) comme T (sur la page A) n'en font pas partie.
function rawOnlySchema() {
  const ids = ['T', 'U', 'V', 'W', 'X', 'Y'];
  const pages = [
    ['A', 0, 'T'],
    ['B', 0, 'U'],
    ['C', 1, 'W'],
    ['GristDocTour', 0, 'X'],
  ];
  return buildSchema({
    tables: ids.map((tableId, i) => ({ id: i + 1, tableId, ...(tableId === 'Y' ? { summarySourceTable: 1 } : {}) })),
    columns: ids.map((colId, i) => ({ id: i + 1, parentId: i + 1, colId: 'A' })),
    views: pages.map(([name], i) => ({ id: 100 + i, name })),
    sections: pages.map(([, , table], i) => ({ id: 200 + i, parentId: 100 + i, tableRef: ids.indexOf(table) + 1, parentKey: 'record' })),
    pages: pages.map(([, indentation], i) => ({ viewRef: 100 + i, pagePos: i + 1, indentation })),
    fields: [],
  });
}
const rawOnlySim = hidden => ({ tables: new Map(['T', 'U', 'V', 'W', 'X', 'Y'].map(id => [id, { hidden: hidden.includes(id) }])) });
const rawOnlyOf = (sim, collapsed = []) =>
  rawOnlyTables({ state: { schema: rawOnlySchema(), collapsed: new Set(collapsed) } }, sim).map(o => [
    o.table.tableId,
    o.pages.map(p => p.name),
  ]);

test("tables sans page : celles qu'aucune page visible ne montre, avec les pages cachées qui les montrent", () => {
  assert.deepEqual(
    rawOnlyOf(rawOnlySim([])),
    [
      ['V', []],
      ['X', []],
      ['Y', []],
    ],
    'pour qui voit tout : une table sans page, une table que seule la visite guidée montre (Grist ne la liste pas) et une table de synthèse sans page ; W est sur la page C, visible',
  );
  assert.deepEqual(
    rawOnlyOf(rawOnlySim(['U'])),
    [
      ['V', []],
      ['W', ['C']],
      ['X', []],
      ['Y', []],
    ],
    "U cachée emporte la page B et sa sous-page C : W n'est plus que dans Données source, et on dit quelle page la montre ; U, cachée, n'y est pas",
  );
  assert.deepEqual(
    rawOnlyOf(rawOnlySim(['U', 'V'])).map(r => r[0]),
    ['W', 'X', 'Y'],
    "une table cachée n'est dans Données source pour personne : elle n'est pas dans la liste, même sans page",
  );
});

test('tables sans page : une page repliée est dans le volet, ses tables ne sont pas « sans page »', () => {
  assert.deepEqual(
    rawOnlyOf(rawOnlySim([]), [101]).map(r => r[0]),
    ['V', 'X', 'Y'],
    'la page C est sous B repliée : elle reste une page du volet',
  );
});

test("tables sans page : dans l'ordre de la page « Raw data » de Grist (par identifiant, sans tenir compte de la casse, mesuré)", () => {
  const ids = ['Zebre', 'Elephant', 'abeille', 'Chat', 'B_2', 'B10', 'B9'];
  const schema = buildSchema({
    tables: ids.map((tableId, i) => ({ id: i + 1, tableId })),
    columns: ids.map((colId, i) => ({ id: i + 1, parentId: i + 1, colId: 'A' })),
    views: [],
    sections: [],
    pages: [],
    fields: [],
  });
  const sim = { tables: new Map(ids.map(id => [id, { hidden: false }])) };
  assert.deepEqual(
    rawOnlyTables({ state: { schema, collapsed: new Set() } }, sim).map(o => o.table.tableId),
    ['abeille', 'B10', 'B9', 'B_2', 'Chat', 'Elephant', 'Zebre'],
  );
});

test('arrivée : la première page que la personne voit, comme Grist ; une page ou une table choisie reste ; sans page, « Données source »', () => {
  const s = treeSchema([
    ['A', 0, false, 'U'],
    ['B', 0, false, 'T'],
    ['C', 0, false, 'T'],
  ]);
  const at = (selected, sim) => currentSelection({ state: { schema: s, selected, collapsed: new Set() } }, sim);
  const viewOf = name => 100 + ['A', 'B', 'C'].indexOf(name);
  assert.deepEqual(at({ kind: 'raw' }, noneHidden), { kind: 'page', viewId: viewOf('A') }, 'rien de choisi : la première page');
  assert.deepEqual(
    at({ kind: 'raw' }, uHidden),
    { kind: 'page', viewId: viewOf('B') },
    "A est cachée à ce type : la première qu'il voit est B",
  );
  assert.deepEqual(
    at({ kind: 'page', viewId: viewOf('C') }, uHidden),
    { kind: 'page', viewId: viewOf('C') },
    'une page choisie et visible reste ouverte',
  );
  assert.deepEqual(
    at({ kind: 'page', viewId: viewOf('A') }, uHidden),
    { kind: 'page', viewId: viewOf('B') },
    "la page choisie n'existe plus pour ce type d'utilisateur : on retombe sur la première page visible",
  );
  assert.deepEqual(
    at({ kind: 'table', tableId: 'U' }, noneHidden),
    { kind: 'table', tableId: 'U' },
    'une table sans page choisie reste ouverte',
  );
  const none = {
    tables: new Map([
      ['T', { hidden: true }],
      ['U', { hidden: true }],
    ]),
  };
  assert.deepEqual(at({ kind: 'raw' }, none), { kind: 'raw' }, 'aucune page à montrer : la liste « Données source »');
});
