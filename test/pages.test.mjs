import test from 'node:test';
import assert from 'node:assert/strict';
import { widgetState } from '../js/ui/pages-view.js';
import { buildSchema } from '../js/grist/schema.js';
import { pageRows, pageGlyph, isPageHidden } from '../js/ui/nav.js';
import { formNotes, defaultLayout, references } from '../js/ui/form-view.js';
import { widgetNotes, hostOf } from '../js/ui/widget-frame.js';

const view = (o = {}) => ({ hidden: false, hiddenColumns: [], table: { read: 'allow', create: 'allow', update: 'allow' }, colState: {}, ...o });
const table = { columns: [{ colId: 'A' }, { colId: 'B' }] };

test('vue : visible, partielle, masquée', () => {
  assert.equal(widgetState({ fields: ['A'], kind: 'record' }, view(), table).text, 'Visible');
  const partial = widgetState({ fields: ['A', 'B'], kind: 'record' }, view({ hiddenColumns: ['B'] }), table);
  assert.equal(partial.text, 'Partiellement visible');
  assert.deepEqual(partial.notes, ['Colonnes masquées : B']);
  assert.equal(widgetState({ fields: [], kind: 'record' }, view({ hidden: true }), table).cls, 'bad');
  assert.equal(widgetState({ fields: ['A'], kind: 'record' }, view({ hiddenColumns: ['B'] }), table).text, 'Visible', 'une colonne qui n\'est pas dans la vue ne compte pas');
});

test('formulaire : l\'état dit publié ou inutilisable, sans répéter les notes que le formulaire écrit lui-même', () => {
  const noCreate = view({ table: { read: 'allow', create: 'deny', update: 'allow' } });
  assert.match(widgetState({ fields: ['A'], kind: 'form' }, noCreate, table).text, /inutilisable/);
  assert.equal(widgetState({ fields: ['A'], kind: 'form' }, view(), table).text, 'Visible');
  assert.match(widgetState({ fields: ['A'], kind: 'form', published: true }, noCreate, table).text, /lien public ignore les règles/, 'publié : le lien public passe outre les règles du document');
  assert.deepEqual(widgetState({ fields: ['A', 'B'], kind: 'form' }, view({ hiddenColumns: ['B'] }), table).notes, [], 'les champs retirés sont dits par le formulaire');
});

test('widget personnalisé : son état ne répète pas ce que son cadre dit', () => {
  assert.deepEqual(widgetState({ fields: [], kind: 'custom', custom: true }, view({ hiddenColumns: ['B'] }), table).notes, []);
});

test('formulaire : ce que les droits changent à l\'envoi', () => {
  const widget = { published: false };
  const ok = view();
  assert.equal(formNotes({ widget, view: ok, tableId: 'T', removed: [] })[0].kind, 'good');
  const no = view({ table: { read: 'allow', create: 'deny', update: 'allow' } });
  assert.equal(formNotes({ widget, view: no, tableId: 'T', removed: [] })[0].kind, 'bad', 'pas d\'ajout : Grist refuserait la ligne');
  const published = formNotes({ widget: { published: true }, view: no, tableId: 'T', removed: [] });
  assert.equal(published[0].kind, 'warn');
  assert.match(published[0].text, /sans compte/);
  assert.match(published[0].text, /mais pas par le lien/, 'le refus des règles ne tient pas par le lien public');
  assert.match(formNotes({ widget, view: ok, tableId: 'T', removed: ['Salaire', 'Note'] }).at(-1).text, /Champs retirés.*Salaire, Note/);
});

test('formulaire : sans mise en page enregistrée, la même que Grist construit (titre, description, neuf champs, envoi)', () => {
  const fieldDefs = Array.from({ length: 12 }, (_, i) => ({ id: 100 + i, colId: `C${i}`, options: {} }));
  const layout = defaultLayout({ fieldDefs });
  assert.deepEqual(layout.children.map(n => n.type), ['Paragraph', 'Paragraph', 'Section', 'Submit']);
  assert.equal(layout.children[2].children.length, 9);
  assert.deepEqual(layout.children[2].children[0], { type: 'Field', leaf: 100 });
});

test('formulaire : les choix d\'une référence sont les fiches que la personne lit, par la valeur montrée', () => {
  const rows = new Map([['Structures', [{ id: 1, Nom: 'RH' }, { id: 2, Nom: 'Tech' }, { id: 3, Nom: 'Compta' }]]]);
  const store = { state: { rows }, rowsOf: id => rows.get(id) || [] };
  const column = { colId: 'Structure', type: 'Ref:Structures', visible: 'Nom' };
  const sim = removed => ({ tables: new Map([['Structures', { hidden: false, removedRows: removed }]]) });
  assert.deepEqual(references(store, sim([]), column), ['RH', 'Tech', 'Compta']);
  assert.deepEqual(references(store, sim([2]), column), ['RH', 'Compta'], 'une ligne cachée à cette personne n\'est pas proposée');
  assert.deepEqual(references(store, { tables: new Map([['Structures', { hidden: true, removedRows: [] }]]) }, column), [], 'une table cachée ne propose rien');
  assert.deepEqual(references(store, sim([]), { ...column, visible: null }), ['#1', '#2', '#3'], 'sans colonne montrée : le numéro, faute de mieux');
  assert.deepEqual(references({ state: { rows: new Map() }, rowsOf: () => [] }, sim([]), column), [], 'tables pas encore chargées');
});

test('widget personnalisé : ce qu\'il reçoit selon son niveau d\'accès et les droits de la personne', () => {
  const tbl = { tableId: 'T', columns: [{ colId: 'A' }, { colId: 'B' }] };
  const base = { widget: { fields: [], customView: { access: 'none' } }, table: tbl, view: view(), user: { Access: 'editors' }, tables: ['T', 'U'] };
  assert.match(widgetNotes(base)[0].text, /aucune donnée/, 'aucun accès : les règles ne changent rien');
  const read = widgetNotes({ ...base, widget: { fields: [], customView: { access: 'read table' } }, view: view({ hiddenColumns: ['B'] }) });
  assert.equal(read.length, 1);
  assert.match(read[0].text, /1 colonne ; ne lui parviennent pas : B/);
  const full = widgetNotes({ ...base, widget: { fields: [], customView: { access: 'full' } } });
  assert.match(full[1].text, /autres tables.*\(U\)/);
  assert.equal(full.some(n => n.kind === 'bad'), false, 'un éditeur : pas d\'alerte sur les règles');
  const owner = widgetNotes({ ...base, widget: { fields: [], customView: { access: 'full' } }, user: { Access: 'owners' } });
  assert.match(owner.at(-1).text, /changer les règles d'accès/, 'ouvert par un propriétaire, il peut changer les règles');
  assert.match(widgetNotes({ ...base, widget: { fields: [], customView: { access: 'read table' } }, view: view({ hidden: true }) })[0].text, /cachée/);
  assert.equal(hostOf('https://gristlabs.github.io/grist-widget/calendar/index.html'), 'gristlabs.github.io');
  assert.equal(hostOf('pas une adresse'), 'pas une adresse');
});

test('schéma : les colonnes affichées par chaque vue', () => {
  const s = buildSchema({
    tables: [{ id: 1, tableId: 'T' }], columns: [{ id: 1, parentId: 1, colId: 'A', parentPos: 1 }, { id: 2, parentId: 1, colId: 'B', parentPos: 2 }],
    views: [{ id: 5, name: 'P' }], sections: [{ id: 9, parentId: 5, tableRef: 1, parentKey: 'form', rawViewSectionRef: 3 }], pages: [{ viewRef: 5, pagePos: 1 }],
    fields: [{ parentId: 9, colRef: 2, parentPos: 1 }, { parentId: 9, colRef: 1, parentPos: 2 }],
  });
  assert.deepEqual(s.widgets[0].fields, ['B', 'A']);
  assert.equal(s.widgets[0].kind, 'form');
});

test('pages : l\'arbre du volet de gauche, pages imbriquées et repliées', () => {
  const s = buildSchema({
    tables: [{ id: 1, tableId: 'T' }, { id: 2, tableId: 'U' }], columns: [{ id: 1, parentId: 1, colId: 'A' }, { id: 2, parentId: 2, colId: 'B' }],
    views: [{ id: 5, name: 'Parent' }, { id: 6, name: 'Enfant' }, { id: 7, name: 'Petit-enfant' }, { id: 8, name: 'Autre' }, { id: 9, name: 'Vide' }],
    sections: [{ id: 15, parentId: 5, tableRef: 1, parentKey: 'record' }, { id: 16, parentId: 6, tableRef: 2, parentKey: 'record' }, { id: 17, parentId: 7, tableRef: 2, parentKey: 'record' }, { id: 18, parentId: 8, tableRef: 1, parentKey: 'record' }],
    pages: [{ viewRef: 8, pagePos: 5, indentation: 0 }, { viewRef: 6, pagePos: 2, indentation: 1 }, { viewRef: 5, pagePos: 1, indentation: 0 }, { viewRef: 7, pagePos: 3, indentation: 2 }, { viewRef: 6, pagePos: 9, indentation: 0 }, { viewRef: 9, pagePos: 4, indentation: 0 }],
    fields: [],
  });
  assert.deepEqual(s.pages.map(p => [p.name, p.indentation]), [['Parent', 0], ['Enfant', 1], ['Petit-enfant', 2], ['Vide', 0], ['Autre', 0]], 'dans l\'ordre des pages, une vue en double n\'est gardée qu\'une fois, une page vide reste');
  assert.deepEqual(s.pages[0].widgets.map(w => w.tableId), ['T']);
  const hiddenU = { tables: new Map([['T', { hidden: false }], ['U', { hidden: true }]]) };
  const visible = { tables: new Map([['T', { hidden: false }], ['U', { hidden: false }]]) };
  const store = (collapsed = []) => ({ state: { schema: s, collapsed: new Set(collapsed) } });
  assert.deepEqual(pageRows(store(), visible).map(r => [r.page.name, r.depth, r.hasChildren]), [['Parent', 0, true], ['Enfant', 1, true], ['Petit-enfant', 2, false], ['Vide', 0, false], ['Autre', 0, false]]);
  assert.deepEqual(pageRows(store([5]), visible).map(r => r.page.name), ['Parent', 'Vide', 'Autre'], 'une page repliée cache ses pages imbriquées');
  assert.deepEqual(pageRows(store([6]), visible).map(r => r.page.name), ['Parent', 'Enfant', 'Vide', 'Autre']);
  assert.deepEqual(pageRows(store(), hiddenU).map(r => r.page.name), ['Parent', 'Vide', 'Autre'], 'les pages dont une table est cachée n\'existent pas pour ce type d\'utilisateur');
});

test('pages : une page disparaît dès qu\'une de ses tables est cachée (mesuré dans Grist)', () => {
  const s = buildSchema({
    tables: [{ id: 1, tableId: 'T' }, { id: 2, tableId: 'U' }], columns: [{ id: 1, parentId: 1, colId: 'A' }, { id: 2, parentId: 2, colId: 'B' }],
    views: [{ id: 5, name: 'Double' }, { id: 6, name: 'Simple' }, { id: 7, name: 'Vide' }],
    sections: [{ id: 15, parentId: 5, tableRef: 1, parentKey: 'record' }, { id: 16, parentId: 5, tableRef: 2, parentKey: 'record' }, { id: 17, parentId: 6, tableRef: 1, parentKey: 'record' }],
    pages: [{ viewRef: 5, pagePos: 1, indentation: 0 }, { viewRef: 6, pagePos: 2, indentation: 0 }, { viewRef: 7, pagePos: 3, indentation: 0 }],
    fields: [],
  });
  const store = { state: { schema: s, collapsed: new Set() } };
  const sim = hiddenTables => ({ tables: new Map([['T', { hidden: hiddenTables.includes('T') }], ['U', { hidden: hiddenTables.includes('U') }]]) });
  assert.deepEqual(pageRows(store, sim([])).map(r => r.page.name), ['Double', 'Simple', 'Vide']);
  assert.deepEqual(pageRows(store, sim(['U'])).map(r => r.page.name), ['Simple', 'Vide'], 'une seule table cachée suffit à retirer la page à deux vues');
  assert.deepEqual(pageRows(store, sim(['T'])).map(r => r.page.name), ['Vide'], 'T cachée retire la page à deux vues et la page de T');
  assert.equal(isPageHidden(s.pages[2], sim(['T', 'U'])), false, 'une page vide reste');
  assert.equal(isPageHidden({ widgets: [{ tableId: 'Inconnue' }] }, sim([])), false, 'une table inconnue ne cache pas la page');
});

test('pages : l\'icône dit le genre de la vue, comme dans Grist', () => {
  const kind = k => pageGlyph({ widgets: [{ kind: k }] });
  assert.deepEqual(['record', 'single', 'detail', 'chart', 'form', 'custom', 'calendar'].map(kind), ['table', 'card', 'cardlist', 'chart', 'form', 'custom', 'calendar']);
  assert.equal(pageGlyph({ widgets: [] }), 'page', 'une page vide garde l\'icône des pages');
  assert.equal(kind('inconnu'), 'page');
  assert.equal(pageGlyph({ widgets: [{ kind: 'form' }, { kind: 'record' }] }), 'form', 'la première vue donne l\'icône');
});
