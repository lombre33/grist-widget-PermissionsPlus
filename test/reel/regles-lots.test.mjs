// Des lots de règles qui se suivent sur un même document, dans un vrai Grist. Grist range `rulePos` (colonne « PositionNumber ») comme un repère d'insertion : après un premier lot ses
// positions sont décimales et irrégulières, et réécrire des numéros 1, 2, 3… par-dessus remettait des règles dans le désordre — jusqu'à une règle après « Tous les autres » et le refus
// « ACLRule N invalid because listed after default rule » (10/12). Ici, à chaque pas, le widget pose un ou deux choix au hasard (colonnes, tables, lignes, « rien sauf ça »), retire parfois
// une règle qu'il avait posée, valide ; Grist doit accepter chaque lot et ranger les règles de chaque ressource dans l'ordre que le widget voulait.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as lab from './lab.mjs';
import { newRun, people, seedPeopleAndProjects, wait } from './aides.mjs';
import { restPort } from './rest-port.mjs';
import { createStore } from '../../js/app/state/store.js';
import { linkFor } from '../../js/app/actions/people-setup.js';
import { validate } from '../../js/app/actions/apply.js';

const skip = !lab.enabled();
const run = newRun();

// Les règles écrites à la main, chaque liste finit par « Tous les autres ».
const HAND = [
  ['*', '*', 'user.Access == OWNER', '+CRUDS'],
  ['Projets', 'Salaire', 'user.Access == OWNER', '+RU'],
  ['Projets', 'Salaire', '', '-U'],
  ['Projets', 'Nom,Statut', 'user.Access == OWNER', '+RU'],
  ['Projets', 'Nom,Statut', '', '+R'],
  ['Projets', '*', 'user.Access == OWNER', '+CRUD'],
  ['Projets', '*', '', '+CRUD'],
  ['Taches', '*', 'user.Access == OWNER', '+CRUD'],
  ['Taches', '*', '', '+R-CUD'],
];
const PERSONAS = [
  { kind: 'group', value: 'Stagiaires', role: 'editors' },
  { kind: 'group', value: 'RH', role: 'editors' },
  { kind: 'role', value: 'editors', role: 'editors' },
];
const SPECS = [
  { effect: 'hide', scope: 'column', tableId: 'Projets', colId: 'Salaire' },
  { effect: 'hide', scope: 'column', tableId: 'Projets', colId: 'Nom' },
  { effect: 'noupdate', scope: 'column', tableId: 'Projets', colId: 'Statut' },
  { effect: 'onlyupdate', scope: 'column', tableId: 'Projets', colId: 'Salaire' },
  { effect: 'onlyupdate', scope: 'column', tableId: 'Projets', colId: 'Nom' },
  { effect: 'onlyread', scope: 'column', tableId: 'Projets', colId: 'Statut' },
  { effect: 'hide', scope: 'table', tableId: 'Taches' },
  { effect: 'nodelete', scope: 'table', tableId: 'Projets' },
  { effect: 'readonly', scope: 'table', tableId: 'Projets' },
  { effect: 'hide', scope: 'rows', tableId: 'Projets', condition: '$id == 2', conditionText: 'ligne 2', rowId: 2 },
  { effect: 'onlyread', scope: 'rows', tableId: 'Projets', condition: '$id == 3', conditionText: 'ligne 3', rowId: 3 },
];

// Un tirage au hasard qui se rejoue : la même graine donne les mêmes pas.
const dice = seed => {
  let state = seed;
  return () => (state = (state * 1664525 + 1013904223) % 4294967296) / 4294967296;
};
const colKey = colIds => (colIds === '*' ? '*' : [...(Array.isArray(colIds) ? colIds : colIds.split(','))].sort().join(','));

// Pour chaque ressource du modèle voulu, les règles que Grist a rangées doivent venir dans le même ordre.
async function assertStoredOrder(owner, doc, wanted, label) {
  const rules = await lab.metaTable(owner, doc, '_grist_ACLRules');
  const resources = await lab.metaTable(owner, doc, '_grist_ACLResources');
  for (const res of wanted.resources) {
    const stored = resources.find(r => r.tableId === res.tableId && colKey(r.colIds) === colKey(res.colIds));
    const got = rules
      .filter(r => stored && r.resource === stored.id && !r.userAttributes)
      .sort((a, b) => a.rulePos - b.rulePos)
      .map(r => `${r.aclFormula}|${r.permissionsText}`);
    assert.deepEqual(
      got,
      res.rules.map(r => `${r.aclFormula}|${r.permissionsText}`),
      `${label} : l'ordre des règles de ${res.tableId} / ${res.colIds}`,
    );
  }
}

for (const seed of [4, 1, 7]) {
  test(
    `douze lots de suite posés au hasard (graine ${seed}) : Grist accepte chacun et range les règles dans l'ordre voulu`,
    { skip, timeout: 420000 },
    async () => {
      const roll = dice(seed);
      const { owner, stag, rh } = await people(`lots${seed}-${run}`, ['owner', 'stag', 'rh']);
      const doc = await lab.newDoc(owner, `lots-${seed}-${run}`);
      await seedPeopleAndProjects(owner, doc, stag, rh);
      await lab.apply(owner, doc, [['AddTable', 'Taches', [{ id: 'Libelle', type: 'Text' }]]]);
      await lab.setRules(owner, doc, HAND);
      const port = await restPort(owner, doc);
      let applied = 0;
      for (let step = 0; step < 12; step++) {
        const store = createStore(port);
        await store.load();
        await store.setLink(linkFor());
        await store.loadAllRows();
        store.set({ persona: { ...PERSONAS[Math.floor(roll() * 3)] } });
        for (let k = 1 + Math.floor(roll() * 2); k > 0; k--) store.toggle({ ...SPECS[Math.floor(roll() * SPECS.length)] });
        if (roll() < 0.3) {
          const ours = store.state.rules.rules.filter(r => r.memo && r.memo.startsWith('Permissions+')).map(r => r.id);
          if (ours.length) store.removeExisting(ours[Math.floor(roll() * ours.length)]);
        }
        if (!store.pending().actions.length) continue; // rien de nouveau (déjà posé par un lot précédent)
        const wanted = store.pending().next;
        const result = await validate(store, port, { backup: false });
        assert.equal(result.ok, true, `graine ${seed}, lot ${step} : ${result.error}`);
        await wait(1000);
        await assertStoredOrder(owner, doc, wanted, `graine ${seed}, lot ${step}`);
        applied++;
      }
      assert.ok(applied >= 6, `au moins six lots ont été posés (${applied})`);
    },
  );
}
