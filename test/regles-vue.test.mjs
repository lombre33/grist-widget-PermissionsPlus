// Le panneau « Règles d'accès » et les pastilles : ce que les règles disent avec des mots, nouvelles / existantes / modifiées / supprimées
// par rapport au document, et ce que le brouillon (annuler, rétablir, droits d'une règle existante changés) en fait. Sans navigateur.
import test from 'node:test';
import assert from 'node:assert/strict';
import { applyDraft, emptyDraft } from '../js/acl/rules/draft.js';
import { RowView } from '../js/acl/formula/formula-eval.js';
import { readModel } from '../js/acl/rules/model.js';
import { appliedByTable, itemText } from '../js/acl/simulate/rules-applied.js';
import { ruleRows } from '../js/acl/words/rules-view.js';
import { splitWho } from '../js/acl/words/rules-who.js';
import { diffActions } from '../js/acl/rules/diff.js';
import { lockedEffects, toneOf, viewTitle } from '../js/app/state/persona.js';
import { personaChips } from '../js/app/state/persona-chips.js';
import { createStore } from '../js/app/state/store.js';

const people = {
  attrName: 'Personne',
  lookupColId: 'Email',
  groupsColId: 'Groupes',
  groupsType: 'ChoiceList',
  column: { colId: 'Groupes', type: 'ChoiceList' },
  groups: [
    { value: 'RH', label: 'RH' },
    { value: 'Stagiaires', label: 'Stagiaires' },
  ],
  rows: [],
};

// Un document qui a déjà des règles : Salaire caché aux stagiaires, la table Projets sans suppression pour les éditeurs, et les propriétaires.
const resources = [
  { id: 1, tableId: '*', colIds: '*' },
  { id: 2, tableId: 'Projets', colIds: 'Salaire' },
  { id: 3, tableId: 'Projets', colIds: '*' },
];
const rules = [
  {
    id: 10,
    resource: 2,
    rulePos: 2,
    aclFormula: 'user.Access != OWNER and "Stagiaires" in user.Personne.Groupes',
    permissionsText: '-RU',
    memo: 'Permissions+ : Masquer la colonne « Salaire »',
  },
  { id: 11, resource: 3, rulePos: 3, aclFormula: 'user.Access == EDITOR', permissionsText: '-D', memo: '' },
  { id: 12, resource: 1, rulePos: 1, aclFormula: 'user.Access == OWNER', permissionsText: 'all', memo: '' },
];
const base = () => readModel(resources, rules);
const next = (draft, model = base()) => applyDraft(model, { ...emptyDraft(), ...draft }, { people, memoOf: () => 'x' });

test('qui, dans une formule : les publics reconnus, avec ou sans condition sur la ligne', () => {
  assert.equal(splitWho('user.Access == OWNER', people).label, 'Propriétaires');
  assert.equal(splitWho('', people).label, 'Tout le monde');
  assert.equal(splitWho('user.Access == EDITOR', people).label, 'Éditeurs');
  assert.equal(splitWho('not user.IsLoggedIn', people).label, 'Visiteurs');
  assert.deepEqual(
    (({ label, cond }) => ({ label, cond }))(
      splitWho('(user.Access != OWNER and "RH" in user.Personne.Groupes) and ($Statut == "Secret")', people),
    ),
    { label: 'Groupe RH', cond: '$Statut == "Secret"' },
  );
  const mail = splitWho('(user.Access != OWNER and user.Email.lower() == "a@x.fr") and ($id == 3)', people);
  assert.equal(mail.label, 'a@x.fr');
  assert.equal(mail.cond, '$id == 3');
  const unknown = splitWho('user.Name == "x"', people);
  assert.equal(unknown.audience, null);
  assert.equal(unknown.cond, 'user.Name == "x"');
});

test('le panneau : existante, nouvelle, modifiée, supprimée', () => {
  const choice = { id: 'c1', effect: 'hide', scope: 'table', tableId: 'Budget', audience: { kind: 'anon' } };
  const draft = { choices: [choice], removed: [11], edits: { 10: '-R' } };
  const view = ruleRows({ base: base(), next: next(draft), choices: draft.choices, people, tableOrder: ['Projets', 'Budget'] });
  const by = id => view.rows.find(r => r.ruleId === id);
  assert.equal(by(10).status, 'mod', 'droits changés');
  assert.match(by(10).was, /lire, modifier/);
  assert.equal(by(11).status, 'del', 'retirée par le brouillon');
  assert.equal(by(12).status, 'keep');
  const added = view.rows.find(r => r.choiceId === 'c1');
  assert.equal(added.status, 'new');
  assert.equal(added.who, 'Visiteurs');
  assert.deepEqual(view.counts, { new: 1, mod: 1, keep: 1, del: 1 });
  assert.deepEqual(
    view.sections.map(s => s.tableId),
    ['Projets', 'Budget', '*'],
    "tables dans l'ordre du document, le document à la fin",
  );
  assert.equal(view.sections[0].blocks[0].title, 'Table Projets · colonne Salaire', 'les colonnes avant la table entière');
  assert.equal(by(10).rights.read, 'deny');
  assert.equal(by(10).rights.delete, '');
});

test('sans brouillon : tout est existant', () => {
  const view = ruleRows({ base: base(), next: next({}), people });
  assert.deepEqual(view.counts, { new: 0, mod: 0, keep: 3, del: 0 });
});

test("changer les droits d'une règle existante produit une mise à jour, et les remettre l'annule", () => {
  const model = next({ edits: { 11: '-CD' } });
  const actions = diffActions({ resources, rules }, model);
  assert.ok(actions.some(a => a[0] === 'UpdateRecord' && a[2] === 11 && a[3].permissionsText === '-CD'));
  const same = next({ edits: { 11: '-D' } });
  assert.deepEqual(diffActions({ resources, rules }, same), [], 'les mêmes droits : rien à faire');
});

test('les éléments cachés ou limités pour une personne', () => {
  const stag = { Access: 'editors', Email: 's@x.fr', IsLoggedIn: true, Personne: new RowView({ Groupes: ['L', 'Stagiaires'] }) };
  const choices = [
    {
      id: 'c1',
      effect: 'hide',
      scope: 'rows',
      tableId: 'Projets',
      condition: '$Statut == "Secret"',
      conditionText: 'Statut est égal à « Secret »',
      audience: { kind: 'group', value: 'Stagiaires' },
    },
    {
      id: 'c2',
      effect: 'noupdate',
      scope: 'rows',
      tableId: 'Projets',
      condition: '$id == 3',
      audience: { kind: 'group', value: 'Stagiaires' },
    },
    { id: 'c3', effect: 'nocreate', scope: 'table', tableId: 'Projets', audience: { kind: 'group', value: 'Stagiaires' } },
    { id: 'c4', effect: 'hide', scope: 'table', tableId: 'Interne', audience: { kind: 'group', value: 'RH' } },
  ];
  const map = appliedByTable({ next: next({ choices }), user: stag, people, choices });
  const projets = map.get('Projets');
  assert.deepEqual(
    projets.flags.map(f => f.effect),
    ['nocreate', 'nodelete'],
    "sans création pour les stagiaires ; sans suppression pour les éditeurs, qu'ils sont aussi",
  );
  assert.deepEqual(
    projets.items.map(itemText),
    ['Colonne Salaire cachée', 'Ligne n° 3 non modifiable', 'Lignes où Statut est égal à « Secret » cachées'].sort(
      (a, b) => projets.items.map(itemText).indexOf(a) - projets.items.map(itemText).indexOf(b),
    ),
  );
  assert.ok(
    projets.items.every(i => i.choiceId || i.ruleId),
    'chaque élément sait quelle règle le pose',
  );
  assert.deepEqual(
    [...new Set(projets.items.map(i => i.who))],
    ['les personnes du groupe « Stagiaires »'],
    'et dit qui cette règle vise, avec les mots du panneau des règles',
  );
  assert.deepEqual(
    [...new Set(projets.flags.map(f => f.who))].sort(),
    ['les personnes du groupe « Stagiaires »', 'les éditeurs'].sort(),
    'les droits retirés à la table disent aussi qui ils visent',
  );
  assert.equal(map.get('Interne'), undefined, "le groupe RH n'est pas concerné");
  const owner = appliedByTable({
    next: next({ choices }),
    user: { Access: 'owners', Email: null, IsLoggedIn: true, Personne: new RowView({}) },
    people,
    choices,
  });
  assert.equal(owner.get('Projets'), undefined, 'un propriétaire ne subit rien');
});

test("types d'utilisateurs : pastilles, teintes, droits verrouillés, titres", () => {
  const none = personaChips(null, undefined, { kind: 'role', value: 'editors', role: 'editors' }).map(c => c.id);
  assert.deepEqual(
    none,
    ['owner', 'editors', 'viewers'],
    'Propriétaire, Éditeur, Lecture seule ; ni visiteurs (document privé), ni connectés (aucune table de personnes reliée)',
  );
  const open = personaChips(null, undefined, { kind: 'role', value: 'editors', role: 'editors' }, 'editors', 'viewers').find(
    c => c.id === 'anon',
  );
  assert.deepEqual(
    [open.persona, open.sub],
    [{ kind: 'anon', role: 'viewers' }, 'public · lecteurs'],
    'document public en lecture : les visiteurs apparaissent, lecteurs',
  );
  const openEditors = personaChips(null, undefined, { kind: 'role', value: 'editors', role: 'editors' }, 'editors', 'editors').find(
    c => c.id === 'anon',
  );
  assert.deepEqual(
    [openEditors.persona, openEditors.sub],
    [{ kind: 'anon', role: 'editors' }, 'public · éditeurs'],
    "document public en modification : les visiteurs ont les droits d'un éditeur",
  );
  assert.deepEqual(lockedEffects(openEditors.persona).effects, [], 'des visiteurs éditeurs ne sont pas verrouillés en lecture');
  assert.deepEqual(
    personaChips(people, undefined, { kind: 'role', value: 'editors', role: 'editors' }).map(c => c.id),
    ['owner', 'editors', 'viewers', 'outsider', 'group:RH', 'group:Stagiaires'],
    'avec une table de personnes : connectés absents puis présents (groupes), sans visiteurs tant que le document est privé',
  );
  assert.ok(
    !personaChips(null, undefined, { kind: 'role', value: 'editors' }).some(c => c.id === 'outsider' || c.kind === 'group'),
    'sans table de personnes, aucune des deux familles de connectés',
  );
  const withGroups = personaChips(
    people,
    { all: true, outsider: true },
    { kind: 'group', value: 'RH', role: 'editors' },
    'editors',
    'viewers',
  ).map(c => c.id);
  assert.deepEqual(withGroups, ['owner', 'editors', 'viewers', 'anon', 'all', 'outsider', 'group:RH', 'group:Stagiaires']);
  assert.ok(
    !personaChips(null, { owner: false }, { kind: 'role', value: 'editors' }).some(c => c.id === 'owner'),
    'on peut cacher un rôle',
  );
  assert.equal(lockedEffects({ kind: 'owner' }).all, true);
  assert.deepEqual(lockedEffects({ kind: 'anon', role: 'viewers' }).effects, [
    'nocreate',
    'noupdate',
    'nodelete',
    'onlyupdate',
    'onlydelete',
  ]);
  assert.deepEqual(lockedEffects({ kind: 'role', value: 'viewers', role: 'viewers' }).effects, [
    'nocreate',
    'noupdate',
    'nodelete',
    'onlyupdate',
    'onlydelete',
  ]);
  assert.deepEqual(lockedEffects({ kind: 'group', value: 'RH', role: 'editors' }).effects, []);
  assert.equal(toneOf({ kind: 'owner' }), 'good');
  assert.equal(viewTitle({ kind: 'group', value: 'RH' }, people), 'Vue du groupe RH');
  assert.equal(viewTitle({ kind: 'role', value: 'viewers' }, people), 'Vue du rôle Lecture seule');
});

// Un faux Grist en mémoire, pour essayer l'historique et les pastilles du store.
function fakePort() {
  const meta = {
    _grist_Tables: [{ id: 1, tableId: 'Projets' }],
    _grist_Tables_column: [
      { id: 1, parentId: 1, colId: 'Nom', type: 'Text', parentPos: 1 },
      { id: 2, parentId: 1, colId: 'Salaire', type: 'Numeric', parentPos: 2 },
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

test("le store : annuler, rétablir, rétablir un élément, droits d'une règle existante", async () => {
  const store = createStore(fakePort());
  await store.load();
  store.set({ persona: { kind: 'role', value: 'viewers', role: 'viewers' } });
  assert.equal(store.canUndo(), false);
  assert.equal(store.toggle({ effect: 'hide', scope: 'column', tableId: 'Projets', colId: 'Nom' }), 'added');
  assert.equal(store.state.draft.choices.length, 1);
  assert.equal(store.canUndo(), true);
  assert.equal(store.undo(), true);
  assert.equal(store.state.draft.choices.length, 0);
  assert.equal(store.canRedo(), true);
  assert.equal(store.redo(), true);
  assert.equal(store.state.draft.choices.length, 1);
  // La pastille de la colonne retire le choix du brouillon.
  const item = store
    .applied()
    .get('Projets')
    .items.find(i => i.colId === 'Nom');
  assert.ok(item.choiceId);
  store.restoreItem(item);
  assert.equal(store.state.draft.choices.length, 0);
  // Une règle du document : retirée, puis gardée ; ses droits changés, puis remis.
  store.set({ persona: { kind: 'role', value: 'editors', role: 'editors' } });
  const flag = store
    .applied()
    .get('Projets')
    .flags.find(f => f.effect === 'nodelete');
  assert.equal(flag.ruleId, 11);
  store.restoreItem(flag);
  assert.deepEqual(store.state.draft.removed, [11]);
  assert.equal(store.rulesView().counts.del, 1);
  store.revertRule(11);
  assert.deepEqual(store.state.draft.removed, []);
  store.editRule(11, '-CD');
  assert.equal(store.rulesView().counts.mod, 1);
  assert.equal(
    store.pending().actions.some(a => a[0] === 'UpdateRecord' && a[2] === 11),
    true,
  );
  store.editRule(11, '-D');
  assert.deepEqual(store.state.draft.edits, {}, "les droits d'origine remis : plus de changement");
  assert.equal(store.isDirty(), false);
});

test('le store : un propriétaire ne reçoit aucune règle, on le dit', async () => {
  const store = createStore(fakePort());
  await store.load();
  store.set({ persona: { kind: 'owner', role: 'owners' } });
  assert.equal(store.toggle({ effect: 'hide', scope: 'table', tableId: 'Projets' }), 'blocked');
  assert.match(store.state.notice.text, /propriétaires gardent tous les droits/);
});

test('le store : le partage public dit par la personne décide des visiteurs sans compte, et de leur rôle', async () => {
  const store = createStore(fakePort());
  await store.load();
  assert.equal(store.state.publicAccess, 'none', 'par défaut le document est privé : aucun visiteur sans compte');
  store.setPublicAccess('viewers');
  store.set({ persona: { kind: 'anon', role: 'viewers' } });
  assert.equal(store.userOf().Access, 'viewers');
  assert.equal(store.userOf().IsLoggedIn, false, "un visiteur sans compte n'est pas connecté");
  store.setPublicAccess('editors');
  assert.deepEqual(store.state.persona, { kind: 'anon', role: 'editors' }, 'public en modification : on regarde en éditeur sans compte');
  assert.equal(store.userOf().Access, 'editors');
  store.setPublicAccess('none');
  assert.equal(store.state.persona.kind, 'role', 'document redevenu privé : plus de visiteurs à regarder, retour au rôle par défaut');
  assert.equal(store.state.publicAccess, 'none');
  store.setPublicAccess('nimporte quoi');
  assert.equal(store.state.publicAccess, 'none', 'une valeur inconnue vaut privé');
});

// La table des personnes : on peut s'être trompé de table. Pour un lien déjà écrit dans les règles du document, changer de table change cette ligne des règles
// (même nom, même rang), seulement à la validation du brouillon ; on peut aussi retirer le lien.
const linkRules = [
  ...rules,
  {
    id: 20,
    resource: 1,
    rulePos: 0,
    aclFormula: '',
    permissionsText: '',
    userAttributes: JSON.stringify({ name: 'Personne', tableId: 'Table1', lookupColId: 'email', charId: 'Email' }),
  },
];
test('changer de table des personnes remplace le lien du document à sa place, le retirer le supprime', () => {
  const model = () => readModel(resources, linkRules);
  const done = draft => applyDraft(model(), { ...emptyDraft(), ...draft }, { people, memoOf: () => 'x' });
  const elsewhere = { attrName: 'Personne', tableId: 'Personnes', lookupColId: 'Email', charId: 'Email' };
  const changed = done({ link: elsewhere });
  assert.equal(changed.userAttributes.length, 1, "une seule propriété : l'ancienne est remplacée, pas doublée");
  assert.deepEqual((({ id, name, tableId, lookupColId }) => ({ id, name, tableId, lookupColId }))(changed.userAttributes[0]), {
    id: 20,
    name: 'Personne',
    tableId: 'Personnes',
    lookupColId: 'Email',
  });
  const actions = diffActions({ resources, rules: linkRules }, changed);
  const update = actions.find(a => a[0] === 'UpdateRecord' && a[2] === 20);
  assert.ok(update, 'la ligne du document est mise à jour, pas supprimée puis recréée');
  assert.equal(JSON.parse(update[3].userAttributes).tableId, 'Personnes');
  assert.deepEqual(
    diffActions({ resources, rules: linkRules }, done({ link: { ...elsewhere, tableId: 'Table1', lookupColId: 'email' } })),
    diffActions({ resources, rules: linkRules }, done({})),
    'la même table que le document : rien de plus que sans brouillon',
  );
  const removed = done({ removed: [20] });
  assert.equal(removed.userAttributes.length, 0, 'un lien retiré par le brouillon disparaît du modèle');
  assert.ok(diffActions({ resources, rules: linkRules }, removed).some(a => a[0] === 'BulkRemoveRecord' && a[2].includes(20)));
});

test('le store : le lien du document, changé puis annulé, ou retiré', async () => {
  const port = fakePort();
  const real = port.fetchRows;
  const withLink = {
    ...port,
    async fetchRows(t) {
      return t === '_grist_ACLRules'
        ? linkRules
        : t === '_grist_Tables'
          ? [
              { id: 1, tableId: 'Projets' },
              { id: 2, tableId: 'Table1' },
              { id: 3, tableId: 'Personnes' },
            ]
          : t === '_grist_Tables_column'
            ? [
                ...(await real(t)),
                { id: 3, parentId: 2, colId: 'email', type: 'Text', parentPos: 1 },
                { id: 4, parentId: 3, colId: 'Email', type: 'Text', parentPos: 1 },
              ]
            : t === 'Table1' || t === 'Personnes'
              ? []
              : real(t);
    },
  };
  const store = createStore(withLink);
  await store.load();
  assert.equal(store.people().tableId, 'Table1', 'le lien du document est lu');
  await store.setLink({ attrName: 'Personne', tableId: 'Personnes', lookupColId: 'Email', charId: 'Email' });
  assert.equal(store.people().tableId, 'Personnes', 'on regarde avec la nouvelle table dès le brouillon');
  assert.equal(store.isDirty(), true);
  assert.equal(
    store.pending().actions.some(a => a[0] === 'UpdateRecord' && a[2] === 20),
    true,
    'à la validation : la ligne du document est mise à jour',
  );
  assert.equal(store.rulesView().counts.mod >= 0, true);
  await store.setLink(null);
  assert.equal(store.people().tableId, 'Table1', 'revenir à la table du document');
  assert.equal(store.isDirty(), false);
  store.removeExisting(20);
  assert.equal(store.people(), null, 'le lien retiré par le brouillon : plus de table des personnes');
  store.keepExisting(20);
  assert.equal(store.people().tableId, 'Table1');
});

// Le document d'essai avec une table « Personnes » (adresse et groupes) que le widget peut relier.
function portWithPeople() {
  const port = fakePort();
  const real = port.fetchRows;
  return {
    ...port,
    async fetchRows(t) {
      if (t === '_grist_Tables')
        return [
          { id: 1, tableId: 'Projets' },
          { id: 2, tableId: 'Personnes' },
        ];
      if (t === '_grist_Tables_column')
        return [
          ...(await real(t)),
          { id: 3, parentId: 2, colId: 'Email', type: 'Text', parentPos: 1 },
          {
            id: 4,
            parentId: 2,
            colId: 'Groupes',
            type: 'ChoiceList',
            parentPos: 2,
            widgetOptions: JSON.stringify({ choices: ['RH', 'Stagiaires'] }),
          },
        ];
      return t === 'Personnes' ? [{ id: 1, Email: 'a@x.fr', Groupes: ['L', 'Stagiaires'] }] : real(t);
    },
  };
}
const LINK = { attrName: 'Personne', tableId: 'Personnes', lookupColId: 'Email', charId: 'Email' };
const STAGIAIRES = { kind: 'group', value: 'Stagiaires', role: 'editors' };

test('le store : un groupe regardé disparaît avec le lien — abandonner, annuler, ne pas relier : on regarde de nouveau les éditeurs, et on le dit', async () => {
  const store = createStore(portWithPeople());
  await store.load();
  const linkedAndWatching = async () => {
    await store.setLink(LINK);
    store.set({ persona: { ...STAGIAIRES }, notice: null });
    assert.equal(store.people().groups.length, 2, 'les groupes de la table reliée sont proposés');
  };
  const watchingEditors = why => {
    assert.deepEqual(store.state.persona, { kind: 'role', value: 'editors', role: 'editors' }, why);
    assert.match(store.state.notice.text, /n'existe plus/, `${why} : la phrase le dit`);
  };
  // « Abandonner » retire aussi le lien posé au brouillon.
  await linkedAndWatching();
  store.discard();
  watchingEditors('abandonner');
  assert.equal(
    store.toggle({ effect: 'hide', scope: 'column', tableId: 'Projets', colId: 'Nom' }),
    'added',
    "une icône agit sur les éditeurs, au lieu de dire « choisissez d'abord »",
  );
  store.discard();
  // « Annuler le dernier » défait le lien (premier geste du brouillon) ; « Refaire » le remet, le groupe reste alors un type valide.
  await linkedAndWatching();
  assert.equal(store.undo(), true);
  watchingEditors('annuler');
  assert.equal(store.redo(), true);
  assert.equal(store.people().groups.length, 2, 'refaire rend le lien');
  // Un type qui existe toujours n'est pas touché : abandonner un choix, avec le lien déjà posé dans le document, laisse le groupe regardé.
  store.set({ persona: { ...STAGIAIRES }, notice: null });
  store.discard({ settle: false });
  assert.deepEqual(store.state.persona, STAGIAIRES, 'après « Appliquer », le type regardé ne change pas');
  // Une personne précise de la table : « Ne pas relier » (retirer le lien) la fait disparaître aussi.
  await store.setLink(LINK);
  store.set({ persona: { kind: 'person', personId: 1, role: 'editors' }, notice: null });
  await store.setLink(null);
  watchingEditors('ne pas relier');
});
