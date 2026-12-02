// Règles déjà là : le widget les lit, les garde, les complète (une colonne qui partage sa ressource avec d'autres s'en sépare
// sans rien perdre), les retire sur demande, et pose aussi « lecture seule ». Le tout vérifié par ce que Grist rend vraiment.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as lab from './lab.mjs';
import { newRun, people } from './aides.mjs';
import { restPort } from './rest-port.mjs';
import { createStore } from '../../js/app/store.js';
import { validate } from '../../js/app/apply.js';

const skip = !lab.enabled();
const run = newRun();

test('règles existantes : gardées, complétées, retirées ; lecture seule', { skip, timeout: 180000 }, async () => {
  const { owner, stag, rh, viewer } = await people(`ex-${run}`, ['owner', 'stag', 'rh', 'viewer']);
  const doc = await lab.newDoc(owner, `exist-${run}`);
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
    [
      'BulkAddRecord',
      'Personnes',
      [null, null, null],
      {
        Email: [stag.email, rh.email, viewer.email],
        Groupes: [
          ['L', 'Stagiaires'],
          ['L', 'RH'],
          ['L', 'RH'],
        ],
      },
    ],
    ['BulkAddRecord', 'Projets', [null, null], { Nom: ['A', 'B'], Salaire: [1, 2], Statut: ['Ok', 'Secret'] }],
    // Règles écrites à la main, comme dans la page « Règles d'accès » de Grist.
    ['AddRecord', '_grist_ACLResources', -1, { tableId: '*', colIds: '*' }],
    ['AddRecord', '_grist_ACLResources', -2, { tableId: 'Projets', colIds: 'Salaire,Statut' }],
    [
      'AddRecord',
      '_grist_ACLRules',
      null,
      {
        resource: -1,
        rulePos: 1,
        userAttributes: JSON.stringify({ name: 'Personne', tableId: 'Personnes', lookupColId: 'Email', charId: 'Email' }),
      },
    ],
    [
      'AddRecord',
      '_grist_ACLRules',
      null,
      { resource: -2, rulePos: 2, aclFormula: 'user.Access == VIEWER', permissionsText: '-R', memo: 'à la main' },
    ],
  ]);
  await lab.share(owner, doc, { [stag.email]: 'editors', [rh.email]: 'editors', [viewer.email]: 'viewers' });
  const port = await restPort(owner, doc);
  const fields = async (who, table = 'Projets') => Object.keys(((await lab.records(who, doc, table)).json.records[0] || {}).fields || {});

  const store = createStore(port);
  await store.load();
  assert.equal(store.state.link.attrName, 'Personne', 'le lien aux personnes est repris des règles existantes');
  assert.equal(store.pending().actions.length, 0);
  assert.deepEqual(await fields(viewer), ['Nom'], 'la règle à la main cache déjà Salaire et Statut aux lecteurs');

  // 1. Compléter : cacher Salaire au groupe Stagiaires (Salaire se sépare de la ressource « Salaire,Statut »).
  store.addChoice({
    effect: 'hide',
    scope: 'column',
    tableId: 'Projets',
    colId: 'Salaire',
    audience: { kind: 'group', value: 'Stagiaires' },
  });
  await store.loadAllRows();
  let result = await validate(store, port, { backup: false });
  assert.equal(result.ok, true, result.error);
  assert.deepEqual(await fields(viewer), ['Nom'], 'la règle des lecteurs vaut toujours pour les deux colonnes');
  assert.deepEqual(await fields(stag), ['Nom', 'Statut'], 'le stagiaire perd Salaire seulement');
  assert.deepEqual((await fields(rh)).sort(), ['Nom', 'Salaire', 'Statut']);

  // 2. La simulation relue de Grist dit la même chose.
  const fresh = createStore(port);
  await fresh.load();
  await fresh.loadAllRows();
  for (const [persona, expected] of [
    [{ kind: 'person', personId: fresh.people().rows.find(r => r.values.Email === stag.email).id }, ['Nom', 'Statut']],
    [{ kind: 'anon', role: 'viewers' }, ['Nom']],
  ]) {
    fresh.set({ persona });
    const v = fresh.simulate().tables.get('Projets');
    assert.deepEqual(
      ['Nom', 'Salaire', 'Statut'].filter(c => !v.hiddenColumns.includes(c)),
      expected,
    );
  }

  // 3. Retirer la règle existante à la main : les lecteurs revoient Salaire et Statut (sauf Salaire pour les stagiaires, ce qui ne les concerne pas).
  const handRule = fresh.state.model.resources.flatMap(r => r.rules).filter(r => r.memo === 'à la main');
  assert.ok(handRule.length >= 1);
  handRule.forEach(r => fresh.removeExisting(r.id));
  result = await validate(fresh, port, { backup: false });
  assert.equal(result.ok, true, result.error);
  assert.deepEqual((await fields(viewer)).sort(), ['Nom', 'Salaire', 'Statut']);
  assert.deepEqual(await fields(stag), ['Nom', 'Statut'], 'la règle du widget reste');

  // 4. Lecture seule : le groupe RH ne peut pas modifier la colonne Nom ; les autres peuvent.
  const third = createStore(port);
  await third.load();
  third.addChoice({ effect: 'readonly', scope: 'column', tableId: 'Projets', colId: 'Nom', audience: { kind: 'group', value: 'RH' } });
  third.addChoice({ effect: 'readonly', scope: 'table', tableId: 'Personnes', audience: { kind: 'group', value: 'Stagiaires' } });
  await third.loadAllRows();
  result = await validate(third, port, { backup: false });
  assert.equal(result.ok, true, result.error);
  const denied = await lab.patchRecords(rh, doc, 'Projets', [{ id: 1, fields: { Nom: 'zz' } }]);
  assert.notEqual(denied.status, 200, 'RH ne peut pas modifier Nom');
  const allowed = await lab.patchRecords(stag, doc, 'Projets', [{ id: 1, fields: { Nom: 'yy' } }]);
  assert.equal(allowed.status, 200, allowed.text);
  const addDenied = await lab.addRecords(stag, doc, 'Personnes', [{ fields: { Email: 'x@x.fr' } }]);
  assert.notEqual(addDenied.status, 200, 'les stagiaires ne peuvent pas ajouter de personne');
  const addAllowed = await lab.addRecords(rh, doc, 'Personnes', [{ fields: { Email: 'x@x.fr' } }]);
  assert.equal(addAllowed.status, 200, addAllowed.text);

  // La simulation dit « lecture seule » comme Grist.
  const last = createStore(port);
  await last.load();
  await last.loadAllRows();
  last.set({ persona: { kind: 'person', personId: last.people().rows.find(r => r.values.Email === stag.email).id } });
  const personnes = last.simulate().tables.get('Personnes');
  assert.equal(personnes.table.create, 'deny');
  assert.equal(personnes.table.update, 'deny');
});
