// La recherche du volet de gauche (js/app/pages/nav-filter.js) : un champ, des mots tous présents, sans casse ni accents ; l'arbre garde les pages parentes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { filterHiddenPages, filterPageRows, matcher, normalize } from '../js/app/pages/nav-filter.js';

const row = (name, depth, tables = []) => ({
  page: { name, widgets: tables.map(tableId => ({ tableId })) },
  depth,
  hasChildren: false,
  collapsed: true,
});
const names = rows => rows.map(r => r.page.name);

test('sans casse ni accents, tous les mots doivent y être', () => {
  assert.equal(normalize('Été  « Déjà »'), 'ete  « deja »');
  const m = matcher('projet suivi');
  assert.ok(m('Suivi Projet'));
  assert.ok(m('SUIVI des projets 2027'));
  assert.ok(!m('Suivi'));
  assert.ok(matcher('éq')('Équipe'));
});

test('une recherche vide ou faite d’espaces garde tout', () => {
  assert.ok(matcher('')('n’importe quoi'));
  assert.ok(matcher('   ')('n’importe quoi'));
});

test('les pages gardées : par leur nom ou par une de leurs tables ; les pages parentes restent, dépliées', () => {
  const rows = [
    row('Accueil', 0),
    row('Suivi', 0, ['Projets']),
    row('Détails', 1, ['Postes']),
    row('Archives', 1, ['Vieux']),
    row('Annuaire', 0, ['Personnes']),
  ];
  const kept = filterPageRows(rows, matcher('poste'));
  assert.deepEqual(
    names(kept),
    ['Suivi', 'Détails'],
    'la page Détails montre la table Postes ; sa page parente Suivi reste pour que l’arbre se lise',
  );
  assert.deepEqual(
    kept.map(r => [r.hasChildren, r.collapsed]),
    [
      [true, false],
      [false, false],
    ],
  );
  assert.deepEqual(names(filterPageRows(rows, matcher('annu'))), ['Annuaire']);
  assert.deepEqual(names(filterPageRows(rows, matcher('accueil'))), ['Accueil']);
  assert.deepEqual(names(filterPageRows(rows, matcher('rien'))), []);
  assert.deepEqual(names(filterPageRows(rows, matcher(''))), names(rows), 'sans recherche tout reste');
});

test('une page sous deux niveaux garde toute sa chaîne de pages parentes, et pas ses sœurs', () => {
  const rows = [row('A', 0), row('B', 1), row('C', 2, ['Cible']), row('D', 2), row('E', 1)];
  assert.deepEqual(names(filterPageRows(rows, matcher('cible'))), ['A', 'B', 'C']);
});

test('les pages cachées : par le nom ou par une table cachée', () => {
  const list = [
    { page: { name: 'Budget' }, why: 'table', tables: ['Salaires'] },
    { page: { name: 'RH' }, why: 'branch' },
    { page: { name: '' }, why: 'table', tables: ['Secret'] },
  ];
  assert.deepEqual(
    filterHiddenPages(list, matcher('salaire')).map(x => x.page.name),
    ['Budget'],
  );
  assert.deepEqual(
    filterHiddenPages(list, matcher('rh')).map(x => x.page.name),
    ['RH'],
  );
  assert.deepEqual(filterHiddenPages(list, matcher('sans titre')).length, 1, 'une page sans nom se cherche par « Sans titre »');
  assert.equal(filterHiddenPages(list, matcher('')).length, 3);
});
