// Les refus de Grist que le brouillon peut provoquer sur un document chargé (11/12), un par un dans un vrai Grist : une sauvegarde rétablie après la suppression d'une table, un lien posé vers
// une colonne supprimée, des règles changées ailleurs pendant que le widget attendait, un choix qui n'écrit rien. Pour chacun : le widget le voit d'avance et le dit avec le geste, ou
// l'évite, et rien n'est jamais envoyé à Grist pour qu'il le refuse. Les refus que Grist rend quand même sont tous traduits (ses textes réels sont provoqués ici).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as lab from './lab.mjs';
import { newRun, people, seedPeopleAndProjects, wait } from './aides.mjs';
import { restPort } from './rest-port.mjs';
import { createStore } from '../../js/app/state/store.js';
import { linkFor } from '../../js/app/actions/people-setup.js';
import { CHANGED_ELSEWHERE, checkBeforeApply, snapshot, validate } from '../../js/app/actions/apply.js';
import { FIXES } from '../../js/app/actions/actions.js';
import { blockedBy, knownRefusal } from '../../js/app/state/role.js';

const skip = !lab.enabled();
const run = newRun();
const EDITORS = { kind: 'role', value: 'editors', role: 'editors' };
const HIDE_SALARY = { effect: 'hide', scope: 'column', tableId: 'Projets', colId: 'Salaire' };

// Les règles écrites à la main d'un document qui a déjà servi : chaque liste finit par « Tous les autres ».
const HAND = [
  ['Projets', 'Salaire', 'user.Access == OWNER', '+RU'],
  ['Projets', 'Salaire', '', '-U'],
  ['Projets', '*', 'user.Access == OWNER', '+CRUD'],
  ['Projets', '*', '', '+CRUD'],
  ['Taches', '*', 'user.Access == OWNER', '+CRUD'],
  ['Taches', '*', '', '+R-CUD'],
];

async function world(tag, link = lab.PEOPLE_LINK) {
  const { owner, stag, rh } = await people(`${tag}-${run}`, ['owner', 'stag', 'rh']);
  const doc = await lab.newDoc(owner, `${tag}-${run}`);
  await seedPeopleAndProjects(owner, doc, stag, rh);
  await lab.apply(owner, doc, [['AddTable', 'Taches', [{ id: 'Libelle', type: 'Text' }]]]);
  await lab.setRules(owner, doc, HAND, link);
  const port = await restPort(owner, doc);
  return { owner, doc, port };
}
const loaded = async port => {
  const store = createStore(port);
  await store.load();
  await store.loadAllRows();
  store.set({ persona: { ...EDITORS } });
  return store;
};
const rulesOf = async (owner, doc, tableId) => {
  const resources = await lab.metaTable(owner, doc, '_grist_ACLResources');
  const rules = await lab.metaTable(owner, doc, '_grist_ACLRules');
  return resources
    .filter(r => r.tableId === tableId)
    .flatMap(res =>
      rules
        .filter(r => r.resource === res.id)
        .sort((a, b) => a.rulePos - b.rulePos)
        .map(r => `${res.colIds}|${r.aclFormula}|${r.permissionsText}`),
    );
};

test(
  "une sauvegarde rétablie après la suppression d'une table : les règles de la table disparue sont laissées de côté et dites, Grist accepte le reste",
  { skip, timeout: 300000 },
  async () => {
    const { owner, doc, port } = await world('retour');
    const before = snapshot(await loaded(port).then(s => s.state));
    const wanted = await rulesOf(owner, doc, 'Projets');
    // Quelqu'un change les règles de Projets, puis supprime la table Taches (ses règles restent dans le document : Grist ne les retire pas, le widget les répare).
    await lab.apply(owner, doc, [['RemoveTable', 'Taches']]);
    const resources = await lab.metaTable(owner, doc, '_grist_ACLResources');
    const rules = await lab.metaTable(owner, doc, '_grist_ACLRules');
    const orphan = resources.find(r => r.tableId === 'Taches');
    await lab.apply(owner, doc, [
      ['BulkRemoveRecord', '_grist_ACLRules', rules.filter(r => r.resource === orphan.id).map(r => r.id)],
      ['BulkRemoveRecord', '_grist_ACLResources', [orphan.id]],
    ]);
    const store = await loaded(port);
    store.toggle(HIDE_SALARY);
    assert.equal((await validate(store, port, { backup: false })).ok, true);
    await wait(1500);
    // Retour à la sauvegarde d'avant : elle parle de « Taches », qui n'existe plus.
    const again = await loaded(port);
    again.setRestore({ name: 'avant', date: '', resources: before.resources, rules: before.rules });
    const check = checkBeforeApply(again);
    assert.deepEqual(check.issues, [], 'rien ne bloque : Grist ne verrait aucune règle sur une table inconnue');
    assert.match(
      check.repairs.join('\n'),
      /La sauvegarde « avant » parle de la table « Taches », qui n'existe plus : ses règles sont laissées de côté/,
    );
    const result = await validate(again, port, { backup: false });
    assert.equal(result.ok, true, result.error);
    await wait(1500);
    assert.deepEqual(await rulesOf(owner, doc, 'Projets'), wanted, 'les règles de Projets sont celles de la sauvegarde');
    assert.deepEqual(await rulesOf(owner, doc, 'Taches'), [], 'rien pour la table disparue');
  },
);

test(
  "un lien posé au brouillon vers une colonne supprimée : dit d'avance avec « Ne pas relier », rien n'est envoyé ; sans le lien, tout passe",
  { skip, timeout: 300000 },
  async () => {
    for (const withDocumentLink of [false, true]) {
      const { owner, doc, port } = await world(withDocumentLink ? 'lien-doc' : 'lien', withDocumentLink ? lab.PEOPLE_LINK : null);
      await lab.apply(owner, doc, [['RemoveColumn', 'Personnes', 'Email']]);
      const store = await loaded(port);
      await store.setLink(linkFor('Personnes', 'Email'));
      store.toggle(HIDE_SALARY);
      const why = blockedBy(store, checkBeforeApply(store));
      assert.equal(why.code, 'stale-link');
      assert.equal(why.fix, 'unlink');
      assert.match(why.text, /vise la colonne « Email » de « Personnes », qui n'existe plus.*« Ne pas relier »/);
      const refused = await validate(store, port, { backup: false });
      assert.equal(refused.ok, false);
      assert.match(refused.error, /vise la colonne « Email » de « Personnes »/, 'la phrase du widget, pas le refus de Grist');
      assert.deepEqual(
        await rulesOf(owner, doc, 'Projets'),
        HAND.slice(0, 4).map(r => `${r[1]}|${r[2]}|${r[3]}`),
        "rien n'a été écrit",
      );
      await FIXES[why.fix].run(store); // le bouton « Ne pas relier »
      let next = blockedBy(store, checkBeforeApply(store));
      if (withDocumentLink) {
        // Le lien du document, lui, est cassé aussi : « Réparer » le retire (c'est le cas d'avant, déjà couvert).
        assert.equal(next.code, 'stale-link');
        assert.equal(next.fix, 'repair');
        FIXES[next.fix].run(store);
        next = blockedBy(store, checkBeforeApply(store));
      }
      assert.equal(next, null);
      const ok = await validate(store, port, { backup: false });
      assert.equal(ok.ok, true, ok.error);
    }
  },
);

test(
  "des règles changées ailleurs pendant que le widget attendait : rien n'est envoyé, la phrase propose de recharger, et le brouillon repart sur les règles actuelles",
  { skip, timeout: 300000 },
  async () => {
    const { owner, doc, port } = await world('ailleurs');
    const store = await loaded(port);
    store.toggle(HIDE_SALARY);
    // Quelqu'un efface toutes les règles dans la page « Règles d'accès » de Grist.
    await lab.clearRules(owner, doc);
    const result = await validate(store, port, { backup: false });
    assert.equal(result.ok, false);
    assert.equal(result.reload, true);
    assert.equal(result.error, CHANGED_ELSEWHERE);
    assert.deepEqual(await lab.metaTable(owner, doc, '_grist_ACLRules').then(r => r.length), 0, "rien n'a été écrit");
    // Après rechargement (un magasin neuf), le même geste passe.
    const reloaded = await loaded(port);
    reloaded.toggle(HIDE_SALARY);
    const again = await validate(reloaded, port, { backup: false });
    assert.equal(again.ok, true, again.error);
    // Et un document qu'on n'a pas touché ne déclenche jamais cet avertissement, même après plusieurs applications de suite.
    for (const gesture of [
      { effect: 'nodelete', scope: 'table', tableId: 'Projets' },
      { effect: 'hide', scope: 'column', tableId: 'Projets', colId: 'Statut' },
      { effect: 'hide', scope: 'table', tableId: 'Personnes' },
    ]) {
      const next = await loaded(port);
      next.toggle(gesture);
      const done = await validate(next, port, { backup: false });
      assert.equal(done.ok, true, `${gesture.effect} : ${done.error}`);
      await wait(1200);
    }
  },
);

test(
  "un choix qui vise un groupe quand la table des personnes n'est plus reliée : dit d'avance, jamais « Valider » sans effet",
  { skip, timeout: 300000 },
  async () => {
    const { port } = await world('groupe', null); // un document dont les règles ne relient aucune table de personnes
    const store = await loaded(port);
    await store.setLink(linkFor());
    store.set({ persona: { kind: 'group', value: 'Stagiaires', role: 'editors' } });
    assert.equal(store.toggle(HIDE_SALARY), 'added');
    assert.equal(blockedBy(store, checkBeforeApply(store)), null);
    await store.setLink(null);
    const why = blockedBy(store, checkBeforeApply(store));
    assert.equal(why.code, 'choice-unwritable');
    assert.match(why.text, /Il vise un groupe, et la table des personnes.*rien ne serait appliqué pour lui/);
    FIXES[why.fix].run(store);
    assert.equal(blockedBy(store, checkBeforeApply(store)), null, 'le geste « Annuler le dernier » remet le lien');
    const ok = await validate(store, port, { backup: false });
    assert.equal(ok.ok, true, ok.error);
  },
);

// Les refus que Grist rend quand on lui envoie ce qu'il ne veut pas (provoqués ici avec leurs textes réels) : tous traduits, aucun anglais seul.
const R = (table, cols, id) => ['AddRecord', '_grist_ACLResources', id, { tableId: table, colIds: cols }];
const L = (resource, rulePos, aclFormula, permissionsText) => [
  'AddRecord',
  '_grist_ACLRules',
  null,
  { resource, rulePos, aclFormula, permissionsText },
];
const ATTR = (resource, rulePos, spec) => [
  'AddRecord',
  '_grist_ACLRules',
  null,
  { resource, rulePos, userAttributes: JSON.stringify(spec) },
];
const LINK = { name: 'P', tableId: 'Personnes', lookupColId: 'Email', charId: 'Email' };
const PROVOKED = [
  [
    'deux listes pour la même table',
    [R('Projets', '*', -1), R('Projets', '*', -2), L(-1, 1, '', '+R')],
    /^Duplicate ACLResource/,
    /deux listes de règles/,
  ],
  [
    'une règle après « Tous les autres »',
    [R('Projets', '*', -1), L(-1, 1, '', '+R'), L(-1, 2, 'user.Access == OWNER', '-U')],
    /listed after default rule/,
    /remontez la règle n° \d+ au-dessus de « Tous les autres »/,
  ],
  [
    'une liste « toutes les tables » limitée à des colonnes',
    [R('*', 'Nom', -1), L(-1, 1, 'user.Access == OWNER', '+R')],
    /^Invalid rule for tableId/,
    /limitée à des colonnes/,
  ],
  [
    'un lien hors de la liste « toutes les tables »',
    [R('Projets', '*', -1), ATTR(-1, 1, LINK)],
    /user attributes must be on the default resource/,
    /doit se trouver dans la liste « toutes les tables »/,
  ],
  ['un lien incomplet', [R('*', '*', -1), ATTR(-1, 1, { ...LINK, lookupColId: '' })], /^User attribute rule/, /incomplet/],
  [
    "un lien vers une colonne qui n'existe pas",
    [R('*', '*', -1), ATTR(-1, 1, { ...LINK, lookupColId: 'Nope' })],
    /^Invalid columns in User Attribute rules/,
    /Le lien vers la table des personnes vise/,
  ],
  [
    'une règle sans liste',
    [L(9999, 1, 'user.Access == OWNER', '+R')],
    /refers to an invalid ACLResource/,
    /ne sont plus celles que le widget a lues/,
  ],
  [
    'des droits illisibles',
    [R('Projets', '*', -1), L(-1, 1, '', '+Z')],
    /^Invalid permissions specification/,
    /Grist ne comprend pas les droits « \+Z »/,
  ],
  [
    "une colonne qui n'existe pas",
    [R('Projets', 'Fantome', -1), L(-1, 1, '', '+R')],
    /^Invalid columns in rules for table Projets/,
    /colonnes qui n'existent plus dans la table « Projets »/,
  ],
  ["une table qui n'existe pas", [R('Fantome', '*', -1), L(-1, 1, '', '+R')], /^Invalid tables in rules/, /table qui n'existe plus/],
  ['un nom inconnu dans une formule', [R('Projets', '*', -1), L(-1, 1, 'foo == 1', '+R')], /^Unknown variable/, /ne connaît pas « foo »/],
  ['une formule mal écrite', [R('Projets', '*', -1), L(-1, 1, 'rec.Nom ==== 1', '+R')], /SyntaxError/, /ne sait pas lire la formule/],
  ['un nombre négatif', [R('Projets', '*', -1), L(-1, 1, '$Salaire > -3', '+R')], /Unsupported syntax/, /« 0 - 3 »/],
];

test('chaque refus que Grist rend est traduit : les textes réels de Grist, provoqués un à un', { skip, timeout: 300000 }, async () => {
  const { owner, doc } = await world('refus');
  for (const [name, actions, raw, said] of PROVOKED) {
    await lab.clearRules(owner, doc);
    const r = await lab.apply(owner, doc, actions);
    assert.notEqual(r.status, 200, `Grist refuse : ${name}`);
    const message = JSON.parse(r.text).error;
    assert.match(message, raw, name);
    const text = knownRefusal(message);
    assert.ok(text, `traduit : ${name} (${message})`);
    assert.match(text, said, name);
    assert.doesNotMatch(text, /ACLRule|ACLResource|Sandbox|Unknown variable/, name);
  }
});
