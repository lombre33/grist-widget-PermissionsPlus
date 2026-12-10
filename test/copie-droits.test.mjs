// « Donner à B les mêmes droits que A » (js/acl/rules/copy-rights.js, js/app/rights/copy-rights-actions.js) : les règles du groupe A sont copiées pour B, au brouillon, chacune juste
// après sa règle source ; ce qui est déjà là n'est pas doublé ; une formule écrite à la main qui parle de A est dite, pas copiée. Sans navigateur.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../js/app/state/store.js';
import { misplacedDefaults } from '../js/acl/rules/model.js';
import { diffActions } from '../js/acl/rules/diff.js';
import { copyRules, mentions } from '../js/acl/rules/copy-rights.js';

const LINK = JSON.stringify({ name: 'Personne', tableId: 'Personnes', lookupColId: 'Email', charId: 'Email' });
const who = name => `user.Access != OWNER and "${name}" in user.Personne.Groupes`;
const STAG = who('Stagiaires');
const RH = who('RH');
const STAG_GROUP = { kind: 'group', value: 'Stagiaires', role: 'editors' };
const RH_GROUP = { kind: 'group', value: 'RH', role: 'editors' };
const BY_HAND = '"RH" in user.Personne.Groupes and user.Access == EDITOR';

const RESOURCES = [
  { id: 1, tableId: '*', colIds: '*' },
  { id: 2, tableId: 'Projets', colIds: 'Salaire' },
  { id: 3, tableId: 'Projets', colIds: '*' },
  { id: 4, tableId: 'Budget', colIds: '*' },
];
const RULES = [
  { id: 20, resource: 1, rulePos: 1, userAttributes: LINK },
  { id: 21, resource: 1, rulePos: 2, aclFormula: 'user.Access == OWNER', permissionsText: 'all', memo: '' },
  { id: 10, resource: 2, rulePos: 3, aclFormula: STAG, permissionsText: '-RU', memo: '' },
  { id: 30, resource: 2, rulePos: 4, aclFormula: RH, permissionsText: '-U', memo: '' },
  { id: 11, resource: 3, rulePos: 5, aclFormula: `(${STAG}) and ($Statut == "Secret")`, permissionsText: '-CRUD', memo: '' },
  { id: 31, resource: 3, rulePos: 6, aclFormula: `(${RH}) and ($Statut == "Secret")`, permissionsText: '-CRUD', memo: '' },
  { id: 13, resource: 3, rulePos: 7, aclFormula: '', permissionsText: '+CRUD', memo: '' },
  { id: 32, resource: 4, rulePos: 8, aclFormula: RH, permissionsText: '-U', memo: '' },
  { id: 33, resource: 4, rulePos: 9, aclFormula: BY_HAND, permissionsText: '-D', memo: '' },
];

function port() {
  const meta = {
    _grist_Tables: [
      { id: 1, tableId: 'Projets' },
      { id: 2, tableId: 'Budget' },
      { id: 3, tableId: 'Personnes' },
    ],
    _grist_Tables_column: [
      { id: 1, parentId: 1, colId: 'Nom', type: 'Text', parentPos: 1 },
      { id: 2, parentId: 1, colId: 'Salaire', type: 'Numeric', parentPos: 2 },
      { id: 3, parentId: 1, colId: 'Statut', type: 'Text', parentPos: 3 },
      { id: 4, parentId: 2, colId: 'Montant', type: 'Numeric', parentPos: 1 },
      { id: 5, parentId: 3, colId: 'Email', type: 'Text', parentPos: 1 },
      {
        id: 6,
        parentId: 3,
        colId: 'Groupes',
        type: 'ChoiceList',
        parentPos: 2,
        widgetOptions: JSON.stringify({ choices: ['RH', 'Stagiaires'] }),
      },
    ],
    _grist_Views: [],
    _grist_Views_section: [],
    _grist_Pages: [],
    _grist_Views_section_field: [],
    _grist_ACLResources: RESOURCES,
    _grist_ACLRules: RULES,
    Projets: [{ id: 1, Nom: 'a', Salaire: 1, Statut: 'Ok' }],
    Budget: [{ id: 1, Montant: 5 }],
    Personnes: [
      { id: 1, Email: 'a@x.fr', Groupes: ['Stagiaires'] },
      { id: 2, Email: 'b@x.fr', Groupes: ['RH'] },
    ],
    PermissionsPlus: [],
  };
  return {
    async fetchRows(t) {
      if (!(t in meta)) throw new Error('inconnue');
      return meta[t];
    },
    async apply() {},
    async getOption() {
      return undefined;
    },
    async setOption() {},
  };
}

async function storeFor() {
  const store = createStore(port());
  await store.load();
  store.set({ persona: { ...STAG_GROUP } });
  return store;
}

test("le plan : les règles de RH se copient pour Stagiaires, celle que Stagiaires a déjà à l'identique est dite, la formule écrite à la main est mise à part", async () => {
  const store = await storeFor();
  const { plan, report } = store.copyPlan(RH_GROUP);
  assert.deepEqual(
    plan.copies.map(c => [c.tableId, c.source.id, c.rule.permissionsText, c.rule.afterId]),
    [
      ['Projets', 30, '-U', 30],
      ['Budget', 32, '-U', 32],
    ],
  );
  assert.equal(plan.copies[0].rule.aclFormula, STAG, 'seul le « qui » change');
  assert.deepEqual(
    plan.same.map(s => s.source.id),
    [31],
    'Stagiaires a déjà la même règle sur les lignes secrètes',
  );
  assert.deepEqual(
    plan.unread.map(s => s.source.id),
    [33],
    'la formule écrite à la main parle de RH : dite, pas copiée',
  );
  assert.equal(plan.own.get('Projets'), 2, 'Stagiaires a déjà 2 règles sur Projets (elles restent)');
  assert.match(report.summary, /2 règles copiées sur 2 tables/);
  assert.equal(report.notCopied.length, 1);
  assert.match(report.same, /déjà présente/);
});

test("la copie : chaque règle se pose juste après sa règle source, rien n'est retiré, le document reste valide et le geste s'annule", async () => {
  const store = await storeFor();
  assert.equal(store.copyRights(RH_GROUP), 'done');
  const model = store.effectiveModel();
  const salaire = model.resources.find(r => r.tableId === 'Projets' && Array.isArray(r.colIds));
  assert.deepEqual(
    salaire.rules.map(r => [r.id, r.aclFormula === STAG ? 'S' : r.aclFormula === RH ? 'RH' : '?', r.permissionsText]),
    [
      [10, 'S', '-RU'],
      [30, 'RH', '-U'],
      [null, 'S', '-U'],
    ],
  );
  const budget = model.resources.find(r => r.tableId === 'Budget');
  assert.deepEqual(
    budget.rules.map(r => r.id),
    [32, null, 33],
  );
  assert.deepEqual(misplacedDefaults(model), []);
  assert.equal(store.state.draft.removed.length, 0, "rien n'est retiré : la copie ajoute");
  assert.ok(diffActions(store.state.rules, model).length > 0);
  store.undo();
  assert.equal(store.state.draft.rules.length, 0, 'un seul geste à annuler');
});

test('copier deux fois ne double rien ; copier vers un propriétaire ou sans type regardé est refusé en le disant', async () => {
  const store = await storeFor();
  store.copyRights(RH_GROUP);
  const again = store.copyPlan(RH_GROUP);
  assert.equal(again.added.length, 0, 'tout est déjà là');
  assert.equal(store.copyRights(RH_GROUP), 'blocked');
  assert.match(store.state.notice.text, /Rien à copier/);
  store.set({ persona: { kind: 'owner', role: 'owners' } });
  assert.equal(store.copyPlan(RH_GROUP), null);
  assert.equal(store.copyRights(RH_GROUP), 'blocked');
  assert.match(store.state.notice.text, /propriétaires/);
});

test('les sources possibles : les autres groupes seulement ; mentions() reconnaît un groupe dans une formule écrite à la main', async () => {
  const store = await storeFor();
  assert.deepEqual(
    store.copySources().map(a => a.value),
    ['RH'],
  );
  const people = store.people();
  assert.equal(mentions(BY_HAND, RH_GROUP, people), true);
  assert.equal(mentions(BY_HAND, STAG_GROUP, people), false);
  assert.equal(mentions('user.Access == EDITOR', { kind: 'role', value: 'editors' }, people), true);
  assert.equal(
    copyRules(store.effectiveModel(), { from: RH_GROUP, to: RH_GROUP, people, memo: '' }),
    null,
    'copier un groupe vers lui-même : rien',
  );
});
