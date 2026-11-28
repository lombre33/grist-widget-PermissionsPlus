// Le parcours entier dans un vrai Grist, sans interface : lire, choisir, simuler, valider, relire, revenir en arrière.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as lab from './lab.mjs';
import { restPort } from './rest-port.mjs';
import { createStore } from '../../js/app/store.js';
import { checkBeforeApply, restoreActions, validate, verifyApplied } from '../../js/app/apply.js';
import { STORAGE_TABLE } from '../../js/app/storage.js';

const skip = !lab.enabled();
const run = Date.now().toString(36);
const mail = n => `${n}-${run}@example.com`;

test('parcours complet : choisir, simuler, valider, vérifier, revenir', { skip }, async () => {
  const owner = await lab.person(mail('owner'));
  const stag = await lab.person(mail('stag'));
  const rh = await lab.person(mail('rh'));
  const doc = await lab.newDoc(owner, `parcours-${run}`);
  await lab.apply(owner, doc, [
    ['AddTable', 'Personnes', [{ id: 'Email', type: 'Text' }, { id: 'Groupes', type: 'ChoiceList', widgetOptions: JSON.stringify({ choices: ['RH', 'Stagiaires'] }) }]],
    ['AddTable', 'Projets', [{ id: 'Nom', type: 'Text' }, { id: 'Salaire', type: 'Numeric' }, { id: 'Statut', type: 'Text' }]],
    ['BulkAddRecord', 'Personnes', [null, null], { Email: [stag.email, rh.email], Groupes: [['L', 'Stagiaires'], ['L', 'RH']] }],
    ['BulkAddRecord', 'Projets', [null, null], { Nom: ['a', 'b'], Salaire: [10, 20], Statut: ['Ok', 'Secret'] }],
  ]);
  await lab.share(owner, doc, { [stag.email]: 'editors', [rh.email]: 'editors' });
  const port = await restPort(owner, doc);
  const store = createStore(port);
  await store.load();
  assert.equal(store.state.link, null, 'pas encore de table des personnes reliée');
  assert.ok(store.state.schema.tables.has('Projets'));

  await store.setLink({ attrName: 'Personne', tableId: 'Personnes', lookupColId: 'Email', charId: 'Email' });
  assert.deepEqual(store.people().groups.map(g => g.value), ['RH', 'Stagiaires']);
  const stagRow = store.people().rows.find(r => r.values.Email === stag.email);
  store.addChoice({ effect: 'hide', scope: 'column', tableId: 'Projets', colId: 'Salaire', audience: { kind: 'group', value: 'Stagiaires' } });
  store.addChoice({ effect: 'hide', scope: 'rows', tableId: 'Projets', condition: '$Statut == "Secret"', audience: { kind: 'group', value: 'Stagiaires' } });

  await store.loadRows('Projets');
  store.set({ persona: { kind: 'person', personId: stagRow.id, role: 'editors' } });
  let sim = store.simulate();
  assert.deepEqual(sim.tables.get('Projets').hiddenColumns, ['Salaire']);
  assert.deepEqual(sim.tables.get('Projets').visibleRows, [1]);
  store.set({ persona: { kind: 'owner' } });
  sim = store.simulate();
  assert.deepEqual(sim.tables.get('Projets').hiddenColumns, []);

  const check = checkBeforeApply(store);
  assert.deepEqual(check.errors, []);
  const persisted = [];
  const result = await validate(store, port, { backup: true, label: 'essai', persist: p => persisted.push(p) });
  assert.equal(result.ok, true, result.error);
  assert.ok(result.summary.added >= 2);

  const verified = await verifyApplied(port, result.expected);
  assert.equal(verified.ok, true, JSON.stringify(verified));

  // Ce que Grist rend, vraiment.
  const asStag = await lab.records(stag, doc, 'Projets');
  assert.deepEqual(asStag.json.records.map(r => r.id), [1]);
  assert.ok(!('Salaire' in asStag.json.records[0].fields));
  const asRh = await lab.records(rh, doc, 'Projets');
  assert.deepEqual(asRh.json.records.map(r => r.id), [1, 2]);
  assert.equal((await lab.records(stag, doc, STORAGE_TABLE)).status === 200 && (await lab.records(stag, doc, STORAGE_TABLE)).json.records.length > 0, false, 'la table des sauvegardes est réservée aux propriétaires');

  // Recharger : les règles du widget sont relues, le brouillon est vide, la sauvegarde est là.
  const store2 = createStore(port);
  await store2.load();
  assert.equal(store2.state.link.attrName, 'Personne');
  assert.equal(store2.storage.items.filter(i => i.type === 'sauvegarde').length, 1);
  assert.equal(store2.pending().actions.length, 0, 'rien à appliquer : le document est à jour');

  // Revenir à la sauvegarde.
  const backup = store2.storage.items[0].content;
  const undo = restoreActions(store2.state, backup);
  await port.apply(undo);
  const back = await lab.records(stag, doc, 'Projets');
  assert.deepEqual(back.json.records.map(r => r.id), [1, 2]);
  assert.ok('Salaire' in back.json.records[0].fields);
});
