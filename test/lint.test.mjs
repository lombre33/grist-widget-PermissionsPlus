// La relecture de sécurité (js/acl/review/lint.js) : chaque contrôle s'allume sur le piège et reste éteint sur la forme sûre.
import test from 'node:test';
import assert from 'node:assert/strict';
import { applyDraft } from '../js/acl/rules/draft.js';
import { parseFormula } from '../js/acl/formula/formula-parse.js';
import { emptyComparisons, substringTests, targetsViewers, unknownNames } from '../js/acl/formula/formula-patterns.js';
import { lintRules } from '../js/acl/review/lint.js';
import { userForPersona } from '../js/app/state/people-view.js';
import { causeOf } from '../js/acl/review/lint-context.js';
import { Ruler } from '../js/acl/simulate/ruler.js';
import { modelOfRules } from './modele-de-regles.mjs';

const LINK = { attrName: 'Personne', tableId: 'Personnes', lookupColId: 'Email', charId: 'Email' };
const ATTRS = new Set(['Personne']);
const TABLES = [
  {
    tableId: 'Projets',
    columns: [
      { colId: 'Nom', type: 'Text' },
      { colId: 'Service', type: 'Text' },
      { colId: 'Emails', type: 'Text' },
      { colId: 'Tags', type: 'ChoiceList' },
    ],
  },
  {
    tableId: 'Personnes',
    columns: [
      { colId: 'Email', type: 'Text' },
      { colId: 'Service', type: 'Text' },
      { colId: 'Groupes', type: 'ChoiceList' },
    ],
  },
  { tableId: 'PermissionsPlus', columns: [{ colId: 'Contenu', type: 'Text' }] },
];
const PEOPLE_ROWS = [
  { id: 1, values: { Email: 'a@x.fr', Service: 'RH', Groupes: ['RH'] } },
  { id: 2, values: { Email: 'b@x.fr', Service: '', Groupes: [] } },
];

// Un contexte de relecture : `rules` = [tableId, colIds, aclFormula, permissionsText] dans l'ordre ; le lien « Personne » est posé sauf `link: false`.
function context({ rules = [], link = true, rows = PEOPLE_ROWS, publicAccess = 'none', tables = TABLES, draft = null } = {}) {
  let model = modelOfRules(rules, link ? LINK : null);
  const schema = { tables: new Map(tables.map(t => [t.tableId, { ...t, summary: false }])) };
  const people = link
    ? {
        attrName: 'Personne',
        tableId: 'Personnes',
        lookupColId: 'Email',
        groupsColId: 'Groupes',
        groupsType: 'ChoiceList',
        groups: [],
        rows,
      }
    : null;
  if (draft) model = applyDraft(model, { choices: draft, removed: [], edits: {} }, { people, memoOf: () => 'test' });
  return {
    model,
    schema,
    people,
    publicAccess,
    storageTable: 'PermissionsPlus',
    userOf: persona => userForPersona(persona, link ? LINK : null, people),
  };
}
const codes = ctx => lintRules(ctx).map(p => p.code);
const tree = f => parseFormula(f);

test("valeurs vides égales : la comparaison nue s'allume, la forme gardée reste éteinte", () => {
  const hits = f => emptyComparisons(tree(f), ATTRS).map(h => h.rec);
  assert.deepEqual(hits('rec.Service == user.Personne.Service'), ['Service']);
  assert.deepEqual(hits('user.Personne.Service == rec.Service'), ['Service'], "dans l'autre sens");
  assert.deepEqual(
    hits('user.Access != OWNER and rec.Service == user.Personne.Service'),
    ['Service'],
    'un « et » sans garde ne protège pas',
  );
  assert.deepEqual(hits('rec.Service == user.Personne.Service or rec.Resp == user.Email'), ['Service'], 'dans un « ou » aussi');
  assert.deepEqual(
    hits('rec.Service or user.Personne.Service and rec.Service == user.Personne.Service'),
    [],
    'le « et » garde sa branche (il lie plus fort que « ou »)',
  );
  assert.deepEqual(hits('rec.Service.lower() == user.Personne.Service.lower()'), ['Service'], 'lower() ne change rien');
  assert.deepEqual(hits('rec.Service and user.Personne.Service and rec.Service == user.Personne.Service'), []);
  assert.deepEqual(
    hits('user.Personne.Service and rec.Service == user.Personne.Service'),
    [],
    'une seule des deux gardes suffit : les deux ne peuvent plus être vides',
  );
  assert.deepEqual(hits('rec.Service != "" and rec.Service == user.Personne.Service'), []);
  assert.deepEqual(hits('user.Personne.Service is not None and rec.Service == user.Personne.Service'), []);
  assert.deepEqual(hits('rec.Resp == user.Email'), [], "user.Email n'est jamais vide (même pour un visiteur : anon@getgrist.com)");
  assert.deepEqual(hits('rec.Service == "RH"'), [], 'une valeur fixe');
  assert.deepEqual(hits('not (rec.Service and rec.Service == user.Personne.Service)'), [], 'la garde reste dans le « et »');
});

test("noms inconnus : user.Acces et une colonne de personne qui n'existe pas", () => {
  const columnsOf = name => (name === 'Personne' ? ['Email', 'Service', 'Groupes'] : null);
  const found = f => unknownNames(tree(f), ATTRS, columnsOf);
  assert.deepEqual(found('user.Acces == OWNER'), ['user.Acces']);
  assert.deepEqual(found('user.Personne.Serv == "RH"'), ['user.Personne.Serv']);
  assert.deepEqual(
    found('user.Access == OWNER and user.Email.lower() == "a@x.fr" and "RH" in user.Personne.Groupes and user.LinkKey.UUID'),
    [],
    'les champs de user et les colonnes qui existent',
  );
  assert.deepEqual(found('user.Personne.Email.lower() == "a@x.fr" and user.Personne.id == 1'), [], 'id et lower() ne sont pas des fautes');
});

test("« in » sur du texte : une partie du texte, pas l'égalité", () => {
  const typeOf = c => ({ Emails: 'Text', Tags: 'ChoiceList' })[c] || '';
  const found = f => substringTests(tree(f), typeOf);
  assert.deepEqual(found('user.Email in "a@x.fr,b@x.fr"'), ['"a@x.fr,b@x.fr"']);
  assert.deepEqual(found('user.Email in rec.Emails'), ['rec.Emails'], 'une colonne de texte');
  assert.deepEqual(found('"RH" in rec.Tags'), [], 'une liste de choix');
  assert.deepEqual(found('user.Email in ["a@x.fr", "b@x.fr"]'), [], 'une vraie liste');
  assert.deepEqual(found('"RH" in user.Personne.Groupes'), []);
});

test("règle pour les lecteurs qui donne l'écriture : sans effet", () => {
  assert.equal(targetsViewers(tree('user.Access == VIEWER')), true);
  assert.equal(targetsViewers(tree('user.Access in [VIEWER]')), true);
  assert.equal(targetsViewers(tree('user.Access == EDITOR')), false);
  assert.equal(targetsViewers(tree('user.Access in [EDITOR, VIEWER]')), false);
  assert.equal(
    targetsViewers(['Eq', ['Attr', ['Name', 'user'], 'Access'], ['Name', 'VIEWER']]),
    true,
    "l'arbre de Grist garde le nom VIEWER",
  );
  assert.ok(codes(context({ rules: [['Projets', '*', 'user.Access == VIEWER', '+U']] })).includes('viewer-write'));
  assert.ok(
    !codes(context({ rules: [['Projets', '*', 'user.Access == VIEWER', '+R']] })).includes('viewer-write'),
    'la lecture est permise',
  );
  assert.ok(!codes(context({ rules: [['Projets', '*', 'user.Access == EDITOR', '+U']] })).includes('viewer-write'));
});

test('table des personnes : modifiable par les éditeurs = danger, réservée = rien', () => {
  const group = ['Projets', '*', '"RH" in user.Personne.Groupes', '+R'];
  const open = lintRules(context({ rules: [group] })).find(p => p.code === 'people-open');
  assert.equal(open.level, 'danger');
  assert.deepEqual(open.fix.choice, { effect: 'hide', scope: 'table', tableId: 'Personnes', audience: { kind: 'all' } });
  assert.ok(
    !codes(context({ rules: [['Projets', '*', 'user.Access == OWNER', '+R']] })).includes('people-open'),
    'aucune règle ne lit la table des personnes : rien à protéger',
  );
  assert.ok(
    !codes(context({ rules: [['Personnes', '*', 'user.Access != OWNER', '-CRUD'], group] })).includes('people-open'),
    'réservée aux propriétaires',
  );
  assert.ok(
    codes(
      context({
        rules: [['Personnes', 'Groupes,Email', 'user.Access != OWNER', '-U'], ['Personnes', '*', 'user.Access != OWNER', '-C'], group],
      }),
    ).includes('people-open'),
    'colonnes verrouillées mais suppression encore permise (mesuré : 200)',
  );
  assert.ok(
    !codes(context({ rules: [group], draft: [open.fix.choice] })).includes('people-open'),
    'le correctif du brouillon règle le point',
  );
});

test('sauvegardes de règles : lisibles ou modifiables par des non-propriétaires = danger', () => {
  const open = lintRules(context({ rules: [] })).find(p => p.code === 'backup-open');
  assert.equal(open.level, 'danger');
  assert.equal(open.fix.choice.tableId, 'PermissionsPlus');
  assert.ok(!codes(context({ rules: [['PermissionsPlus', '*', 'user.Access != OWNER', '-CRUDS']] })).includes('backup-open'));
  assert.ok(!codes(context({ rules: [], draft: [open.fix.choice] })).includes('backup-open'));
  assert.ok(
    !codes(context({ rules: [], tables: TABLES.slice(0, 2) })).includes('backup-open'),
    'pas de table de sauvegardes : rien à dire',
  );
});

test('propriétaires : une règle de lecture qui les cache aussi', () => {
  const owners = rules =>
    lintRules(context({ rules, link: false }))
      .filter(p => p.code === 'owners-limited')
      .map(p => [p.tableId, p.level]);
  assert.deepEqual(owners([['Projets', 'Nom', 'user.Access == EDITOR', '-R']]), [], 'la règle vise les éditeurs');
  assert.deepEqual(owners([['Projets', 'Nom', '', '-R']]), [['Projets', 'warn']], 'une colonne cachée à tous, propriétaires compris');
  assert.deepEqual(owners([['Projets', '*', 'rec.Service == "RH"', '-R']]), [['Projets', 'warn']], 'des lignes cachées à tous');
  assert.deepEqual(owners([['Projets', '*', '', '-R']]), [['Projets', 'danger']], 'la table entière');
  assert.deepEqual(owners([['Projets', 'Nom', 'user.Access != OWNER', '-R']]), []);
});

// Les lignes de « Projets » comme Grist les rend (une ligne = un objet).
const PROJETS = [
  { id: 1, Nom: 'Alpha', Service: 'RH' },
  { id: 2, Nom: 'Beta', Service: 'IT' },
  { id: 3, Nom: 'Gamma', Service: 'RH' },
  { id: 4, Nom: 'Delta', Service: 'RH' },
  { id: 5, Nom: '', Service: 'RH' },
];
const ownersPoint = (rules, { rows = null, complete = true } = {}) =>
  lintRules({ ...context({ rules, link: false }), rowsOf: t => (t === 'Projets' ? rows : null), rowsComplete: () => complete }).find(
    p => p.code === 'owners-limited',
  );

test("propriétaires : le point dit la règle en cause (phrase, formule, repère) et ce qu'elle cache", () => {
  const point = ownersPoint([['Projets', '*', 'rec.Service == "RH"', '-R']]);
  const { causes, hides, more, tableId } = point.context;
  assert.equal(tableId, 'Projets');
  assert.equal(more, 0);
  assert.equal(causes.length, 1);
  assert.equal(
    causes[0].sentence,
    'Tout le monde ne voit pas les lignes de « Projets » où Service est égal à « RH ».',
    'la règle en une phrase',
  );
  assert.equal(causes[0].formula, 'rec.Service == "RH"', 'la formule reste à part (info-bulle)');
  assert.deepEqual(causes[0].ref, { rule: '1', tableId: 'Projets' }, 'le repère de la ligne du panneau des règles');
  assert.equal(causes[0].status, 'existing');
  assert.equal(causes[0].partial, true, 'elle lit la ligne : elle ne retire que certaines lignes');
  assert.deepEqual(
    hides,
    [{ kind: 'rows', label: 'Lignes cachées', text: 'celles où Service est égal à « RH »', stat: null, needsRows: true, note: null }],
    'sans les lignes : le type de lignes, pas leur nombre',
  );
});

test('propriétaires : les lignes chargées donnent le nombre et des exemples', () => {
  const rules = [['Projets', '*', 'rec.Service == "RH"', '-R']];
  const [hide] = ownersPoint(rules, { rows: PROJETS }).context.hides;
  assert.equal(hide.needsRows, false);
  assert.equal(
    hide.stat,
    '4 sur 5 (#1 Alpha, #3 Gamma, #4 Delta…)',
    'quatre lignes sur cinq ; trois exemples, reconnus par le numéro et le premier texte',
  );
  const none = ownersPoint([['Projets', '*', 'rec.Service == "Direction"', '-R']], { rows: PROJETS }).context.hides[0];
  assert.equal(none.stat, '0 sur 5', "aucune ligne n'est encore concernée");
  assert.equal(ownersPoint(rules, { rows: PROJETS.filter(r => r.Service === 'IT') }).context.hides[0].stat, '0 sur 1');
  assert.equal(
    ownersPoint(rules, { rows: [{ id: 5, Nom: '', Service: 'RH' }] }).context.hides[0].stat,
    '1 sur 1 (#5 RH)',
    "la première valeur de texte qui n'est pas vide",
  );
});

test('propriétaires : des lignes que Grist cache déjà au widget ne se comptent pas', () => {
  const rules = [['Projets', '*', 'rec.Service == "RH"', '-R']];
  const [hide] = ownersPoint(rules, { rows: PROJETS.filter(r => r.Service !== 'RH'), complete: false }).context.hides;
  assert.equal(hide.stat, null, 'les lignes lues sont celles que la règle laisse voir : en tirer un nombre serait faux');
  assert.equal(hide.needsRows, false, "et les charger n'y changerait rien : pas de bouton");
  assert.match(hide.note, /Grist ne les montre pas non plus à ce widget/);
  assert.equal(hide.text, 'celles où Service est égal à « RH »', 'le type de lignes se dit quand même');
  assert.equal(ownersPoint(rules, { complete: false }).context.hides[0].needsRows, false, 'même sans les lignes chargées');
});

test('propriétaires : une colonne cachée, une table fermée, des cases vides', () => {
  const column = ownersPoint([['Projets', 'Nom', 'user.Access != EDITOR', '-R']]).context;
  assert.deepEqual(column.hides, [{ kind: 'columns', label: 'Colonnes cachées', text: '« Nom »', names: ['Nom'] }]);
  assert.equal(column.causes[0].partial, false);
  assert.equal(column.causes[0].sentence, "Toute personne qui n'est pas éditeur ne voit pas la colonne « Nom » de « Projets ».");
  const closed = ownersPoint([['Projets', '*', '', '-R']]);
  assert.equal(closed.level, 'danger');
  assert.deepEqual(closed.context.hides, [], 'la table entière : le titre le dit déjà, pas de colonne par colonne');
  assert.equal(closed.context.causes[0].formula, '', 'une règle sans condition');
  const cells = ownersPoint([['Projets', 'Nom', 'rec.Service == "RH"', '-R']], { rows: PROJETS });
  assert.equal(
    cells.title,
    'Les propriétaires ne voient pas toutes les cases de « Projets »',
    "aucune ligne n'est retirée : ce sont des cases",
  );
  assert.deepEqual(cells.context.hides, [
    {
      kind: 'cells',
      label: 'Cases vides',
      text: 'colonne « Nom » sur les lignes où Service est égal à « RH »',
      names: ['Nom'],
      stat: '4 sur 5 (#1 Alpha, #3 Gamma, #4 Delta…)',
      needsRows: false,
      note: null,
    },
  ]);
});

test("propriétaires : seules les règles qui les visent sont en cause, dans l'ordre de Grist", () => {
  const rules = [
    ['Projets', '*', 'user.Access == OWNER', '+R'],
    ['Projets', '*', 'rec.Service == "RH"', '-R'],
  ];
  assert.equal(ownersPoint(rules), undefined, 'une règle « propriétaires » en tête tranche : la suivante ne compte plus');
  const two = ownersPoint([
    ['Projets', '*', 'rec.Service == "RH"', '-R'],
    ['Projets', '*', 'rec.Service == "IT"', '-R'],
    ['Projets', 'Nom', 'user.Access != EDITOR', '-R'],
  ]).context;
  assert.deepEqual(
    two.causes.map(c => c.formula),
    ['user.Access != EDITOR', 'rec.Service == "RH"', 'rec.Service == "IT"'],
    "les règles de colonne d'abord, puis celles de la table, chacune une fois",
  );
  assert.deepEqual(
    two.hides.map(h => h.kind),
    ['columns', 'rows'],
    'colonnes et lignes se disent chacune',
  );
  const many = ownersPoint([
    ['Projets', '*', 'rec.Service == "A"', '-R'],
    ['Projets', '*', 'rec.Service == "B"', '-R'],
    ['Projets', '*', 'rec.Service == "C"', '-R'],
    ['Projets', '*', 'rec.Service == "D"', '-R'],
  ]).context;
  assert.equal(many.causes.length, 3);
  assert.equal(many.more, 1, 'trois règles au plus, le reste est compté');
  assert.equal(
    many.hides[0].text,
    'celles où Service est égal à « A » ou Service est égal à « B » ou Service est égal à « C » ou Service est égal à « D »',
  );
});

test('une règle posée par le brouillon se reconnaît à son choix ; une règle illisible garde sa formule', () => {
  const rule = { aclFormula: 'rec.Service == "RH"', permissionsText: '-R', choiceId: 'c-1', origin: 'draft' };
  const cause = causeOf({ rule, tableId: 'Projets' });
  assert.deepEqual([cause.ref, cause.status], [{ rule: 'c-1', tableId: 'Projets' }, 'new']);
  const odd = ownersPoint([['Projets', '*', 'rec.Service.startswith("R")', '-R']]).context;
  assert.equal(odd.causes[0].understood, false, "la règle n'est pas dite en entier : la formule est montrée telle quelle");
  assert.equal(odd.causes[0].formula, 'rec.Service.startswith("R")');
  assert.equal(odd.hides[0].text, 'selon la formule de la règle');
});

test('les autres points renvoient à leur règle ou à leur table', () => {
  const unknown = lintRules(context({ rules: [['Projets', '*', 'user.Acces == OWNER', '-R']], link: false })).find(
    p => p.code === 'unknown-names',
  );
  assert.equal(unknown.context.causes[0].formula, 'user.Acces == OWNER', 'la règle qui a déclenché le point est en cause');
  assert.deepEqual(unknown.context.causes[0].ref, { rule: '1', tableId: 'Projets' });
  const open = lintRules(context({ rules: [], link: true, draft: [] })).find(p => p.code === 'backup-open');
  assert.deepEqual(
    open.context,
    { tableId: 'PermissionsPlus', causes: [], more: 0, hides: [] },
    'une table laissée ouverte : pas de règle, on renvoie à la table',
  );
});

test('le moteur dit quelles règles retirent la lecture', () => {
  const ruler = new Ruler(
    context({
      rules: [
        ['Projets', '*', 'user.Access != EDITOR', '-R'],
        ['Projets', '*', '', '+R'],
      ],
      link: false,
    }).model,
  );
  const user = id => userForPersona({ kind: 'role', value: id, role: id }, null, null);
  assert.deepEqual(
    ruler.readDenials('Projets', { user: user('viewers') }).map(d => d.rule.aclFormula),
    ['user.Access != EDITOR'],
  );
  assert.deepEqual(ruler.readDenials('Projets', { user: user('editors') }), [], 'les éditeurs ne sont pas visés');
  assert.deepEqual(
    ruler.readDenials('Autre', { user: user('viewers') }),
    [],
    'une table sans règle : celles de Grist par défaut ne sont pas écrites dans le document',
  );
});

test('document public : un visiteur lit en entier une table que des règles limitent', () => {
  const rules = [['Projets', 'Nom', 'user.Access == EDITOR', '-R']];
  const open = lintRules(context({ rules, publicAccess: 'viewers', link: false })).filter(p => p.code === 'open-public');
  assert.deepEqual(
    open.map(p => p.tableId),
    ['Projets'],
  );
  assert.ok(!codes(context({ rules, publicAccess: 'none', link: false })).includes('open-public'), 'document privé');
  assert.ok(
    !codes(context({ rules: [...rules, ['Projets', 'Nom', 'not user.IsLoggedIn', '-R']], publicAccess: 'viewers', link: false })).includes(
      'open-public',
    ),
    'une règle vise les visiteurs',
  );
  assert.ok(
    !codes(context({ rules: [['Projets', '*', 'user.Access == EDITOR', '-D']], publicAccess: 'viewers', link: false })).includes(
      'open-public',
    ),
    'une règle qui ne cache rien ne compte pas',
  );
});

test('table des personnes : adresse en double et adresse avec une espace', () => {
  const rows = [
    { id: 1, values: { Email: 'a@x.fr' } },
    { id: 2, values: { Email: 'A@X.fr' } },
    { id: 3, values: { Email: 'b@x.fr ' } },
    { id: 4, values: { Email: 'c@x.fr' } },
    { id: 5, values: { Email: '' } },
    { id: 6, values: { Email: '' } },
  ];
  const points = lintRules(context({ rules: [], rows }));
  const dup = points.find(p => p.code === 'people-duplicates');
  const spaced = points.find(p => p.code === 'people-spaces');
  assert.match(dup.title, /a@x\.fr/, 'la casse ne distingue pas deux adresses');
  assert.ok(!/c@x\.fr/.test(dup.title) && !/ {2}/.test(dup.title), 'deux lignes vides ne comptent pas comme un doublon');
  assert.match(spaced.title, /b@x\.fr/);
  assert.ok(!codes(context({ rules: [] })).some(c => c.startsWith('people-') && c !== 'people-open'), 'des données propres : rien');
});

test('une table fermée aux propriétaires perd son nom : danger', () => {
  const ctx = context({ rules: [], link: false });
  ctx.schema.tables.set('', { tableId: '', columns: [], summary: false });
  const point = lintRules(ctx).find(p => p.code === 'owners-censored');
  assert.equal(point.level, 'danger');
  assert.ok(!codes(context({ rules: [], link: false })).includes('owners-censored'));
});

test('des droits mal écrits ne font pas échouer la relecture', () => {
  const ctx = context({
    rules: [
      ['Projets', '*', 'user.Access == VIEWER', "n'importe quoi"],
      ['Projets', 'Nom', '', '+R-X'],
    ],
    publicAccess: 'viewers',
  });
  assert.doesNotThrow(() => lintRules(ctx));
});

test('les points sont rangés du plus grave au moins grave, chacun avec un titre et un détail', () => {
  const points = lintRules(
    context({
      rules: [
        ['Projets', '*', 'user.Access == VIEWER', '+U'],
        ['Projets', '*', '"RH" in user.Personne.Groupes', '+R'],
      ],
      publicAccess: 'viewers',
    }),
  );
  const order = points.map(p => p.level);
  assert.deepEqual(
    order,
    [...order].sort((a, b) => ['danger', 'warn', 'info'].indexOf(a) - ['danger', 'warn', 'info'].indexOf(b)),
  );
  assert.ok(points.every(p => p.title && p.detail && p.id && p.code));
  assert.equal(new Set(points.map(p => p.id)).size, points.length, 'des identifiants distincts');
});

test("chaque point dit pourquoi, et ce qu'il y a à faire : le détail (info-bulle) les met bout à bout", () => {
  const points = lintRules(
    context({
      rules: [
        ['Projets', '*', 'user.Access == VIEWER', '+U'],
        ['Projets', '*', 'user.Acces == OWNER', '+R'],
        ['Projets', '*', 'user.Email in rec.Emails', '+R'],
        ['Projets', '*', '"RH" in user.Personne.Groupes', '+R'],
        ['Projets', '*', '', '-R'],
      ],
      publicAccess: 'viewers',
    }),
  );
  const found = new Set(points.map(p => p.code));
  for (const code of ['viewer-write', 'unknown-names', 'substring', 'people-open', 'backup-open', 'owners-limited'])
    assert.ok(found.has(code), `le contrôle « ${code} » est essayé ici`);
  for (const p of points) {
    assert.ok(p.why, `« ${p.code} » dit pourquoi`);
    assert.equal(p.detail, [p.why, p.advice].filter(Boolean).join(' '), `« ${p.code} » : le détail = pourquoi + à faire`);
  }
  const substring = points.find(p => p.code === 'substring');
  assert.equal(substring.advice, 'Utilisez une liste ou « == ».', 'le conseil est à part');
  assert.doesNotMatch(substring.why, /Utilisez une liste/);
  assert.equal(points.find(p => p.code === 'viewer-write').advice, '', "un point qui n'a rien à faire n'a pas de conseil");
});

test("relecture et rôle : un éditeur ne lit pas les règles, la relecture n'est pas proposée ; une relecture qui échoue devient un point d'information", async () => {
  const { createLint } = await import('../js/app/state/store-lint.js');
  const ctx = context({ rules: [] });
  const base = role => ({
    state: { role, schema: ctx.schema, publicAccess: 'none', rows: new Map() },
    link: () => null,
    people: () => null,
    effectiveModel: () => ctx.model,
    addChoice: () => {},
  });
  const editor = createLint(base('editor'));
  assert.equal(editor.lintAvailable(), false);
  assert.deepEqual(editor.lint(), [], "rien n'est dit sur des règles qu'on ne lit pas (la table des sauvegardes aurait l'air ouverte)");
  const owner = createLint(base('owner'));
  assert.equal(owner.lintAvailable(), true);
  assert.ok(owner.lint().some(p => p.code === 'backup-open'));
  const broken = createLint({
    ...base('owner'),
    effectiveModel: () => {
      throw new Error('boum');
    },
  });
  assert.deepEqual(
    broken.lint().map(p => [p.code, p.level]),
    [['lint-failed', 'info']],
  );
  const added = [];
  createLint({ ...base('owner'), addChoice: c => added.push(c) }).fixPoint({ fix: { choice: { effect: 'hide' } } });
  assert.deepEqual(added, [{ effect: 'hide' }]);
});

// Une colonne Référence est comparée à un numéro de fiche : la relecture dit la valeur de la fiche, jamais son numéro.
test('propriétaires : une règle sur une colonne Référence est dite avec la valeur de la fiche, pas son numéro', () => {
  const tables = [
    {
      tableId: 'Projets',
      columns: [
        { colId: 'Nom', type: 'Text' },
        { colId: 'Structure', label: 'Structure', type: 'Ref:Structures', visible: 'Nom' },
      ],
    },
    { tableId: 'Structures', columns: [{ colId: 'Nom', type: 'Text' }] },
    { tableId: 'PermissionsPlus', columns: [{ colId: 'Contenu', type: 'Text' }] },
  ];
  const run = structures =>
    lintRules({
      ...context({ rules: [['Projets', '*', 'rec.Structure == 2', '-R']], link: false, tables }),
      rowsOf: t => (t === 'Structures' ? structures : null),
    }).find(p => p.code === 'owners-limited').context;
  const read = run([
    { id: 1, Nom: 'Pôle' },
    { id: 2, Nom: 'Direction' },
  ]);
  assert.equal(read.causes[0].sentence, 'Tout le monde ne voit pas les lignes de « Projets » où Structure est égal à « Direction ».');
  assert.equal(read.hides[0].text, 'celles où Structure est égal à « Direction »');
  assert.equal(read.causes[0].formula, 'rec.Structure == 2', "la formule garde le numéro : c'est ce que Grist lit");
  const notRead = run(null);
  assert.equal(
    notRead.hides[0].text,
    'celles où Structure est égal à la fiche n° 2',
    "la fiche n'est pas lue : on le dit sans inventer de valeur",
  );
});
