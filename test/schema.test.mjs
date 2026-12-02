import test from 'node:test';
import assert from 'node:assert/strict';
import { buildSchema, findPeopleLink, groupColumnCandidates, groupsOf } from '../js/grist/schema.js';

const meta = {
  tables: [
    { id: 1, tableId: 'Personnes' },
    { id: 2, tableId: 'Projets' },
    { id: 3, tableId: 'Projets_summary_Statut', summarySourceTable: 2 },
  ],
  columns: [
    { id: 1, parentId: 1, colId: 'Email', type: 'Text', parentPos: 1 },
    { id: 2, parentId: 1, colId: 'Groupes', type: 'ChoiceList', parentPos: 2, widgetOptions: '{"choices":["RH","Stagiaires"]}' },
    { id: 3, parentId: 2, colId: 'Nom', type: 'Text', parentPos: 1 },
    { id: 4, parentId: 2, colId: 'manualSort', type: 'ManualSortPos', parentPos: 2 },
    { id: 5, parentId: 2, colId: 'gristHelper_Display', type: 'Any', parentPos: 3 },
  ],
  views: [
    { id: 10, name: 'Projets' },
    { id: 11, name: 'Brouillon' },
  ],
  sections: [
    { id: 20, parentId: 10, tableRef: 2, parentKey: 'record', title: '', rawViewSectionRef: 99 },
    { id: 21, parentId: 10, tableRef: 2, parentKey: 'custom', title: 'Carte', rawViewSectionRef: 99 },
    { id: 22, parentId: 11, tableRef: 1, parentKey: 'record', title: '', rawViewSectionRef: 22 },
  ],
  pages: [{ viewRef: 10, pagePos: 1 }],
};

test('schéma : tables, colonnes visibles, pages et widgets', () => {
  const s = buildSchema(meta);
  assert.deepEqual(
    s.tables.get('Projets').columns.map(c => c.colId),
    ['Nom'],
  );
  assert.deepEqual(s.tables.get('Projets').pages, ['Projets']);
  assert.equal(s.tables.get('Projets_summary_Statut').summary, true);
  assert.equal(s.widgets.length, 2, 'la vue brute (rawViewSectionRef = soi) est écartée');
  assert.equal(s.widgets.find(w => w.custom).title, 'Carte');
  assert.deepEqual(s.tables.get('Personnes').columns[1].choices, ['RH', 'Stagiaires']);
});

test('personnes et groupes', () => {
  const s = buildSchema(meta);
  const link = findPeopleLink({
    userAttributes: [{ name: 'Personne', tableId: 'Personnes', lookupColId: 'Email', charId: 'Email', id: 7 }],
  });
  assert.equal(link.attrName, 'Personne');
  const cands = groupColumnCandidates(s.tables.get('Personnes'), s);
  assert.equal(cands[0].colId, 'Groupes');
  assert.deepEqual(
    groupsOf(cands[0], () => []).groups.map(g => g.value),
    ['RH', 'Stagiaires'],
  );
  const refCol = { colId: 'Eq', type: 'RefList:Equipes', choices: [] };
  const g = groupsOf(refCol, () => [
    { id: 4, Nom: 'Compta' },
    { id: 5, Nom: 'Achats' },
  ]);
  assert.equal(g.type, 'RefList');
  assert.deepEqual(g.groups, [
    { value: 4, label: 'Compta' },
    { value: 5, label: 'Achats' },
  ]);
});
