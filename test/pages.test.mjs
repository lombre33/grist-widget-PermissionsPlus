import test from 'node:test';
import assert from 'node:assert/strict';
import { widgetState } from '../js/ui/pages-view.js';
import { buildSchema } from '../js/grist/schema.js';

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

test('formulaire : il faut pouvoir ajouter', () => {
  assert.match(widgetState({ fields: ['A'], kind: 'form' }, view({ table: { read: 'allow', create: 'deny', update: 'allow' } }), table).text, /inutilisable/);
  assert.equal(widgetState({ fields: ['A'], kind: 'form' }, view(), table).text, 'Visible');
});

test('widget personnalisé : une remarque sur son niveau d\'accès', () => {
  assert.match(widgetState({ fields: [], kind: 'custom', custom: true }, view(), table).notes.join(' '), /niveau d'accès/);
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
