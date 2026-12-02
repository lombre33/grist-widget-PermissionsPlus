// Le rôle de la personne, lu dans un vrai Grist sans rien écrire : la sonde (une règle qui vise une ressource qui n'existe pas) reçoit de Grist une réponse
// différente pour un propriétaire, un éditeur et un lecteur ; le lot est toujours jeté (le document ne change pas). Et ce que le widget voit selon le rôle :
// un éditeur lit des règles absentes (Grist les lui cache), un lecteur les lit, un propriétaire aussi.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as lab from './lab.mjs';
import { restPort } from './rest-port.mjs';
import { createStore } from '../../js/app/store.js';
import { PROBE_ACTION } from '../../js/app/role.js';

const skip = !lab.enabled();
const run = Date.now().toString(36);

test('rôle : propriétaire, éditeur et lecteur se distinguent sans rien écrire', { skip, timeout: 180000 }, async () => {
  const owner = await lab.person(`o-ro-${run}@example.com`);
  const ed = await lab.person(`e-ro-${run}@example.com`);
  const vw = await lab.person(`v-ro-${run}@example.com`);
  const doc = await lab.newDoc(owner, `role-${run}`);
  await lab.apply(owner, doc, [
    [
      'AddTable',
      'T',
      [
        { id: 'Nom', type: 'Text' },
        { id: 'Salaire', type: 'Numeric' },
      ],
    ],
    ['AddRecord', 'T', null, { Nom: 'a', Salaire: 10 }],
  ]);
  await lab.share(owner, doc, { [ed.email]: 'editors', [vw.email]: 'viewers' });
  // Le document a des règles : Salaire caché aux éditeurs. Grist cache alors ses tables de règles aux éditeurs.
  const base = await restPort(owner, doc);
  const setup = createStore(base);
  await setup.load();
  setup.set({ persona: { kind: 'role', value: 'editors', role: 'editors' } });
  setup.toggle({ effect: 'hide', scope: 'column', tableId: 'T', colId: 'Salaire' });
  const { validate } = await import('../../js/app/apply.js');
  assert.equal((await validate(setup, base, { backup: false })).ok, true);
  await new Promise(r => setTimeout(r, 2500));

  const numberBefore = (await lab.apply(owner, doc, [['BulkUpdateRecord', '_grist_ACLRules', [], {}]])).json.actionNum;
  const rulesBefore = (await lab.metaTable(owner, doc, '_grist_ACLRules')).length;
  const roles = {};
  for (const [name, who] of [
    ['owner', owner],
    ['editor', ed],
    ['viewer', vw],
  ]) {
    const store = createStore(await restPort(who, doc));
    await store.load();
    roles[name] = store;
  }
  assert.deepEqual(Object.fromEntries(Object.entries(roles).map(([n, s]) => [n, s.state.role])), {
    owner: 'owner',
    editor: 'editor',
    viewer: 'viewer',
  });
  assert.deepEqual(
    Object.values(roles).map(s => s.canApply()),
    [true, false, false],
  );
  assert.deepEqual(
    Object.values(roles).map(s => s.rulesReadable()),
    [true, false, true],
  );

  // Rien n'a été écrit : le numéro d'action du document n'a avancé que de notre propre vérification, et aucune règle ne s'est ajoutée.
  assert.equal(
    (await lab.apply(owner, doc, [['BulkUpdateRecord', '_grist_ACLRules', [], {}]])).json.actionNum,
    numberBefore + 1,
    "les trois sondes n'ont rien enregistré",
  );
  assert.equal((await lab.metaTable(owner, doc, '_grist_ACLRules')).length, rulesBefore, 'aucune règle ajoutée par la sonde');

  // Ce que chacun lit des règles du document : l'éditeur ne les voit pas (et le widget ne doit donc pas dire « aucune règle »).
  const count = s => s.state.rules.rules.filter(r => r.aclFormula || r.permissionsText).length;
  assert.equal(count(roles.owner), 1, 'le propriétaire lit la règle du document (Salaire caché aux éditeurs)');
  assert.equal(count(roles.editor), 0, "l'éditeur ne lit aucune règle : Grist les lui cache sans erreur");
  assert.equal(count(roles.viewer), 1, 'un lecteur la lit aussi (mesuré)');
  assert.equal(roles.editor.rulesView().counts.keep, 0);

  // La réponse brute de Grist : trois messages différents, le lot est jeté dans chaque cas.
  const answers = {};
  for (const [name, who] of [
    ['owner', owner],
    ['editor', ed],
    ['viewer', vw],
  ])
    answers[name] = (await who.post(`/api/docs/${doc}/apply`, [PROBE_ACTION])).text;
  assert.match(answers.owner, /invalid ACLResource/);
  assert.match(answers.editor, /Only owners can modify access rules/);
  assert.match(answers.viewer, /No write access/);
});
