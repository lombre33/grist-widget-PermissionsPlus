// « Condition… » sur une colonne, de bout en bout dans un vrai Grist : on regarde le document comme le groupe « Stagiaires », on pose le choix que la fenêtre pose (colonne + condition sur
// la ligne), on valide, puis Grist est interrogé comme de vraies personnes — lecture, modification, ajout — et la simulation du widget doit dire la même chose.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as lab from './lab.mjs';
import { loadedStore, newRun, people, validateAndSettle } from './aides.mjs';
import { createStore } from '../../js/app/state/store.js';
import { changeList } from '../../js/app/actions/changes.js';
import { appliedByTable, itemText } from '../../js/acl/simulate/rules-applied.js';
import { combineConditions, groupSentence } from '../../js/acl/formula/condition.js';

const skip = !lab.enabled();
const run = newRun();
const STAG = { kind: 'group', value: 'Stagiaires', role: 'editors' };
const SECRET = { condition: '$Statut == "Secret"', conditionText: 'Statut est égal à « Secret »' };

// Le document : `stag` (groupe Stagiaires) et `rh` (groupe RH), quatre projets (le deuxième est « Secret »), tous deux éditeurs.
async function build(tag) {
  const { owner, stag, rh } = await people(`cc-${tag}-${run}`, ['owner', 'stag', 'rh']);
  const doc = await lab.newDoc(owner, `condition-colonne-${tag}-${run}`);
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
  await lab.share(owner, doc, { [stag.email]: 'editors', [rh.email]: 'editors' });
  const { port, store } = await loadedStore(owner, doc);
  store.set({ persona: { ...STAG } });
  return { owner, stag, rh, doc, port, store };
}

// Ce que pose la fenêtre « Condition… » d'une colonne (voir askChoice dans js/ui/float/choice-form.js).
const choiceOf = (store, effect) => ({
  effect,
  scope: 'column',
  tableId: 'Projets',
  colId: 'Salaire',
  audience: store.audience(),
  ...SECRET,
});
const patch = (who, doc, id, fields) => lab.patchRecords(who, doc, 'Projets', [{ id, fields }]).then(r => r.status);
const salaries = async (who, doc) => {
  const r = await lab.records(who, doc, 'Projets');
  return r.status === 200 ? r.json.records.map(x => x.fields.Salaire) : r.status;
};

test(
  'cacher la colonne sur les lignes « Secret » : Grist masque la case de cette ligne (« C ») pour les stagiaires seulement, la simulation dit pareil',
  { skip, timeout: 240000 },
  async () => {
    const { owner, stag, rh, doc, port, store } = await build('cache');
    store.addChoice(choiceOf(store, 'hide'));
    const sim = store.simulate().tables.get('Projets');
    assert.deepEqual(sim.hiddenColumns, [], 'la colonne reste');
    assert.deepEqual(sim.censored, { 2: ['Salaire'] }, 'la simulation masque la case de la ligne 2');
    const changes = changeList(store).filter(c => c.kind !== 'link'); // (relier la table des personnes est dit à part)
    assert.equal(changes.length, 1);
    assert.match(
      changes[0].text,
      /^Masquer la colonne « Salaire » de « Projets » \(sur les lignes où Statut est égal à « Secret »\) pour le groupe « Stagiaires »$/,
    );
    await validateAndSettle(store, port);

    assert.deepEqual(
      await salaries(stag, doc),
      [10, ['C'], 30, 40],
      'Grist : la case de la ligne « Secret » est masquée, les autres se lisent',
    );
    assert.deepEqual(await salaries(rh, doc), [10, 20, 30, 40], 'un autre groupe voit tout');
    assert.deepEqual(await salaries(owner, doc), [10, 20, 30, 40], 'les propriétaires aussi');
    assert.equal(await patch(stag, doc, 2, { Salaire: 99 }), 403, 'la case masquée ne se modifie pas');
    assert.equal(await patch(stag, doc, 1, { Salaire: 11 }), 200, 'une autre ligne reste modifiable');
    assert.equal(
      await patch(stag, doc, 2, { Nom: 'b2' }),
      200,
      'les autres colonnes de la ligne se modifient : seule la colonne est visée',
    );

    // Rouvert plus tard : la pastille dit les lignes avec les mots de la condition, et la rétablir retire la règle.
    const again = createStore(port);
    await again.load();
    await again.loadAllRows();
    again.set({ persona: { ...STAG } });
    const items = again.simulate().applied.get('Projets').items;
    assert.equal(items.length, 1);
    assert.equal(itemText(items[0]), 'Colonne Salaire cachée (sur les lignes où Statut est égal à « Secret »)');
    again.restoreItem(items[0]);
    await validateAndSettle(again, port);
    assert.deepEqual(await salaries(stag, doc), [11, 20, 30, 40], 'les stagiaires relisent la colonne entière');
  },
);

test(
  'interdire de modifier la colonne sur les lignes « Secret » : Grist refuse la modification de cette case seulement, on la lit toujours',
  { skip, timeout: 240000 },
  async () => {
    const { owner, stag, rh, doc, port, store } = await build('modif');
    store.addChoice(choiceOf(store, 'noupdate'));
    const sim = store.simulate().tables.get('Projets');
    assert.deepEqual(sim.readOnlyCells, { 2: ['Salaire'] });
    assert.deepEqual(sim.censored, {});
    await validateAndSettle(store, port);

    assert.deepEqual(await salaries(stag, doc), [10, 20, 30, 40], 'on lit toute la colonne');
    assert.equal(await patch(stag, doc, 2, { Salaire: 99 }), 403, 'Grist : la case de la ligne « Secret » ne se modifie pas');
    assert.equal(await patch(stag, doc, 1, { Salaire: 11 }), 200, 'une autre ligne : modifiable');
    assert.equal(await patch(stag, doc, 2, { Nom: 'b2' }), 200, 'les autres colonnes de la ligne : modifiables');
    // Une ligne qui devient « Secret » : la condition se relit à chaque modification (rec = la ligne telle qu'elle est avant).
    assert.equal(await patch(stag, doc, 3, { Statut: 'Secret' }), 200, 'changer le statut reste permis (la colonne visée est Salaire)');
    assert.equal(await patch(stag, doc, 3, { Salaire: 77 }), 403, 'la ligne 3 est « Secret » à présent : sa case Salaire est fermée');
    assert.equal(await patch(rh, doc, 2, { Salaire: 98 }), 200, "un autre groupe n'est pas touché");
    assert.equal(await patch(owner, doc, 2, { Salaire: 97 }), 200, 'les propriétaires non plus');
    const added = await lab.addRecords(stag, doc, 'Projets', [{ fields: { Nom: 'n', Salaire: 5, Statut: 'Secret' } }]);
    assert.equal(added.status, 200, "ajouter une ligne : inchangé (l'ajout se joue sur la table, pas sur la colonne)");

    // La liste des changements et la pastille parlent comme la fenêtre.
    const again = createStore(port);
    await again.load();
    await again.loadAllRows();
    again.set({ persona: { ...STAG } });
    const items = appliedByTable({ next: again.state.model, user: again.userOf(), people: again.people(), choices: [] }).get(
      'Projets',
    ).items;
    assert.equal(itemText(items[0]), 'Colonne Salaire non modifiable (sur les lignes où Statut est égal à « Secret »)');
  },
);

test(
  'une condition avec « au moins », « au plus » et un groupe entre parenthèses : Grist la lit comme la simulation (mêmes cases masquées)',
  { skip, timeout: 240000 },
  async () => {
    const { stag, rh, doc, port, store } = await build('groupe');
    // Salaire au plus 10, ou (Statut est « Secret » et Salaire au moins 20) : la ligne 1 (10) et la ligne 2 (Secret, 20) ; pas la ligne 3 (30, Ok), pas la 4 (40, Ok).
    const group = {
      join: 'or',
      items: [
        { colId: 'Salaire', op: 'lte', value: '10', kindOf: 'number', colLabel: 'Salaire' },
        {
          join: 'and',
          items: [
            { colId: 'Statut', op: 'eq', value: 'Secret', kindOf: 'text', colLabel: 'Statut' },
            { colId: 'Salaire', op: 'gte', value: '20', kindOf: 'number', colLabel: 'Salaire' },
          ],
        },
      ],
    };
    store.addChoice({
      ...choiceOf(store, 'hide'),
      condition: combineConditions(group),
      conditionText: groupSentence(group),
    });
    assert.deepEqual(store.simulate().tables.get('Projets').censored, { 1: ['Salaire'], 2: ['Salaire'] });
    await validateAndSettle(store, port);
    assert.deepEqual(
      await salaries(stag, doc),
      [['C'], ['C'], 30, 40],
      'Grist : les cases des lignes 1 et 2 sont masquées, pas les autres',
    );
    assert.deepEqual(await salaries(rh, doc), [10, 20, 30, 40], 'un autre groupe voit tout');
  },
);
