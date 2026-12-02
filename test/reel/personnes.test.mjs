// L'assistant des personnes et groupes, dans un vrai Grist : créer la table, ajouter groupes et personnes, les relire.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as lab from './lab.mjs';
import { restPort } from './rest-port.mjs';
import { createStore } from '../../js/app/state/store.js';
import {
  addGroupActions,
  addPersonActions,
  createPeopleActions,
  groupsOfCell,
  linkFor,
  setGroupsActions,
} from '../../js/app/actions/people-setup.js';

const skip = !lab.enabled();
const run = Date.now().toString(36);

for (const mode of ['choice', 'reflist']) {
  test(`assistant des personnes : groupes en ${mode === 'choice' ? 'liste de choix' : 'références multiples'}`, { skip }, async () => {
    const owner = await lab.person(`o-${mode}-${run}@example.com`);
    const doc = await lab.newDoc(owner, `pers-${mode}-${run}`);
    const port = await restPort(owner, doc);
    await port.apply(createPeopleActions({ mode, names: ['RH', 'Stagiaires'] }));
    const store = createStore(port);
    await store.load();
    await store.setLink(linkFor());
    await store.load(); // relit tout, lien posé dans les règles de ce document : pas encore, il est dans le brouillon
    await store.setLink(linkFor());
    let ppl = store.people();
    assert.equal(ppl.groupsColId, 'Groupes');
    assert.deepEqual(
      ppl.groups.map(g => g.label),
      ['RH', 'Stagiaires'],
    );
    assert.equal(ppl.groupsType, mode === 'choice' ? 'ChoiceList' : 'RefList');

    await port.apply(addGroupActions(ppl, ppl.column, 'Compta'));
    await store.load();
    await store.setLink(linkFor());
    ppl = store.people();
    assert.deepEqual(
      ppl.groups.map(g => g.label),
      ['RH', 'Stagiaires', 'Compta'],
    );

    const compta = ppl.groups.find(g => g.label === 'Compta').value;
    const rh = ppl.groups.find(g => g.label === 'RH').value;
    await port.apply(addPersonActions(ppl, ppl.column, { email: 'a@exemple.fr', name: 'A', groups: [compta, rh] }));
    await store.load();
    await store.setLink(linkFor());
    ppl = store.people();
    const a = ppl.rows.find(r => r.values.Email === 'a@exemple.fr');
    assert.deepEqual(groupsOfCell(a.values.Groupes).map(String).sort(), [String(compta), String(rh)].sort());

    await port.apply(setGroupsActions(ppl, ppl.column, a.id, [rh]));
    await store.load();
    await store.setLink(linkFor());
    ppl = store.people();
    assert.deepEqual(groupsOfCell(ppl.rows.find(r => r.id === a.id).values.Groupes).map(String), [String(rh)]);
  });
}
