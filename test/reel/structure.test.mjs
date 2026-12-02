// La structure, de bout en bout dans un vrai Grist : le widget lit l'état (ouverte aux éditeurs), pose la règle « user.Access != OWNER → -S » par le chemin habituel
// (brouillon, validation), la relit, la retire ; et ce que les éditeurs peuvent faire vraiment (colonne, formule, table, page) est comparé à ce que le widget en dit.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as lab from './lab.mjs';
import { restPort } from './rest-port.mjs';
import { createStore } from '../../js/app/store.js';
import { validate } from '../../js/app/apply.js';

const skip = !lab.enabled();
const run = Date.now().toString(36);
const wait = ms => new Promise(r => setTimeout(r, ms));

test(
  'structure : lue, réservée aux propriétaires, rouverte ; ce que les éditeurs peuvent faire le confirme',
  { skip, timeout: 240000 },
  async () => {
    const owner = await lab.person(`o-sr-${run}@example.com`);
    const ed = await lab.person(`e-sr-${run}@example.com`);
    const doc = await lab.newDoc(owner, `structure-${run}`);
    await lab.apply(owner, doc, [
      [
        'AddTable',
        'T',
        [
          { id: 'Nom', type: 'Text' },
          { id: 'Salaire', type: 'Numeric' },
        ],
      ],
      ['AddRecord', 'T', null, { Nom: 'a', Salaire: 100 }],
    ]);
    await lab.share(owner, doc, { [ed.email]: 'editors' });
    const port = await restPort(owner, doc);
    const store = createStore(port);
    await store.load();

    // Le document n'a aucune règle : la structure est ouverte aux éditeurs, et le widget le dit (lu dans les règles, pas supposé).
    assert.equal(store.structure().saved.locked, false);
    store.set({ persona: { kind: 'role', value: 'editors', role: 'editors' } });
    assert.equal(store.simulate().structure, 'allow');
    // On cache Salaire aux éditeurs (validé), puis un éditeur le lit quand même par une colonne de formule : c'est le risque que le widget dit.
    assert.equal(store.toggle({ effect: 'hide', scope: 'column', tableId: 'T', colId: 'Salaire' }), 'added');
    assert.equal((await validate(store, port, { backup: false })).ok, true);
    await wait(2500);
    const asEditor = async actions => (await ed.post(`/api/docs/${doc}/apply`, actions)).status;
    const salaire = async () => (await lab.records(ed, doc, 'T')).json.records[0].fields;
    assert.equal('Salaire' in (await salaire()), false, "Salaire est caché à l'éditeur");
    assert.equal(
      await asEditor([['AddColumn', 'T', 'Copie', { type: 'Numeric', isFormula: true, formula: '$Salaire' }]]),
      200,
      "structure ouverte : l'éditeur ajoute une colonne de formule",
    );
    assert.equal((await salaire()).Copie, 100, 'la formule lui montre ce que la règle lui cache');

    // Le widget pose le verrou : brouillon, validation, relecture.
    const fresh = createStore(port);
    await fresh.load();
    fresh.setStructureLock(true);
    assert.equal(fresh.isDirty(), true);
    assert.equal(fresh.structure().next.locked, true, 'le brouillon dit déjà « réservée aux propriétaires »');
    assert.equal(fresh.structure().saved.locked, false, "le document n'a pas encore changé");
    const result = await validate(fresh, port, { backup: false });
    assert.equal(result.ok, true, result.error);
    await wait(2500);
    const locked = createStore(port);
    await locked.load();
    assert.equal(locked.structure().saved.locked, true, 'relu dans le document : verrouillée');
    assert.equal(locked.structure().saved.standard.aclFormula, 'user.Access != OWNER');
    locked.set({ persona: { kind: 'role', value: 'editors', role: 'editors' } });
    assert.equal(locked.simulate().structure, 'deny');
    assert.equal(createStoreSim(locked, 'owner'), 'allow', 'les propriétaires gardent le droit');

    // Ce que Grist fait vraiment : refus de toute modification de structure, données toujours modifiables, formule déjà posée toujours lisible.
    const refused = [
      ['AddColumn', [['AddColumn', 'T', 'Autre', { type: 'Text' }]]],
      ['AddColumn avec formule', [['AddColumn', 'T', 'Copie2', { type: 'Numeric', isFormula: true, formula: '$Salaire' }]]],
      ['ModifyColumn', [['ModifyColumn', 'T', 'Nom', { type: 'Numeric' }]]],
      ['RenameColumn', [['RenameColumn', 'T', 'Nom', 'Nom2']]],
      ['AddTable', [['AddTable', 'X', [{ id: 'A', type: 'Text' }]]]],
      ['RemoveTable', [['RemoveTable', 'T']]],
      ['CreateViewSection (page)', [['CreateViewSection', 1, 0, 'record', null, null]]],
    ];
    for (const [label, actions] of refused) assert.equal(await asEditor(actions), 403, `verrouillée : ${label} refusé`);
    assert.equal((await lab.addRecords(ed, doc, 'T', [{ fields: { Nom: 'b' } }])).status, 200, 'les données restent modifiables');
    assert.equal((await salaire()).Copie, 100, 'une colonne de formule posée avant le verrou reste lisible : le widget le dit');

    // Rouvrir : le widget retire la règle du document, et les éditeurs changent de nouveau la structure.
    locked.setStructureLock(false);
    assert.equal(locked.structure().next.locked, false);
    const reopened = await validate(locked, port, { backup: false });
    assert.equal(reopened.ok, true, reopened.error);
    await wait(2500);
    const again = createStore(port);
    await again.load();
    assert.equal(again.structure().saved.locked, false, 'relu dans le document : ouverte');
    assert.equal(
      await asEditor([['AddColumn', 'T', 'Apres', { type: 'Text' }]]),
      200,
      "rouverte : l'éditeur ajoute de nouveau une colonne",
    );
  },
);

// Le droit de structure d'une personne de ce rôle dans le modèle du brouillon.
function createStoreSim(store, role) {
  store.set({ persona: role === 'owner' ? { kind: 'owner' } : { kind: 'role', value: role, role } });
  const out = store.simulate().structure;
  store.set({ persona: { kind: 'role', value: 'editors', role: 'editors' } });
  return out;
}
