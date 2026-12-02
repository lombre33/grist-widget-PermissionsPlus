// L'ordre des règles (js/acl/shadow.js) : une règle masquée par celle du dessus est dite par la relecture, une exception placée au-dessus d'un refus ne l'est pas,
// et les pastilles des éléments cachés suivent l'ordre. Le même cas est mesuré dans un vrai Grist par test/reel/ordre.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readModel } from '../js/acl/model.js';
import { applyDraft } from '../js/acl/draft.js';
import { lintRules } from '../js/acl/lint.js';
import { appliedByTable } from '../js/acl/rules-view.js';
import { decidedAbove, prepare, shadowFindings, subjectsOf, whoText } from '../js/acl/shadow.js';
import { userForPersona } from '../js/app/simulated-user.js';

const LINK = { attrName: 'Personne', tableId: 'Personnes', lookupColId: 'Email', charId: 'Email' };
const TABLES = [
  {
    tableId: 'Projets',
    columns: [
      { colId: 'Nom', type: 'Text' },
      { colId: 'Salaire', type: 'Numeric' },
      { colId: 'Statut', type: 'Text' },
    ],
  },
  {
    tableId: 'Personnes',
    columns: [
      { colId: 'Email', type: 'Text' },
      { colId: 'Groupes', type: 'ChoiceList' },
    ],
  },
  { tableId: 'PermissionsPlus', columns: [{ colId: 'Contenu', type: 'Text' }] },
];
const ROWS = [
  { id: 1, values: { Email: 'ana@x.fr', Groupes: ['RH'] } },
  { id: 2, values: { Email: 'ben@x.fr', Groupes: ['RH', 'Achats'] } },
  { id: 3, values: { Email: 'cle@x.fr', Groupes: [] } },
];
const PEOPLE = {
  attrName: 'Personne',
  tableId: 'Personnes',
  lookupColId: 'Email',
  groupsColId: 'Groupes',
  groupsType: 'ChoiceList',
  column: { colId: 'Groupes', type: 'ChoiceList' },
  groups: [
    { value: 'RH', label: 'RH' },
    { value: 'Achats', label: 'Achats' },
  ],
  rows: ROWS,
};

const EDITORS = 'user.Access == EDITOR';
const RH = '"RH" in user.Personne.Groupes';

// `rules` = [tableId, colIds, aclFormula, permissionsText] dans l'ordre du document.
function build(rules, { people = PEOPLE, publicAccess = 'none', draft = null } = {}) {
  const keys = [...new Set(rules.map(r => `${r[0]}|${r[1]}`))];
  const resources = keys.map((k, i) => ({ id: i + 1, tableId: k.split('|')[0], colIds: k.split('|')[1] }));
  const rows = rules.map(([t, c, f, p], i) => ({
    id: i + 1,
    resource: keys.indexOf(`${t}|${c}`) + 1,
    aclFormula: f,
    permissionsText: p,
    rulePos: i + 2,
  }));
  rows.push({ id: 99, rulePos: 1, userAttributes: JSON.stringify(LINK) });
  let model = readModel(resources, rows);
  if (draft) model = applyDraft(model, { choices: draft, removed: [], edits: {} }, { people, memoOf: () => 'test' });
  const userOf = persona => userForPersona(persona, people ? LINK : null, people);
  return {
    model,
    people,
    publicAccess,
    userOf,
    schema: { tables: new Map(TABLES.map(t => [t.tableId, { ...t, summary: false }])) },
    storageTable: 'PermissionsPlus',
  };
}
const shadowPoints = ctx => lintRules(ctx).filter(p => p.code === 'shadowed-rule');
const withUsers = ctx =>
  subjectsOf({ people: ctx.people, publicAccess: ctx.publicAccess }).map(s => ({ ...s, user: ctx.userOf(s.persona) }));

test("l'éditeur d'un groupe sous une règle « éditeurs : pas de lecture » : la règle du groupe est masquée, et le dit", () => {
  const points = shadowPoints(
    build([
      ['Projets', '*', EDITORS, '-R'],
      ['Projets', '*', RH, '+R'],
    ]),
  );
  assert.equal(points.length, 1);
  const [p] = points;
  assert.equal(p.level, 'warn');
  assert.equal(
    p.title,
    'Règle masquée pour les éditeurs du groupe « RH » (« Projets »)',
    'qui est touché : les éditeurs du groupe, pas les lecteurs ni les propriétaires du groupe',
  );
  assert.match(p.detail, /donne le droit de lire à les éditeurs du groupe « RH », mais/);
  assert.match(p.detail, /« user\.Access == EDITOR », placée au-dessus, décide avant/);
  assert.match(p.detail, /haut en bas/);
  assert.equal(p.tableId, 'Projets');
  assert.deepEqual(
    p.context.causes.map(c => [c.label, c.formula]),
    [
      ['Règle masquée', RH],
      ['Règle au-dessus', EDITORS],
    ],
    'la règle masquée puis celle qui décide à sa place, chacune avec son lien',
  );
  assert.deepEqual(
    p.context.causes.map(c => c.status),
    ['existing', 'existing'],
  );
});

test("l'ordre inverse (l'exception au-dessus du refus) est voulu : aucun point", () => {
  assert.deepEqual(
    shadowPoints(
      build([
        ['Projets', '*', RH, '+R'],
        ['Projets', '*', EDITORS, '-R'],
      ]),
    ),
    [],
  );
});

test("un refus que le dessus accorde déjà à tous ceux qu'il vise : il ne retire rien, et le dit", () => {
  const points = shadowPoints(
    build([
      ['Projets', '*', 'user.IsLoggedIn', '+R'],
      ['Projets', '*', RH, '-R'],
    ]),
  );
  assert.equal(points.length, 1);
  assert.match(points[0].title, /^Un refus ne s'applique pas à .*groupe « RH ».*\(« Projets »\)$/);
  assert.match(points[0].detail, /refuse le droit de lire/);
  assert.match(points[0].detail, /l'accorde d'abord/);
  assert.deepEqual(
    points[0].context.causes.map(c => c.label),
    ['Règle masquée', 'Règle au-dessus'],
  );
});

test('rien à dire : deux refus pour les mêmes personnes, une règle du dessus qui dépend de la ligne, des règles qui ne se croisent pas', () => {
  assert.deepEqual(
    shadowPoints(
      build([
        ['Projets', '*', EDITORS, '-R'],
        ['Projets', '*', 'user.Access == EDITOR and "RH" in user.Personne.Groupes', '-R'],
      ]),
    ),
    [],
    'deux refus : la seconde est inutile mais ne cache rien de grave',
  );
  assert.deepEqual(
    shadowPoints(
      build([
        ['Projets', '*', 'user.Access == EDITOR and rec.Statut == "Secret"', '-R'],
        ['Projets', '*', RH, '+R'],
      ]),
    ),
    [],
    'selon la ligne : le groupe lit encore les autres lignes',
  );
  assert.deepEqual(
    shadowPoints(
      build([
        ['Projets', '*', 'user.Access == VIEWER', '-R'],
        ['Projets', '*', 'user.Access == EDITOR and "Achats" in user.Personne.Groupes', '+R'],
      ]),
    ),
    [],
  );
  assert.deepEqual(
    shadowPoints(
      build([
        ['Projets', '*', 'user.Access != OWNER and not ("RH" in user.Personne.Groupes)', '-R'],
        ['Projets', '*', RH, '+R'],
      ]),
    ),
    [],
    'le refus ne vise pas le groupe',
  );
  assert.deepEqual(
    shadowPoints(
      build([
        ['Projets', '*', 'user.Acces == EDITOR', '-R'],
        ['Projets', '*', RH, '+R'],
      ]),
    ),
    [],
    'une formule qui ne vise jamais personne ne masque rien',
  );
});

test("un lecteur n'écrit jamais : une règle d'écriture masquée pour des lecteurs n'est pas dite", () => {
  assert.deepEqual(
    shadowPoints(
      build([
        ['Projets', '*', 'user.Access == VIEWER', '-U'],
        ['Projets', '*', RH, '+U'],
      ]),
    ),
    [],
  );
  assert.equal(
    shadowPoints(
      build([
        ['Projets', '*', 'user.Access == VIEWER', '-R'],
        ['Projets', '*', RH, '+R'],
      ]),
    ).length,
    1,
    'mais pour la lecture, oui',
  );
});

test('droit par droit : seul le droit retiré plus haut est masqué', () => {
  const points = shadowPoints(
    build([
      ['Projets', '*', EDITORS, '-U'],
      ['Projets', '*', RH, '+RU'],
    ]),
  );
  assert.equal(points.length, 1);
  assert.match(points[0].detail, /donne le droit de modifier à/, "lire n'est pas retiré par la règle du dessus : seul modifier est masqué");
  assert.doesNotMatch(points[0].detail, /lire et modifier|modifier et lire/);
});

test('une règle de colonne est comparée aux règles de la même colonne, pas à celles de la table', () => {
  const points = shadowPoints(
    build([
      ['Projets', 'Salaire', EDITORS, '-R'],
      ['Projets', 'Salaire', RH, '+R'],
    ]),
  );
  assert.equal(points.length, 1);
  assert.match(points[0].title, /\(« Projets » · Salaire\)$/);
  assert.deepEqual(
    shadowPoints(
      build([
        ['Projets', '*', EDITORS, '-R'],
        ['Projets', 'Salaire', RH, '+R'],
      ]),
    ),
    [],
    "la colonne passe avant la table : ce n'est pas la même liste",
  );
});

test("une règle que le brouillon pose au-dessus d'une règle du document la masque : « Règle au-dessus (brouillon) »", () => {
  const ctx = build([['Projets', '*', RH, '+RU']], {
    draft: [{ id: 'c1', effect: 'hide', scope: 'table', tableId: 'Projets', audience: { kind: 'role', value: 'editors' } }],
  });
  const points = shadowPoints(ctx);
  assert.equal(points.length, 1);
  assert.match(points[0].title, /^Règle masquée pour les éditeurs du groupe « RH »/);
  assert.deepEqual(
    points[0].context.causes.map(c => [c.label, c.status]),
    [
      ['Règle masquée', 'existing'],
      ['Règle au-dessus', 'new'],
    ],
  );
  assert.deepEqual(shadowPoints(build([['Projets', '*', RH, '+RU']])), [], 'sans le brouillon, rien');
});

test('les tables que le widget gère lui-même et les règles spéciales ne sont pas relues', () => {
  assert.deepEqual(
    shadowPoints(
      build([
        ['PermissionsPlus', '*', EDITORS, '-R'],
        ['PermissionsPlus', '*', RH, '+R'],
      ]),
    ),
    [],
  );
  assert.deepEqual(
    shadowPoints(
      build([
        ['*SPECIAL', 'AccessRules', EDITORS, '-R'],
        ['*SPECIAL', 'AccessRules', RH, '+R'],
      ]),
    ),
    [],
  );
});

test('sans table des personnes, seuls les rôles se comparent', () => {
  const ctx = build(
    [
      ['Projets', '*', EDITORS, '-R'],
      ['Projets', '*', 'user.Access in [EDITOR, VIEWER]', '+R'],
    ],
    { people: null },
  );
  const points = shadowPoints(ctx);
  assert.equal(points.length, 1);
  assert.match(points[0].title, /^Règle masquée pour les éditeurs \(/);
});

test("les sujets : rôles, visiteurs d'un document public, groupes, personnes", () => {
  const ids = ({ people, publicAccess }) => subjectsOf({ people, publicAccess }).map(s => s.id);
  assert.deepEqual(ids({ people: null, publicAccess: 'none' }), ['owners', 'editors', 'viewers']);
  assert.ok(ids({ people: null, publicAccess: 'viewers' }).includes('anon'));
  const withPeople = ids({ people: PEOPLE, publicAccess: 'none' });
  assert.ok(
    withPeople.includes('editors:group:RH') && withPeople.includes('viewers:group:Achats') && withPeople.includes('owners:person:3'),
  );
  assert.equal(subjectsOf({ people: PEOPLE, maxPeople: 1 }).filter(s => s.kind === 'person').length, 3, 'une personne par rôle au plus');
});

test('dire pour qui : un rôle entier se dit seul, sinon ses groupes, sinon ses personnes', () => {
  const ctx = build([]);
  const subjects = withUsers(ctx);
  const by = (...ids) => subjects.filter(s => ids.includes(s.id));
  const every = role => subjects.filter(s => s.role === role);
  assert.equal(whoText(every('editors'), subjects, PEOPLE), 'les éditeurs');
  assert.equal(whoText(by('editors:group:RH'), subjects, PEOPLE), 'les éditeurs du groupe « RH »');
  assert.equal(whoText(by('editors:group:RH', 'editors:group:Achats'), subjects, PEOPLE), 'les éditeurs des groupes « RH » et « Achats »');
  assert.equal(whoText(by('editors'), subjects, PEOPLE), 'les éditeurs absents de la table « Personnes »');
  assert.equal(whoText(by('viewers:person:3'), subjects, PEOPLE), 'cle@x.fr (lecteur)');
  const four = by('owners:group:RH', 'editors:group:RH', 'editors:group:Achats', 'viewers:group:RH');
  assert.equal(
    whoText(four, subjects, PEOPLE),
    'les propriétaires du groupe « RH », les éditeurs des groupes « RH » et « Achats » et les lecteurs du groupe « RH »',
  );
  const public4 = withUsers(build([], { publicAccess: 'viewers' }));
  assert.equal(
    whoText(
      public4.filter(s => ['owners:group:RH', 'editors:group:RH', 'viewers:group:RH', 'anon'].includes(s.id)),
      public4,
      PEOPLE,
    ),
    'les propriétaires du groupe « RH », les éditeurs du groupe « RH », les lecteurs du groupe « RH » et 1 autre',
    'trois types au plus sont nommés',
  );
});

test('shadowFindings : qui perd quel droit, par quelle règle', () => {
  const ctx = build([
    ['Projets', '*', EDITORS, '-R'],
    ['Projets', '*', RH, '+R'],
  ]);
  const [found] = shadowFindings(ctx.model, withUsers(ctx));
  assert.equal(found.rule.aclFormula, RH);
  assert.equal(found.never, false, 'elle décide encore pour les lecteurs et les propriétaires du groupe');
  assert.deepEqual([...new Set(found.lost.map(l => l.subject.role))], ['editors']);
  assert.ok(found.lost.every(l => l.bit === 'read' && l.by.rule.aclFormula === EDITORS));
  const dead = build([
    ['Projets', '*', 'user.IsLoggedIn', '+R'],
    ['Projets', '*', RH, '-R'],
  ]);
  assert.equal(shadowFindings(dead.model, withUsers(dead))[0].never, true);
});

test('decidedAbove : la première règle qui vise sûrement la personne décide, celles qui lisent la ligne ne comptent pas', () => {
  const ctx = build([]);
  const user = ctx.userOf({ kind: 'person', personId: 1, role: 'editors' });
  const rule = (aclFormula, permissionsText) =>
    prepare({ aclFormula, permissionsText, tree: build([['T', '*', aclFormula, permissionsText]]).model.resources[0].rules[0].tree });
  assert.deepEqual(decidedAbove([rule(RH, '+R'), rule(EDITORS, '-RU')], user), { read: 'allow', update: 'deny' });
  assert.deepEqual(
    decidedAbove([rule('user.Access == EDITOR and rec.Statut == "x"', '-R')], user),
    {},
    "selon la ligne : rien n'est décidé pour la personne entière",
  );
  assert.deepEqual(decidedAbove([rule('user.Access == OWNER', '+R')], user), {});
});

// ---- Les pastilles suivent l'ordre ----
function applied(rules, persona) {
  const ctx = build(rules);
  return appliedByTable({ next: ctx.model, user: ctx.userOf(persona), people: PEOPLE }).get('Projets') || { flags: [], items: [] };
}
const EDITOR_ANA = { kind: 'person', personId: 1, role: 'editors' };
const effects = result => result.flags.map(f => f.effect);

test("pastilles : un refus sous une règle qui accorde le droit ne s'affiche pas, au-dessus il s'affiche", () => {
  assert.deepEqual(
    effects(
      applied(
        [
          ['Projets', '*', RH, '+U'],
          ['Projets', '*', EDITORS, '-U'],
        ],
        EDITOR_ANA,
      ),
    ),
    [],
    "« RH modifie » d'abord : la personne du groupe modifie",
  );
  assert.deepEqual(
    effects(
      applied(
        [
          ['Projets', '*', EDITORS, '-U'],
          ['Projets', '*', RH, '+U'],
        ],
        EDITOR_ANA,
      ),
    ),
    ['noupdate'],
  );
  assert.deepEqual(
    effects(
      applied(
        [
          ['Projets', '*', EDITORS, '-U'],
          ['Projets', '*', RH, '+U'],
        ],
        { kind: 'person', personId: 3, role: 'editors' },
      ),
    ),
    ['noupdate'],
    'hors du groupe, le refus vaut dans les deux ordres',
  );
  assert.deepEqual(
    effects(
      applied(
        [
          ['Projets', '*', RH, '+U'],
          ['Projets', '*', EDITORS, '-U'],
        ],
        { kind: 'person', personId: 3, role: 'editors' },
      ),
    ),
    ['noupdate'],
  );
});

test('pastilles : seul le droit accordé plus haut est retiré de la pastille, les autres refus restent', () => {
  assert.deepEqual(
    effects(
      applied(
        [
          ['Projets', '*', RH, '+R'],
          ['Projets', '*', EDITORS, '-CRUD'],
        ],
        EDITOR_ANA,
      ),
    ).sort(),
    ['nocreate', 'nodelete', 'noupdate'],
    'la table se lit, mais ni ajout, ni modification, ni suppression',
  );
  assert.deepEqual(
    effects(
      applied(
        [
          ['Projets', '*', EDITORS, '-CRUD'],
          ['Projets', '*', RH, '+R'],
        ],
        EDITOR_ANA,
      ),
    ),
    ['hide'],
  );
});

test('pastilles : un refus sous un refus reste affiché (chacun se rétablit à part), et sous une règle qui lit la ligne aussi', () => {
  assert.equal(
    applied(
      [
        ['Projets', '*', EDITORS, '-U'],
        ['Projets', '*', 'user.Access != OWNER', '-U'],
      ],
      EDITOR_ANA,
    ).flags.length,
    2,
  );
  assert.deepEqual(
    effects(
      applied(
        [
          ['Projets', '*', 'user.Access == EDITOR and rec.Statut == "x"', '+U'],
          ['Projets', '*', EDITORS, '-U'],
        ],
        EDITOR_ANA,
      ),
    ),
    ['noupdate'],
    'seules certaines lignes sont accordées plus haut',
  );
});

test("pastilles : une colonne cachée sous une règle qui la lit n'est pas annoncée cachée", () => {
  const hidden = result => result.items.map(i => `${i.colId}:${i.effect}`);
  assert.deepEqual(
    hidden(
      applied(
        [
          ['Projets', 'Salaire', RH, '+R'],
          ['Projets', 'Salaire', EDITORS, '-R'],
        ],
        EDITOR_ANA,
      ),
    ),
    [],
  );
  assert.deepEqual(
    hidden(
      applied(
        [
          ['Projets', 'Salaire', EDITORS, '-R'],
          ['Projets', 'Salaire', RH, '+R'],
        ],
        EDITOR_ANA,
      ),
    ),
    ['Salaire:hide'],
  );
});
