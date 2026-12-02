// Les icônes de l'aperçu, de bout en bout dans un vrai Grist : on regarde le document comme un type d'utilisateur, on clique
// (store.toggle fait ce que fait une icône), on valide, puis Grist est interrogé — lecture, modification, ajout, suppression.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as lab from './lab.mjs';
import { newRun, people } from './aides.mjs';
import { restPort } from './rest-port.mjs';
import { createStore } from '../../js/app/store.js';
import { validate } from '../../js/app/apply.js';
import { linkFor } from '../../js/app/people-setup.js';
import { effectState } from '../../js/app/effects.js';

const skip = !lab.enabled();
const run = newRun();

const idCondition = id => ({ condition: `$id == ${id}`, conditionText: `la ligne n° ${id}` });

test("icônes : cacher, empêcher d'ajouter, de modifier, de supprimer — table, colonne, ligne", { skip, timeout: 180000 }, async () => {
  const { owner, stag, rh, dehors } = await people(`ic-${run}`, ['owner', 'stag', 'rh', 'dehors']);
  const doc = await lab.newDoc(owner, `icones-${run}`);
  await lab.apply(owner, doc, [
    [
      'AddTable',
      'Personnes',
      [
        { id: 'Email', type: 'Text' },
        { id: 'Groupes', type: 'ChoiceList', widgetOptions: JSON.stringify({ choices: ['RH', 'Stagiaires'] }) },
      ],
    ],
    [
      'AddTable',
      'Projets',
      [
        { id: 'Nom', type: 'Text' },
        { id: 'Salaire', type: 'Numeric' },
        { id: 'Statut', type: 'Text' },
      ],
    ],
    ['AddTable', 'Interne', [{ id: 'Note', type: 'Text' }]],
    [
      'BulkAddRecord',
      'Personnes',
      [null, null],
      {
        Email: [stag.email, rh.email],
        Groupes: [
          ['L', 'Stagiaires'],
          ['L', 'RH'],
        ],
      },
    ],
    ['BulkAddRecord', 'Projets', [null, null, null], { Nom: ['a', 'b', 'c'], Salaire: [1, 2, 3], Statut: ['Ok', 'Secret', 'Ok'] }],
    ['AddRecord', 'Interne', null, { Note: 'n' }],
  ]);
  await lab.share(owner, doc, { [stag.email]: 'editors', [rh.email]: 'editors', [dehors.email]: 'editors' });
  const port = await restPort(owner, doc);
  const store = createStore(port);
  await store.load();
  await store.setLink(linkFor());
  await store.loadAllRows();

  // Regarder comme le groupe « Stagiaires », puis cliquer les icônes.
  store.set({ persona: { kind: 'group', value: 'Stagiaires', role: 'editors' } });
  assert.equal(store.toggle({ effect: 'hide', scope: 'column', tableId: 'Projets', colId: 'Salaire' }), 'added');
  assert.equal(store.toggle({ effect: 'noupdate', scope: 'column', tableId: 'Projets', colId: 'Nom' }), 'added');
  assert.equal(store.toggle({ effect: 'nocreate', scope: 'table', tableId: 'Projets' }), 'added');
  assert.equal(store.toggle({ effect: 'nodelete', scope: 'table', tableId: 'Projets' }), 'added');
  assert.equal(store.toggle({ effect: 'hide', scope: 'rows', tableId: 'Projets', rowId: 2, ...idCondition(2) }), 'added');
  assert.equal(store.toggle({ effect: 'noupdate', scope: 'rows', tableId: 'Projets', rowId: 3, ...idCondition(3) }), 'added');
  // Un deuxième clic retire le choix ; un troisième le remet.
  assert.equal(store.toggle({ effect: 'nodelete', scope: 'table', tableId: 'Projets' }), 'removed');
  assert.equal(store.toggle({ effect: 'nodelete', scope: 'table', tableId: 'Projets' }), 'added');
  // Un autre type d'utilisateur : les personnes connectées mais absentes de la table.
  store.set({ persona: { kind: 'outsider', role: 'editors' } });
  assert.equal(store.toggle({ effect: 'hide', scope: 'table', tableId: 'Interne' }), 'added');
  assert.equal(store.state.draft.choices.length, 7);

  // L'aperçu dit déjà ce que les icônes ont posé.
  store.set({ persona: { kind: 'group', value: 'Stagiaires', role: 'editors' } });
  let sim = store.simulate();
  const at = spec => effectState(sim, spec);
  assert.equal(at({ effect: 'hide', scope: 'column', tableId: 'Projets', colId: 'Salaire' }), 'on');
  assert.equal(at({ effect: 'noupdate', scope: 'column', tableId: 'Projets', colId: 'Nom' }), 'on');
  assert.equal(
    at({ effect: 'noupdate', scope: 'column', tableId: 'Projets', colId: 'Statut' }),
    'mixed',
    'Statut : modifiable, sauf sur la ligne 3',
  );
  assert.equal(at({ effect: 'nocreate', scope: 'table', tableId: 'Projets' }), 'on');
  assert.equal(at({ effect: 'nodelete', scope: 'table', tableId: 'Projets' }), 'on');
  assert.equal(at({ effect: 'noupdate', scope: 'table', tableId: 'Projets' }), 'mixed', 'une colonne seulement est en lecture seule');
  assert.equal(at({ effect: 'hide', scope: 'rows', tableId: 'Projets', rowId: 2 }), 'on');
  assert.equal(at({ effect: 'noupdate', scope: 'rows', tableId: 'Projets', rowId: 3 }), 'on');
  assert.equal(at({ effect: 'noupdate', scope: 'rows', tableId: 'Projets', rowId: 1 }), 'mixed');
  assert.equal(
    at({ effect: 'hide', scope: 'table', tableId: 'Interne' }),
    'off',
    'cette règle vise les personnes absentes de la table, pas le groupe',
  );
  // Déjà bloqué par une autre règle : on le dit au lieu de poser un doublon.
  assert.equal(
    store.toggle({ effect: 'hide', scope: 'column', tableId: 'Projets', colId: 'Salaire' }),
    'removed',
    'le choix du brouillon se retire',
  );
  assert.equal(store.toggle({ effect: 'hide', scope: 'column', tableId: 'Projets', colId: 'Salaire' }), 'added');

  const result = await validate(store, port, { backup: false });
  assert.equal(result.ok, true, result.error);

  // Ce que Grist rend vraiment.
  const rowsOf = async who => (await lab.records(who, doc, 'Projets')).json.records;
  const asStag = await rowsOf(stag);
  assert.deepEqual(
    asStag.map(r => r.id),
    [1, 3],
    'la ligne 2 est cachée',
  );
  assert.ok(!('Salaire' in asStag[0].fields), 'Salaire est cachée');
  assert.equal(
    (await lab.patchRecords(stag, doc, 'Projets', [{ id: 1, fields: { Nom: 'zz' } }])).status,
    403,
    'Nom : modification interdite',
  );
  assert.equal(
    (await lab.patchRecords(stag, doc, 'Projets', [{ id: 3, fields: { Statut: 'zz' } }])).status,
    403,
    'ligne 3 : modification interdite',
  );
  assert.equal(
    (await lab.patchRecords(stag, doc, 'Projets', [{ id: 1, fields: { Statut: 'modifié' } }])).status,
    200,
    'ligne 1, Statut : modification permise',
  );
  assert.equal((await lab.addRecords(stag, doc, 'Projets', [{ fields: { Statut: 'x' } }])).status, 403, 'ajout interdit');
  assert.equal((await lab.deleteRows(stag, doc, 'Projets', [1])).status, 403, 'suppression interdite');
  assert.equal((await lab.records(stag, doc, 'Interne')).status, 200, 'les stagiaires voient Interne');
  assert.equal((await lab.records(dehors, doc, 'Interne')).status, 403, 'les personnes absentes de la table ne voient pas Interne');

  // Les autres ne sont pas touchés.
  assert.deepEqual(
    (await rowsOf(rh)).map(r => r.id),
    [1, 2, 3],
  );
  assert.ok('Salaire' in (await rowsOf(rh))[0].fields);
  assert.equal((await lab.patchRecords(rh, doc, 'Projets', [{ id: 1, fields: { Nom: 'rh' } }])).status, 200);
  assert.equal((await lab.addRecords(rh, doc, 'Projets', [{ fields: { Nom: 'n' } }])).status, 200);
  assert.equal((await lab.deleteRows(rh, doc, 'Projets', [4])).status, 200);

  // La simulation relue de Grist redit la même chose, et un clic sur une icône déjà active retire la règle (rechargée).
  const fresh = createStore(port);
  await fresh.load();
  await fresh.loadAllRows();
  fresh.set({ persona: { kind: 'group', value: 'Stagiaires', role: 'editors' } });
  sim = fresh.simulate();
  assert.deepEqual(sim.tables.get('Projets').hiddenColumns, ['Salaire']);
  assert.deepEqual(sim.tables.get('Projets').removedRows, [2]);
  assert.equal(sim.tables.get('Projets').table.create, 'deny');
  assert.equal(sim.tables.get('Projets').table.delete, 'deny');
  assert.equal(
    fresh.toggle({ effect: 'hide', scope: 'column', tableId: 'Projets', colId: 'Salaire' }),
    'blocked',
    "une règle déjà posée : on l'indique, on n'en pose pas une deuxième",
  );
  assert.match(fresh.state.notice.text, /règle du document/);
});
