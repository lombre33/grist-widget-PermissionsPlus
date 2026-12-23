// Le rôle de la personne (propriétaire, éditeur, lecteur) lu sans rien écrire, ce que le widget en fait (bandeau, « Valider » désactivé, règles non lisibles),
// la liste des changements en phrases (compteur, fenêtre de validation, message final), les messages d'erreur en français, et les règles techniques du widget qu'on ne montre pas.
import test from 'node:test';
import assert from 'node:assert/strict';
import { PROBE_ACTION, roleFromError } from '../js/grist/role-probe.js';
import { canApplyRules, canReadRules, friendlyGristError, loadErrorText, roleBanner } from '../js/app/state/role.js';
import { changeLines, changeList, changesText } from '../js/app/actions/changes.js';
import { createStore } from '../js/app/state/store.js';
import { STORAGE_MEMO } from '../js/app/actions/storage.js';
import { tablesOf } from '../js/app/pages/pages-tree.js';
import { STRUCTURE_MEMO, structureHeadline } from '../js/acl/rules/structure.js';

test("le rôle se lit dans la réponse de Grist à une écriture qu'il refuse toujours", () => {
  assert.equal(roleFromError(new Error('ACLRule 2 refers to an invalid ACLResource 99999')), 'owner');
  assert.equal(roleFromError(new Error('Only owners can modify access rules')), 'editor');
  assert.equal(roleFromError('{"error":"No write access"}'), 'viewer');
  assert.equal(roleFromError(new Error('Access not granted. Current access level none')), 'none');
  assert.equal(roleFromError(new Error("quelque chose d'autre")), 'unknown');
  assert.equal(roleFromError(null), 'unknown');
  // La sonde vise une ressource qui n'existe pas : si Grist l'acceptait un jour, cette ligne serait inoffensive mais on veut le savoir.
  assert.equal(PROBE_ACTION[1], '_grist_ACLRules');
  assert.ok(PROBE_ACTION[3].resource[0] > 1e9, "un numéro de ressource qu'aucun document n'a");
});

test("seul un propriétaire applique ; un éditeur ne lit pas les règles ; un rôle qu'on ne sait pas lire ne bloque pas", () => {
  assert.deepEqual(['owner', 'unknown', null, 'editor', 'viewer'].map(canApplyRules), [true, true, true, false, false]);
  assert.deepEqual(['owner', 'editor', 'viewer', 'unknown'].map(canReadRules), [true, false, true, true]);
  assert.equal(roleBanner('owner'), null);
  assert.equal(roleBanner('unknown'), null);
  assert.match(
    roleBanner('editor').text,
    /Seul un propriétaire peut régler les permissions de ce document\. Vous pouvez essayer, pas appliquer\./,
  );
  assert.match(roleBanner('editor').detail, /ne montre pas les règles d'accès à un éditeur/);
  assert.match(roleBanner('viewer').text, /lecture seule/);
  assert.ok(roleBanner('editor').text.split(/\s+/).length <= 20, "une phrase courte : le détail est dans l'infobulle");
});

test('les refus de Grist sont dits en français, avec le geste à faire', () => {
  assert.match(
    friendlyGristError('Only owners can modify access rules'),
    /Seul un propriétaire du document peut changer les règles d'accès.*Partager/,
  );
  assert.match(friendlyGristError('No write access'), /lecture seule/);
  assert.match(friendlyGristError('Access not granted. Current access level none'), /Accès complet au document/);
  assert.match(friendlyGristError('Blocked by full structure access rules'), /Autres options[\s\S]*réserve la structure/);
  assert.equal(
    friendlyGristError('Une autre erreur\n  de Grist'),
    'Une autre erreur de Grist',
    "ce qu'on ne connaît pas est rendu tel quel, sur une ligne",
  );
  assert.match(loadErrorText('Access not granted. Current access level none'), /Accès complet au document/);
  assert.match(loadErrorText('réseau coupé'), /Impossible de lire le document \(réseau coupé\).*Accès complet au document/);
  assert.doesNotMatch(loadErrorText('Access not granted'), /Impossible de lire.*Access not granted/, 'plus de mélange français / anglais');
});

// Un document qui a une règle (Salaire caché aux stagiaires), la règle technique des sauvegardes, et celle de la structure.
const resources = [
  { id: 1, tableId: '*', colIds: '*' },
  { id: 2, tableId: 'Projets', colIds: 'Salaire' },
  { id: 3, tableId: 'PermissionsPlus', colIds: '*' },
];
const rules = [
  { id: 10, resource: 2, rulePos: 2, aclFormula: 'user.Access == EDITOR', permissionsText: '-RU', memo: '' },
  { id: 11, resource: 3, rulePos: 3, aclFormula: 'user.Access != OWNER', permissionsText: '-CRUDS', memo: STORAGE_MEMO },
  { id: 12, resource: 1, rulePos: 1, aclFormula: 'user.Access == OWNER', permissionsText: 'all', memo: '' },
];
const meta = {
  _grist_Tables: [
    { id: 1, tableId: 'Projets' },
    { id: 2, tableId: 'PermissionsPlus' },
  ],
  _grist_Tables_column: [
    { id: 1, parentId: 1, colId: 'Nom', type: 'Text', parentPos: 1 },
    { id: 2, parentId: 1, colId: 'Salaire', type: 'Numeric', parentPos: 2 },
    { id: 3, parentId: 2, colId: 'Type', type: 'Text', parentPos: 1 },
  ],
  _grist_Views: [],
  _grist_Views_section: [],
  _grist_Pages: [],
  _grist_Views_section_field: [],
  _grist_ACLResources: resources,
  _grist_ACLRules: rules,
  Projets: [{ id: 1, Nom: 'a', Salaire: 1 }],
  PermissionsPlus: [],
};
const port = extra => ({
  async fetchRows(t) {
    return meta[t] || [];
  },
  async apply() {},
  async getOption() {
    return undefined;
  },
  async setOption() {},
  ...extra,
});
const EDITORS = { kind: 'role', value: 'editors', role: 'editors' };

test("le store : le rôle est lu une fois, à l'ouverture", async () => {
  let probes = 0;
  const store = createStore(
    port({
      async probeRole() {
        probes++;
        return 'editor';
      },
    }),
  );
  await store.load();
  await store.load();
  assert.equal(probes, 1, 'une seule vérification par session');
  assert.deepEqual([store.state.role, store.canApply(), store.rulesReadable()], ['editor', false, false]);
  const owner = createStore(
    port({
      async probeRole() {
        return 'owner';
      },
    }),
  );
  await owner.load();
  assert.deepEqual([owner.canApply(), owner.rulesReadable()], [true, true]);
  const old = createStore(port());
  await old.load();
  assert.deepEqual(
    [old.state.role, old.canApply()],
    ['owner', true],
    'sans sonde (essais, ancien port) : on ne bloque personne, Grist tranchera',
  );
});

test('la liste des changements : une phrase par changement, le même nombre partout', async () => {
  const store = createStore(port());
  await store.load();
  store.set({ persona: { ...EDITORS } });
  assert.deepEqual(changeList(store), []);
  assert.equal(changesText(0), 'Aucun changement');
  store.toggle({ effect: 'hide', scope: 'column', tableId: 'Projets', colId: 'Nom' });
  store.setStructureLock(true);
  store.state.draft.link = { attrName: 'Personne', tableId: 'Personnes', lookupColId: 'Email', charId: 'Email' };
  const list = changeList(store);
  assert.deepEqual(
    list.map(c => c.kind),
    ['link', 'new', 'new'],
    "le lien aux personnes d'abord, puis les règles",
  );
  assert.match(list[0].text, /Relier la table « Personnes » \(colonne Email\)/);
  const said = list.map(c => c.text);
  assert.ok(
    said.some(t => /^Cacher la colonne « Nom » de « Projets » pour les éditeurs$/.test(t)),
    said.join(' | '),
  );
  assert.ok(said.includes('Réserver la structure du document aux propriétaires'));
  assert.equal(changesText(list.length), '3 changements');
  assert.equal(changesText(1), '1 changement');
  // Retirer une règle du document, modifier les droits d'une autre.
  store.discard();
  store.removeExisting(10);
  const del = changeList(store);
  assert.equal(del.length, 1);
  assert.match(del[0].text, /^Retirer une règle \(Table Projets · colonne Salaire\)/);
  store.keepExisting(10);
  store.editRule(10, '-R');
  assert.match(changeList(store)[0].text, /^Modifier une règle \(Table Projets · colonne Salaire\) : refusé avant/);
  // Un retour à une sauvegarde passe en premier.
  store.discard();
  store.state.draft.restore = { name: 'Avant application', resources, rules };
  assert.equal(changeList(store)[0].text, 'Revenir aux règles de la sauvegarde « Avant application »');
});

test('les lignes de la fenêtre de validation : huit au plus, le reste compté', () => {
  const list = Array.from({ length: 11 }, (_, i) => ({ kind: 'new', text: `Changement ${i + 1}` }));
  const lines = changeLines(list).split('\n');
  assert.equal(lines.length, 9);
  assert.equal(lines[0], '• Changement 1');
  assert.equal(lines[8], '• … et 3 autres');
  assert.equal(changeLines(list.slice(0, 2)), '• Changement 1\n• Changement 2');
  assert.equal(changeLines(list.slice(0, 9)).split('\n').at(-1), '• … et 1 autre');
});

test('les règles techniques du widget ne sont ni montrées, ni comptées, ni rétablissables', async () => {
  const store = createStore(port());
  await store.load();
  store.set({ persona: { ...EDITORS } });
  const view = store.rulesView();
  assert.equal(
    view.rows.some(r => r.memo === STORAGE_MEMO),
    false,
    "la réserve de la table des sauvegardes n'est pas une règle de la personne",
  );
  assert.deepEqual(
    view.counts,
    { new: 0, mod: 0, keep: 2, del: 0 },
    'deux règles à elle : Salaire caché aux éditeurs et la règle des propriétaires',
  );
  const applied = store.applied();
  assert.equal((applied.get('PermissionsPlus') || { flags: [] }).flags.length, 0, 'aucune pastille « Rétablir » pour la table technique');
  const sim = store.simulate();
  assert.equal(sim.tables.get('PermissionsPlus').hidden, true, 'elle reste bien cachée aux éditeurs, comme Grist');
  assert.deepEqual(
    tablesOf(store, sim).hidden.map(t => t.tableId),
    [],
    "mais elle n'est pas listée parmi les « Tables cachées » de la personne",
  );
  assert.deepEqual(
    tablesOf(store, sim).shown.map(t => t.tableId),
    ['Projets'],
  );
  assert.equal(store.isDirty(), false);
});

test('la structure : une phrase, le détail derrière « Pourquoi ? »', () => {
  assert.equal(structureHeadline({ editors: 'allow' }, { readLimits: true }).kind, 'bad');
  assert.match(structureHeadline({ editors: 'allow' }, { readLimits: true }).text, /formule qui lit tout/);
  assert.equal(structureHeadline({ editors: 'allow' }).kind, 'warn');
  assert.equal(structureHeadline({ editors: 'deny' }).text, 'Seuls les propriétaires changent la structure.');
  assert.match(structureHeadline({ editors: 'deny' }, { readLimits: true }).text, /reste caché/);
  assert.equal(structureHeadline({ editors: 'mixed' }).kind, 'warn');
  assert.ok(STRUCTURE_MEMO.length > 0);
});
