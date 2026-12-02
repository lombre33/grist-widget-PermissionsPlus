// « Rien sauf ça », de bout en bout dans un vrai Grist : on regarde le document comme le groupe « Stagiaires », on clique (store.toggle fait ce que fait un bouton de la barre),
// on valide, puis Grist est interrogé comme de vraies personnes — lecture, modification, ajout, suppression — et la simulation du widget doit dire la même chose.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as lab from './lab.mjs';
import { newRun, people, validateAndSettle, wait } from './aides.mjs';
import { restPort } from './rest-port.mjs';
import { createStore } from '../../js/app/store.js';
import { linkFor } from '../../js/app/people-setup.js';
import { changeList } from '../../js/app/changes.js';
import { effectState } from '../../js/app/effects.js';
import { cellCondition, conditionFormula } from '../../js/acl/condition.js';

const skip = !lab.enabled();
const run = newRun();
const STAG = { kind: 'group', value: 'Stagiaires', role: 'editors' };
const idCondition = id => ({ condition: `$id == ${id}`, conditionText: `la ligne n° ${id}`, rowId: id });

// Le document : les personnes `stag` (groupe Stagiaires) et `rh` (groupe RH), quatre projets (le deuxième est « Secret »), tous deux éditeurs.
async function build(tag) {
  const { owner, stag, rh, dehors } = await people(`so-${tag}-${run}`, ['owner', 'stag', 'rh', 'dehors']);
  const doc = await lab.newDoc(owner, `seulement-${tag}-${run}`);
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
      [null, null],
      {
        Email: [stag.email, rh.email],
        Groupes: [
          ['L', 'Stagiaires'],
          ['L', 'RH'],
        ],
      },
    ],
    [
      'BulkAddRecord',
      'Projets',
      [null, null, null, null],
      { Nom: ['a', 'b', 'c', 'd'], Salaire: [10, 20, 30, 40], Statut: ['Ok', 'Secret', 'Ok', 'Ok'] },
    ],
  ]);
  await lab.share(owner, doc, { [stag.email]: 'editors', [rh.email]: 'editors', [dehors.email]: 'editors' });
  const port = await restPort(owner, doc);
  const store = createStore(port);
  await store.load();
  await store.setLink(linkFor());
  await store.loadAllRows();
  store.set({ persona: { ...STAG } });
  return { owner, stag, rh, dehors, doc, port, store };
}

const fresh = async (port, persona = STAG) => {
  const store = createStore(port);
  await store.load();
  await store.loadAllRows();
  store.set({ persona: { ...persona } });
  return store;
};
const update = (who, doc, id, fields = { Nom: `par-${who.email.split('-')[0]}` }) =>
  lab.patchRecords(who, doc, 'Projets', [{ id, fields }]).then(r => r.status);
const rowsOf = async (who, doc) => {
  const r = await lab.records(who, doc, 'Projets');
  return r.status === 200 ? r.json.records : r.status;
};
const idsOf = async (who, doc) => {
  const rows = await rowsOf(who, doc);
  return Array.isArray(rows) ? rows.map(r => r.id) : rows;
};
const keysOf = async (who, doc) => {
  const rows = await rowsOf(who, doc);
  return Array.isArray(rows) ? Object.keys(rows[0].fields) : rows;
};

test(
  "des lignes : « modifier seulement ici » sur la ligne 2, puis la ligne 3 — Grist refuse la modification ailleurs, rien d'autre ne change",
  { skip, timeout: 240000 },
  async () => {
    const { owner, stag, rh, doc, port, store } = await build('mod');
    assert.equal(store.toggle({ effect: 'onlyupdate', scope: 'rows', tableId: 'Projets', ...idCondition(2) }), 'added');
    assert.equal(
      effectState(store.simulate(), { effect: 'onlyupdate', scope: 'rows', tableId: 'Projets', ...idCondition(2) }),
      'on',
      "le bouton s'allume",
    );
    assert.equal(
      store.toggle({ effect: 'onlyupdate', scope: 'rows', tableId: 'Projets', ...idCondition(2) }),
      'removed',
      'un deuxième clic le retire',
    );
    assert.equal(store.toggle({ effect: 'onlyupdate', scope: 'rows', tableId: 'Projets', ...idCondition(2) }), 'added');
    // La simulation, avant d'appliquer.
    const sim = store.simulate().tables.get('Projets');
    assert.deepEqual(Object.fromEntries(Object.entries(sim.rowAccess).map(([id, a]) => [id, a.update])), {
      1: 'deny',
      2: 'allow',
      3: 'deny',
      4: 'deny',
    });
    assert.equal(store.state.draft.choices.length, 1);
    await validateAndSettle(store, port);

    assert.equal(await update(stag, doc, 2), 200, 'la ligne 2 : modifiable');
    for (const id of [1, 3, 4]) assert.equal(await update(stag, doc, id), 403, `la ligne ${id} : modification refusée`);
    assert.equal((await lab.addRecords(stag, doc, 'Projets', [{ fields: { Nom: 'z' } }])).status, 200, 'ajouter : inchangé');
    assert.equal(await update(stag, doc, 5), 403, 'une ligne ajoutée plus tard ne répond pas à la condition : elle reste fermée');
    assert.deepEqual(await idsOf(stag, doc), [1, 2, 3, 4, 5], 'on voit toujours tout');
    assert.equal(await update(rh, doc, 1), 200, "un autre groupe n'est pas touché");
    assert.equal(await update(owner, doc, 1), 200, 'les propriétaires non plus');
    assert.equal((await lab.deleteRows(stag, doc, 'Projets', [4])).status, 200, 'supprimer : inchangé');

    // La ligne 3 s'ajoute : « celle-ci ou celle-là ».
    const next = await fresh(port);
    assert.equal(next.toggle({ effect: 'onlyupdate', scope: 'rows', tableId: 'Projets', ...idCondition(3) }), 'added');
    assert.deepEqual(
      Object.values(next.simulate().tables.get('Projets').rowAccess).map(a => a.update),
      ['deny', 'allow', 'allow', 'deny'],
      'la ligne 2 (document) et la ligne 3 (brouillon)',
    );
    const counts = next.rulesView().counts;
    assert.deepEqual(
      [counts.new, counts.mod],
      [0, 1],
      "la règle du document s'élargit : une seule règle, modifiée, pas deux refus qui se cumuleraient",
    );
    assert.equal(changeList(next).length, 1);
    assert.match(changeList(next)[0].text, /en plus de ce que la règle du document gardait déjà/);
    await validateAndSettle(next, port);
    assert.equal(await update(stag, doc, 2), 200);
    assert.equal(await update(stag, doc, 3), 200, 'la ligne 3 est modifiable à son tour');
    assert.equal(await update(stag, doc, 1), 403);
  },
);

test(
  'des lignes : « voir seulement » les lignes dont le statut vaut « Ok » (une case cliquée) — lecture, ajout, modification et suppression ailleurs refusés comme « Cacher »',
  { skip, timeout: 240000 },
  async () => {
    const { owner, stag, rh, doc, port, store } = await build('voir');
    const statut = store.state.schema.tables.get('Projets').columns.find(c => c.colId === 'Statut');
    const { cond, text } = cellCondition(statut, 'Ok', null);
    const spec = {
      effect: 'onlyread',
      scope: 'rows',
      tableId: 'Projets',
      condition: conditionFormula(cond, store.people().attrName),
      conditionText: text,
    };
    assert.equal(store.toggle(spec), 'added');
    assert.deepEqual(store.simulate().tables.get('Projets').visibleRows, [1, 3, 4]);
    await validateAndSettle(store, port);

    assert.deepEqual(await idsOf(stag, doc), [1, 3, 4], 'Grist : la ligne « Secret » a disparu pour les stagiaires');
    assert.equal(await update(stag, doc, 1), 200, 'une ligne gardée reste modifiable');
    assert.equal(await update(stag, doc, 2), 403, 'la ligne cachée ne se modifie pas non plus');
    assert.equal((await lab.deleteRows(stag, doc, 'Projets', [2])).status, 403, 'ni ne se supprime');
    assert.equal(
      (await lab.addRecords(stag, doc, 'Projets', [{ fields: { Nom: 'n', Statut: 'Secret' } }])).status,
      403,
      "une ligne neuve qui n'a pas ce statut est refusée",
    );
    assert.equal(
      (await lab.addRecords(stag, doc, 'Projets', [{ fields: { Nom: 'n', Statut: 'Ok' } }])).status,
      200,
      "une ligne neuve qui l'a est acceptée",
    );
    assert.deepEqual(await idsOf(rh, doc), [1, 2, 3, 4, 5], 'un autre groupe voit tout');
    assert.deepEqual(await idsOf(owner, doc), [1, 2, 3, 4, 5]);

    // Une fois dans le document, le widget retrouve le motif : la pastille dit « seulement », rien d'autre.
    const again = await fresh(port);
    const applied = again.simulate().applied.get('Projets');
    assert.deepEqual(applied.flags, []);
    assert.deepEqual(
      applied.items.map(i => [i.effect, i.conditionText]),
      [['onlyread', 'Statut est égal à « Ok »']],
    );
    assert.equal(again.toggle(spec), 'blocked', 'déjà posé par une règle du document');
    assert.match(again.state.notice.text, /règle du document/);
    // Rétablir la pastille retire la règle : tout revient.
    again.restoreItem(applied.items[0]);
    await validateAndSettle(again, port);
    assert.deepEqual(await idsOf(stag, doc), [1, 2, 3, 4, 5], 'les stagiaires revoient tout');
  },
);

test(
  'une règle déjà là qui cache des lignes garde la main : « voir seulement la ligne 2 » ne rouvre pas une ligne cachée',
  { skip, timeout: 240000 },
  async () => {
    const { stag, doc, port, store } = await build('garde');
    store.addChoice({
      effect: 'hide',
      scope: 'rows',
      tableId: 'Projets',
      condition: '$Statut == "Secret"',
      conditionText: 'Statut est égal à « Secret »',
      audience: { kind: 'group', value: 'Stagiaires' },
    });
    await validateAndSettle(store, port);
    assert.deepEqual(await idsOf(stag, doc), [1, 3, 4]);
    const next = await fresh(port);
    assert.equal(next.toggle({ effect: 'onlyread', scope: 'rows', tableId: 'Projets', ...idCondition(2) }), 'added');
    await validateAndSettle(next, port);
    assert.deepEqual(await idsOf(stag, doc), [], 'la ligne 2 est « Secret » : la règle existante la cache toujours, le reste est fermé');
  },
);

test(
  'une colonne : « modifier seulement ici » sur Nom — les autres colonnes passent en lecture seule, une colonne ajoutée plus tard reste fermée',
  { skip, timeout: 240000 },
  async () => {
    const { owner, stag, rh, doc, port, store } = await build('col');
    assert.equal(store.toggle({ effect: 'onlyupdate', scope: 'column', tableId: 'Projets', colId: 'Nom' }), 'added');
    assert.equal(store.toggle({ effect: 'onlyupdate', scope: 'column', tableId: 'Projets', colId: 'Nom' }), 'removed');
    assert.equal(store.toggle({ effect: 'onlyupdate', scope: 'column', tableId: 'Projets', colId: 'Nom' }), 'added');
    const sim = store.simulate().tables.get('Projets');
    assert.deepEqual(
      ['Nom', 'Salaire', 'Statut'].map(c => sim.colState[c].update),
      ['allow', 'deny', 'deny'],
    );
    // Le widget pose deux règles (le droit de la colonne, le refus du reste) mais ne compte qu'un changement.
    assert.equal(store.rulesView().counts.new, 2);
    assert.equal(changeList(store).filter(c => c.kind !== 'link').length, 1, 'un geste, un changement (hors le lien aux personnes)');
    await validateAndSettle(store, port);

    assert.equal(await update(stag, doc, 1, { Nom: 'x' }), 200, 'Nom : modifiable');
    assert.equal(await update(stag, doc, 1, { Salaire: 1 }), 403, 'Salaire : en lecture seule');
    assert.equal(await update(stag, doc, 1, { Statut: 'x' }), 403, 'Statut : en lecture seule');
    assert.equal(await update(stag, doc, 1, { Nom: 'y', Salaire: 2 }), 403, 'les deux à la fois : refusé');
    assert.deepEqual(await keysOf(stag, doc), ['Nom', 'Salaire', 'Statut'], 'on voit toujours tout');
    assert.equal(await update(rh, doc, 1, { Salaire: 3 }), 200, "un autre groupe n'est pas touché");
    assert.equal(await update(owner, doc, 1, { Salaire: 4 }), 200);
    await lab.apply(owner, doc, [['AddColumn', 'Projets', 'Nouvelle', { type: 'Text' }]]);
    await wait(1500);
    assert.equal(await update(stag, doc, 1, { Nouvelle: 'x' }), 403, 'une colonne ajoutée plus tard reste fermée');
    assert.equal(await update(rh, doc, 1, { Nouvelle: 'x' }), 200);

    // Relu depuis Grist : les deux règles forment un seul « Modifiable seulement : colonne Nom ».
    const again = await fresh(port);
    const applied = again.simulate().applied.get('Projets');
    assert.deepEqual(applied.flags, [], "le refus du reste ne s'affiche pas en plus");
    assert.deepEqual(
      applied.items.map(i => [i.effect, i.colId, i.partial]),
      [['onlyupdate', 'Nom', false]],
    );
    assert.equal(effectState(again.simulate(), { effect: 'onlyupdate', scope: 'column', tableId: 'Projets', colId: 'Nom' }), 'on');
    // Rétablir la pastille retire la règle de la colonne et le refus du reste : Salaire se modifie de nouveau.
    again.restoreItem(applied.items[0]);
    assert.equal(again.state.draft.removed.length, 2, 'les deux règles partent, pas seulement la première');
    await validateAndSettle(again, port);
    assert.equal(await update(stag, doc, 1, { Salaire: 5 }), 200, 'tout revient');
  },
);

test(
  'une colonne : « voir seulement » deux colonnes, et « modifier » une seule — un seul refus du reste, les autres colonnes disparaissent',
  { skip, timeout: 240000 },
  async () => {
    const { stag, rh, doc, port, store } = await build('cols');
    for (const [effect, colId] of [
      ['onlyread', 'Nom'],
      ['onlyread', 'Statut'],
      ['onlyupdate', 'Nom'],
    ])
      assert.equal(store.toggle({ effect, scope: 'column', tableId: 'Projets', colId }), 'added');
    assert.equal(store.rulesView().counts.new, 4, 'trois droits de colonne et un seul refus du reste');
    assert.deepEqual(store.simulate().tables.get('Projets').hiddenColumns, ['Salaire']);
    await validateAndSettle(store, port);

    assert.deepEqual(await keysOf(stag, doc), ['Nom', 'Statut'], 'Grist : la colonne Salaire a disparu pour les stagiaires');
    assert.deepEqual(await keysOf(rh, doc), ['Nom', 'Salaire', 'Statut']);
    assert.equal(await update(stag, doc, 1, { Nom: 'x' }), 200);
    assert.equal(await update(stag, doc, 1, { Statut: 'x' }), 403, 'Statut se voit, ne se modifie pas');
    const again = await fresh(port);
    assert.deepEqual(
      again
        .simulate()
        .applied.get('Projets')
        .items.map(i => `${i.effect}:${i.colId}`)
        .sort(),
      ['onlyread:Nom', 'onlyread:Statut', 'onlyupdate:Nom'],
    );
    assert.deepEqual(again.simulate().tables.get('Projets').hiddenColumns, ['Salaire']);
  },
);

test(
  '« Cacher » et « Voir seulement ici » sur le même endroit se remplacent, ils ne se contredisent pas',
  { skip, timeout: 240000 },
  async () => {
    const { store } = await build('clash');
    assert.equal(store.toggle({ effect: 'hide', scope: 'column', tableId: 'Projets', colId: 'Nom' }), 'added');
    assert.equal(store.toggle({ effect: 'onlyread', scope: 'column', tableId: 'Projets', colId: 'Nom' }), 'added');
    assert.deepEqual(
      store.state.draft.choices.map(c => c.effect),
      ['onlyread'],
      'le choix précédent est remplacé',
    );
    assert.match(store.state.notice.text, /remplacé/);
    assert.equal(store.toggle({ effect: 'hide', scope: 'column', tableId: 'Projets', colId: 'Nom' }), 'added');
    assert.deepEqual(
      store.state.draft.choices.map(c => c.effect),
      ['hide'],
    );
    store.undo();
    assert.deepEqual(
      store.state.draft.choices.map(c => c.effect),
      ['onlyread'],
      'et « Annuler » rend le choix remplacé',
    );
  },
);
