// Les colonnes calculées qui lisent ce qui est fermé à une personne : le lecteur de formules (js/acl/formula/column-reads.js), la décision pour une personne (js/acl/review/formula-leaks.js)
// et les points de la relecture (js/acl/review/lint-formulas.js). Chaque cas est un fait mesuré dans Grist 1.7.23 : voir test/reel/formules.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFormula } from '../js/acl/formula/column-reads.js';
import { tokenize } from '../js/acl/formula/python-tokens.js';
import { buildSchema } from '../js/grist/schema.js';
import { leaksOf } from '../js/acl/review/formula-leaks.js';
import { lintRules } from '../js/acl/review/lint.js';
import { Ruler } from '../js/acl/simulate/ruler.js';
import { markFormula } from '../js/acl/review/formula-words.js';
import { familyOf } from '../js/acl/review/lint-context.js';
import { lookAs, subjectsOf, whoBrief } from '../js/acl/simulate/shadow.js';
import { userForPersona } from '../js/app/state/people-view.js';
import { modelOfRules } from './modele-de-regles.mjs';

// Un schéma de document depuis une description courte : { Table: { Colonne: 'Type' | { type, formula?, trigger?, visible?, groupBy? } }, … } ; `summaries` : { Table: 'tableSource' }.
function schemaOf(spec, summaries = {}, styleRules = {}) {
  const ids = Object.fromEntries(Object.keys(spec).map((t, i) => [t, i + 1]));
  const columns = [];
  const colRef = {};
  for (const [tableId, cols] of Object.entries(spec)) {
    Object.entries(cols).forEach(([colId, def], at) => {
      const d = typeof def === 'string' ? { type: def } : def;
      colRef[`${tableId}.${colId}`] = columns.length + 1;
      columns.push({
        id: columns.length + 1,
        parentId: ids[tableId],
        colId,
        type: d.type,
        parentPos: at,
        formula: d.formula || '',
        isFormula: Boolean(d.formula && !d.trigger),
        d,
      });
    });
    (styleRules[tableId] || []).forEach((formula, at) =>
      columns.push({
        id: columns.length + 1,
        parentId: ids[tableId],
        colId: `gristHelper_ConditionalRule${at || ''}`,
        type: 'Any',
        parentPos: 99,
        formula,
        isFormula: true,
        d: {},
      }),
    );
  }
  for (const c of columns) {
    const d = c.d;
    const table = Object.keys(spec).find(t => ids[t] === c.parentId);
    if (d.visible) c.visibleCol = colRef[`${c.type.split(':')[1]}.${d.visible}`];
    if (d.groupBy) c.summarySourceCol = colRef[`${summaries[table]}.${d.groupBy}`];
  }
  const tables = Object.keys(spec).map(tableId => ({
    id: ids[tableId],
    tableId,
    summarySourceTable: summaries[tableId] ? ids[summaries[tableId]] : 0,
  }));
  return buildSchema({ tables, columns, views: [], sections: [], pages: [], fields: [] });
}

const columnsOfSpec = spec => tableId =>
  spec[tableId] ? new Map(Object.entries(spec[tableId]).map(([c, d]) => [c, typeof d === 'string' ? d : d.type])) : null;
const SPEC = {
  Projets: { Nom: 'Text', Budget: 'Numeric', Interne: 'Text', Salaire: 'Ref:Salaires', Equipe: 'RefList:Salaires', Lk: 'Numeric' },
  Salaires: { Nom: 'Text', Montant: 'Numeric', Service: 'Text', Chef: 'Ref:Salaires' },
};
const readsOf = formula =>
  readFormula(formula, { tableId: 'Projets', columnsOf: columnsOfSpec(SPEC) })
    .map(r => `${r.tableId}.${r.colId === null ? '*' : r.colId}${r.own ? ' (la ligne)' : ''}${r.sure ? '' : ' ?'}`)
    .sort();

test('lecteur de formules : ce que les formules de Grist vont chercher, table, colonne, référence', () => {
  assert.deepEqual(readsOf('Salaires.lookupOne(Nom=$Nom).Montant'), [
    'Projets.Nom (la ligne)',
    'Salaires.*',
    'Salaires.Montant',
    'Salaires.Nom',
  ]);
  assert.deepEqual(readsOf('sum(r.Montant for r in Salaires.lookupRecords(Nom=$Nom))'), [
    'Projets.Nom (la ligne)',
    'Salaires.*',
    'Salaires.Montant',
    'Salaires.Nom',
  ]);
  assert.deepEqual(readsOf('len(Salaires.all)'), ['Salaires.*'], 'une table nommée sans colonne : la table seule');
  assert.deepEqual(readsOf('$Interne.upper()'), ['Projets.Interne (la ligne)'], 'la colonne de sa propre ligne');
  assert.deepEqual(readsOf('rec.Interne'), ['Projets.Interne (la ligne)'], '`rec.Colonne` vaut `$Colonne`');
  assert.deepEqual(
    readsOf('sum(Projets.all.Budget)'),
    ['Projets.*', 'Projets.Budget'],
    'sa propre table par son nom : ce ne sont plus la ligne seule',
  );
  assert.deepEqual(readsOf('$Lk + 1'), ['Projets.Lk (la ligne)'], 'une colonne de formule lue par une autre');
  assert.deepEqual(readsOf('1 + 2'), [], 'rien à lire');
});

test('lecteur de formules : les références se suivent de proche en proche', () => {
  assert.deepEqual(readsOf('$Salaire.Montant'), ['Projets.Salaire (la ligne)', 'Salaires.Montant']);
  assert.deepEqual(
    readsOf('$Salaire.Chef.Montant'),
    ['Projets.Salaire (la ligne)', 'Salaires.Chef', 'Salaires.Montant'],
    'la référence de la ligne visée aussi',
  );
  assert.deepEqual(readsOf('max($Equipe.Montant)'), ['Projets.Equipe (la ligne)', 'Salaires.Montant'], 'une liste de références');
  assert.deepEqual(readsOf('Salaires.lookupRecords(Service="RH")[0].Nom'), ['Salaires.*', 'Salaires.Nom', 'Salaires.Service']);
  assert.deepEqual(readsOf('Salaires.lookupRecords().find.le(5).Nom'), ['Salaires.*', 'Salaires.Nom'], '`find.le(…)` rend une ligne');
  assert.deepEqual(
    readsOf('Salaires.lookupRecords(order_by="-Montant")[0].Nom'),
    ['Salaires.*', 'Salaires.Montant', 'Salaires.Nom'],
    '`order_by` nomme une colonne',
  );
  assert.deepEqual(
    readsOf('Salaires.lookupRecords(order_by=("Service", "-Nom"))'),
    ['Salaires.*', 'Salaires.Nom', 'Salaires.Service'],
    'une liste de colonnes pour trier',
  );
});

test('lecteur de formules : variables, textes f"…", commentaires, et ce qu\'on ne sait pas suivre', () => {
  assert.deepEqual(
    readsOf('x = Salaires.lookupOne(Nom=$Nom)\nx.Montant if x else 0'),
    ['Projets.Nom (la ligne)', 'Salaires.*', 'Salaires.Montant', 'Salaires.Nom'],
    'une variable',
  );
  assert.deepEqual(
    readsOf('for r in $Equipe:\n  total = r.Montant'),
    ['Projets.Equipe (la ligne)', 'Salaires.Montant'],
    'une variable de boucle',
  );
  assert.deepEqual(
    readsOf('f"{Salaires.lookupOne(Nom=$Nom).Montant} euros"'),
    ['Projets.Nom (la ligne)', 'Salaires.*', 'Salaires.Montant', 'Salaires.Nom'],
    'dans un texte f"…"',
  );
  assert.deepEqual(readsOf('"Salaires.all"  # Salaires.lookupOne(Nom=1).Montant'), [], 'un texte ou un commentaire ne lit rien');
  assert.deepEqual(
    readsOf('sorted(Salaires.all, key=lambda r: r.Montant)'),
    ['Salaires.*', 'Salaires.Montant ?'],
    'une `lambda` : lecture devinée, dite sans certitude',
  );
  assert.deepEqual(readsOf('RECORD(rec)').filter(r => r.endsWith('?')).length, 6, 'toute la ligne : toutes ses colonnes, sans certitude');
});

test('lecteur de formules : le découpage ne se laisse pas tromper', () => {
  assert.deepEqual(
    tokenize('a = "x\\"y" + \'z\'\nb').map(t => `${t.k}:${t.v}`),
    ['name:a', 'op:=', 'str:x\\"y', 'op:+', 'str:z', 'nl:\n', 'name:b'],
  );
  assert.deepEqual(
    tokenize('f(\n  1,\n  2)').filter(t => t.k === 'nl'),
    [],
    'pas de fin de ligne dans des parenthèses',
  );
  assert.deepEqual(
    tokenize('"""a\nb""" $Nom').map(t => t.k),
    ['str', 'dollar'],
    'un texte sur plusieurs lignes',
  );
  assert.equal(tokenize("'sans fin").length, 1, 'un texte non fermé ne casse rien');
});

test('schéma : le texte des formules, les déclencheurs, les tables de synthèse et les mises en forme sont lus', () => {
  const schema = schemaOf(
    {
      Projets: {
        Nom: 'Text',
        Total: { type: 'Numeric', formula: '$Nom' },
        Trig: { type: 'Numeric', formula: '1', trigger: true },
        Salaire: { type: 'Ref:Salaires', visible: 'Nom' },
      },
      Salaires: { Nom: 'Text' },
      Salaires_summary_Nom: { Nom: { type: 'Text', groupBy: 'Nom' }, count: { type: 'Int', formula: 'len($group)' } },
    },
    { Salaires_summary_Nom: 'Salaires' },
    { Projets: ['$Budget > 3'] },
  );
  const cols = Object.fromEntries(schema.tables.get('Projets').columns.map(c => [c.colId, c]));
  assert.equal(cols.Total.formula, '$Nom');
  assert.equal(cols.Total.trigger, false);
  assert.equal(cols.Trig.trigger, true, 'une colonne de donnée avec une formule se calcule à la création : un déclencheur');
  assert.equal(cols.Nom.formula, '');
  assert.equal(cols.Salaire.visible, 'Nom');
  assert.equal(schema.tables.get('Salaires_summary_Nom').summarySource, 'Salaires');
  assert.equal(schema.tables.get('Salaires_summary_Nom').columns[0].summarySourceCol, 'Nom');
  assert.deepEqual(schema.tables.get('Projets').styleRules, [{ colId: 'gristHelper_ConditionalRule', formula: '$Budget > 3' }]);
  assert.deepEqual(
    schema.tables.get('Projets').columns.map(c => c.colId),
    ['Nom', 'Total', 'Trig', 'Salaire'],
    'les colonnes cachées de Grist ne sont pas des colonnes',
  );
});

// ---- Pour une personne ----
const USERS = {
  owner: { Access: 'owners', IsLoggedIn: true, Email: 'o@x.fr' },
  editor: { Access: 'editors', IsLoggedIn: true, Email: 'e@x.fr' },
  viewer: { Access: 'viewers', IsLoggedIn: true, Email: 'v@x.fr' },
};
const DOC = {
  Projets: {
    Nom: 'Text',
    Budget: 'Numeric',
    Interne: 'Text',
    Salaire: { type: 'Ref:Salaires', visible: 'Nom' },
    Prime: { type: 'Numeric', formula: 'Salaires.lookupOne(Nom=$Nom).Montant / 10' },
    Derive: { type: 'Numeric', formula: '$Prime + 1' },
    Derive2: { type: 'Numeric', formula: '$Derive + 1' },
    Sombre: { type: 'Text', formula: '$Interne.upper()' },
    Double: { type: 'Numeric', formula: '$Budget * 2' },
    Voisin: { type: 'Numeric', formula: 'Projets.lookupOne(Nom=$Nom).Budget' },
    Deviné: { type: 'Numeric', formula: 'sorted(Salaires.all, key=lambda r: r.Montant)[0].Montant' },
  },
  Salaires: { Nom: 'Text', Montant: 'Numeric', Service: 'Text' },
};
const OPEN_OWNER = table => [table, '*', 'user.Access == OWNER', '+R'];
const leaksFor = (rules, who, spec = DOC, schema = schemaOf(spec)) =>
  leaksOf({ schema, ruler: new Ruler(modelOfRules(rules)), user: USERS[who] }).map(
    l => `${l.tableId}.${l.colId} ${l.level} ${[...new Set(l.why.map(w => w.state))].join('+')}`,
  );

test('pour une personne : une table fermée, les colonnes qui la lisent et celles qui lisent celles-là', () => {
  const rules = [OPEN_OWNER('Salaires'), ['Salaires', '*', '', '-R']];
  const found = leaksFor(rules, 'editor');
  assert.ok(found.includes('Projets.Prime danger table'), 'la formule qui cherche dans la table fermée');
  assert.ok(found.includes('Projets.Derive danger via'), 'la colonne qui lit cette formule');
  assert.ok(found.includes('Projets.Derive2 danger via'), 'et celle qui lit celle-là');
  assert.ok(
    found.includes('Projets.Deviné danger table'),
    'la table nommée par la formule est lue pour sûr, même quand la colonne est devinée',
  );
  assert.ok(found.includes('Projets.Salaire warn table'), 'une référence montre un nom de la table fermée : à vérifier');
  for (const quiet of ['Budget', 'Nom', 'Double', 'Voisin', 'Sombre'])
    assert.ok(!found.some(f => f.startsWith(`Projets.${quiet} `)), `${quiet} ne lit rien de fermé`);
  assert.deepEqual(leaksFor(rules, 'owner'), [], 'les propriétaires lisent la table');
  assert.ok(leaksFor(rules, 'viewer').includes('Projets.Prime danger table'), 'les lecteurs comme les éditeurs');
});

test('pour une personne : une colonne cachée, des cases cachées, des lignes cachées', () => {
  const column = leaksFor(
    [
      ['Projets', 'Interne', 'user.Access == OWNER', '+R'],
      ['Projets', 'Interne', '', '-R'],
    ],
    'editor',
  );
  assert.ok(column.includes('Projets.Sombre danger column'), 'la formule qui lit une colonne cachée de sa table');
  assert.ok(!column.some(f => f.startsWith('Projets.Interne ')), 'la colonne cachée elle-même : rien à dire, elle ne se lit pas');
  const rows = leaksFor([OPEN_OWNER('Projets'), ['Projets', '*', 'rec.Nom == "bob"', '-R']], 'editor');
  assert.ok(rows.includes('Projets.Voisin warn rows'), 'chercher dans sa propre table peut tomber sur une ligne cachée');
  assert.ok(
    !rows.some(f => f.startsWith('Projets.Double ') || f.startsWith('Projets.Sombre ')),
    'lire sa propre ligne ne dépend pas des lignes cachées',
  );
  assert.ok(
    rows.every(f => !f.includes('danger')),
    'des lignes cachées : jamais un danger',
  );
  const guessed = leaksFor(
    [
      ['Salaires', 'Montant', 'user.Access == OWNER', '+R'],
      ['Salaires', 'Montant', '', '-R'],
    ],
    'editor',
  );
  assert.ok(
    guessed.includes('Projets.Deviné warn column'),
    'une colonne devinée seulement (dans une `lambda`) : à vérifier, pas un danger',
  );
  assert.ok(guessed.includes('Projets.Prime danger column'), 'la même colonne lue pour sûr : un danger');
  const cells = leaksFor([['Projets', 'Interne', 'rec.Nom == "bob"', '-R']], 'editor');
  assert.ok(cells.includes('Projets.Sombre warn cells'), 'une colonne cachée sur certaines lignes seulement');
});

test("pour une personne : la colonne cachée à celle qui la lit n'est pas une fuite, et un groupe qui lit la source n'est pas concerné", () => {
  const closed = [OPEN_OWNER('Salaires'), ['Salaires', '*', '', '-R']];
  const hidden = [...closed, ['Projets', 'Prime', 'user.Access == OWNER', '+R'], ['Projets', 'Prime', '', '-R']];
  assert.ok(!leaksFor(hidden, 'editor').some(f => f.startsWith('Projets.Prime ')), 'Prime est cachée : elle ne montre plus rien');
  assert.ok(leaksFor(hidden, 'editor').includes('Projets.Derive danger column'), 'mais celle qui la lit la montre encore');
  const members = [OPEN_OWNER('Salaires'), ['Salaires', '*', 'user.Email == "e@x.fr"', '+R'], ['Salaires', '*', '', '-R']];
  assert.deepEqual(leaksFor(members, 'editor'), [], 'une personne qui lit la source ne voit rien de fermé');
  assert.ok(leaksFor(members, 'viewer').length > 0);
});

test('pour une personne : des colonnes qui se lisent en rond ne bouclent pas, et la table de la relecture est laissée', () => {
  const ring = {
    T: { A: { type: 'Numeric', formula: '$B + 1' }, B: { type: 'Numeric', formula: '$A + Cachee.lookupOne(X=1).X' } },
    Cachee: { X: 'Numeric' },
  };
  const found = leaksFor([OPEN_OWNER('Cachee'), ['Cachee', '*', '', '-R']], 'editor', ring);
  assert.ok(
    found.includes('T.B danger table') && found.some(f => f.startsWith('T.A ')),
    'le rond ne bloque pas, et la lecture fermée est dite',
  );
  const skipped = leaksOf({
    schema: schemaOf(ring),
    ruler: new Ruler(modelOfRules([OPEN_OWNER('Cachee'), ['Cachee', '*', '', '-R']])),
    user: USERS.editor,
    skipTables: ['T'],
  });
  assert.deepEqual(skipped, [], 'une table à laisser : rien');
});

test('tables de synthèse, mises en forme conditionnelle : la source fermée se lit quand même', () => {
  const spec = {
    Salaires: { Nom: 'Text', Montant: 'Numeric', Service: 'Text' },
    Salaires_summary_Service: {
      Service: { type: 'Text', groupBy: 'Service' },
      group: { type: 'RefList:Salaires', formula: 'table.getSummarySourceGroup(rec)' },
      count: { type: 'Int', formula: 'len($group)' },
      Montant: { type: 'Numeric', formula: 'SUM($group.Montant)' },
    },
    Projets: { Nom: 'Text', Budget: 'Numeric' },
  };
  const schema = schemaOf(spec, { Salaires_summary_Service: 'Salaires' }, { Projets: ['Salaires.lookupOne(Nom=$Nom).Montant > 1500'] });
  const found = leaksFor([OPEN_OWNER('Salaires'), ['Salaires', '*', '', '-R']], 'editor', spec, schema);
  for (const col of ['Service', 'group', 'count', 'Montant'])
    assert.ok(
      found.some(f => f.startsWith(`Salaires_summary_Service.${col} danger`)),
      `la synthèse montre « ${col} »`,
    );
  assert.ok(found.includes('Projets.null danger table'), 'la mise en forme conditionnelle lit la table fermée');
  const own = schemaOf(spec, {}, { Projets: ['$Budget > 3'] });
  assert.ok(
    leaksFor(
      [
        ['Projets', 'Budget', 'user.Access == OWNER', '+R'],
        ['Projets', 'Budget', '', '-R'],
      ],
      'editor',
      spec,
      own,
    ).includes('Projets.null danger column'),
    'la mise en forme qui lit une colonne cachée de sa table montre ce que la colonne cache',
  );
  assert.deepEqual(
    leaksFor(
      [OPEN_OWNER('Salaires'), ['Salaires', '*', '', '-R'], ['Salaires_summary_Service', '*', '', '-R']],
      'editor',
      spec,
      schema,
    ).filter(f => f.startsWith('Salaires_summary')),
    [],
    'la synthèse cachée : plus rien',
  );
});

// ---- Les points de la relecture ----
const LINK = { attrName: 'Personne', tableId: 'Personnes', lookupColId: 'Email', charId: 'Email' };
const PEOPLE = {
  attrName: 'Personne',
  tableId: 'Personnes',
  lookupColId: 'Email',
  groupsColId: 'Groupes',
  groupsType: 'ChoiceList',
  groups: [{ value: 'RH', label: 'RH' }],
  column: { colId: 'Groupes', type: 'ChoiceList', choices: ['RH'] },
  rows: [{ id: 1, values: { Email: 'e@x.fr', Groupes: ['RH'] } }],
};
function lintOf(rules, { spec = DOC, schema = schemaOf(spec), people = null, publicAccess = 'none' } = {}) {
  return lintRules({
    model: modelOfRules(rules, people ? LINK : null),
    schema,
    people,
    publicAccess,
    storageTable: 'PermissionsPlus',
    userOf: persona => userForPersona(persona, people ? LINK : null, people),
  }).filter(p => p.code === 'formula-leak' || p.code === 'ref-display');
}

test('la relecture : un point par table et par groupe de personnes, qui nomme les colonnes, la source et la règle', () => {
  const points = lintOf([OPEN_OWNER('Salaires'), ['Salaires', '*', '', '-R']]);
  const formulas = points.find(p => p.code === 'formula-leak');
  assert.equal(formulas.level, 'danger');
  assert.equal(
    formulas.head,
    'Les éditeurs et les lecteurs lisent, dans « Projets », des données qui leur sont fermées',
    'qui lit quoi, où : une phrase',
  );
  assert.equal(formulas.title, formulas.head, 'le titre complet est la même phrase');
  assert.equal(formulas.short, '« Projets » recopie des données fermées', 'le titre de la liste');
  assert.match(
    formulas.lead,
    /^Ces données viennent de « Salaires » : \d+ colonnes de « Projets » les recopient avec une formule\.$/,
    "d'où ça vient",
  );
  assert.match(formulas.meta, /^\d+ colonnes · éditeurs, lecteurs$/, 'sa deuxième ligne dans la liste');
  assert.deepEqual(
    formulas.look,
    { persona: { kind: 'role', value: 'editors', role: 'editors' }, label: 'un éditeur' },
    'de quoi le voir comme un éditeur',
  );
  assert.deepEqual(formulas.who, ['les éditeurs', 'les lecteurs'], 'les personnes touchées, en morceaux');
  assert.match(formulas.why, /^Grist calcule les formules avec tous les droits/);
  assert.match(formulas.advice, /^Cachez-les à ces personnes/);
  assert.equal(
    formulas.detail.endsWith(`${formulas.why} ${formulas.advice}`),
    true,
    "le détail (info-bulle) garde l'explication et le conseil",
  );
  assert.equal(formulas.context.hides.length, 1, "une seule ligne : les colonnes, groupées par ce qu'elles lisent");
  assert.match(formulas.context.hides[0].text, /« Prime »/);
  const [reads] = formulas.context.hides[0].groups.filter(g => g.source === '« Salaires »');
  assert.deepEqual(
    { kind: reads.kind, note: reads.note, hasPrime: reads.names.includes('Prime') },
    { kind: 'table', note: 'table fermée', hasPrime: true },
  );
  assert.equal(formulas.context.tableId, 'Salaires', '« Voir les règles » mène à la source');
  assert.equal(formulas.context.causes.length, 1, 'la règle qui ferme la source');
  assert.match(formulas.detail, /Grist calcule les formules avec tous les droits/);
  const refs = points.find(p => p.code === 'ref-display');
  assert.equal(refs.level, 'warn');
  assert.match(refs.head, /^Les éditeurs et les lecteurs peuvent lire, dans « Projets », des noms tirés d'une table qui leur est fermée$/);
  assert.equal(refs.short, '« Salaire » de « Projets » montre peut-être des noms de lignes cachées');
});

test('la relecture : le correctif cache les colonnes aux rôles entiers, la table entière quand toutes ses colonnes le sont', () => {
  const points = lintOf([OPEN_OWNER('Salaires'), ['Salaires', '*', '', '-R']]);
  const fix = points.find(p => p.code === 'formula-leak').fix;
  assert.match(fix.label, /^Cacher ces colonnes pour les éditeurs et les lecteurs$/);
  const audiences = new Set(fix.choices.map(c => `${c.audience.value}`));
  assert.deepEqual([...audiences].sort(), ['editors', 'viewers']);
  assert.ok(fix.choices.every(c => c.effect === 'hide' && c.scope === 'column' && c.tableId === 'Projets'));
  assert.deepEqual([...new Set(fix.choices.map(c => c.colId))].sort(), ['Derive', 'Derive2', 'Deviné', 'Prime']);

  const spec = {
    Salaires: { Nom: 'Text', Service: 'Text' },
    Salaires_summary_Service: {
      Service: { type: 'Text', groupBy: 'Service' },
      group: { type: 'RefList:Salaires', formula: 'table.getSummarySourceGroup(rec)' },
    },
  };
  const schema = schemaOf(spec, { Salaires_summary_Service: 'Salaires' });
  const summary = lintOf([OPEN_OWNER('Salaires'), ['Salaires', '*', '', '-R']], { spec, schema }).find(
    p => p.tableId === 'Salaires_summary_Service',
  );
  assert.match(summary.fix.label, /^Cacher cette table pour les éditeurs et les lecteurs$/);
  assert.deepEqual(
    summary.fix.choices.map(c => [c.scope, c.audience.value]),
    [
      ['table', 'editors'],
      ['table', 'viewers'],
    ],
  );
});

test("la relecture : pas de correctif pour un groupe seul, ni pour les propriétaires ; rien quand la source s'ouvre à tous", () => {
  const rules = [OPEN_OWNER('Salaires'), ['Salaires', '*', '"RH" in user.Personne.Groupes', '+R'], ['Salaires', '*', '', '-R']];
  const points = lintOf(rules, { people: PEOPLE });
  const formulas = points.filter(p => p.code === 'formula-leak' && p.tableId === 'Projets');
  assert.ok(formulas.length > 0 && formulas.every(p => !/RH/.test(p.title)), 'le groupe « RH » lit la table : il n’est pas nommé');
  const closedToOwners = lintOf([['Salaires', '*', '', '-R']]);
  assert.ok(
    closedToOwners.some(p => /propriétaires/.test(p.title) && !p.fix),
    'une table fermée aux propriétaires aussi : pas de correctif, ils ne se visent pas',
  );
  assert.deepEqual(lintOf([]), [], 'aucune règle : rien à signaler');
  assert.deepEqual(
    lintOf([
      OPEN_OWNER('Salaires'),
      ['Salaires', '*', '', '-R'],
      ['Projets', 'Prime', '', '-R'],
      ['Projets', 'Derive', '', '-R'],
      ['Projets', 'Derive2', '', '-R'],
      ['Projets', 'Deviné', '', '-R'],
      ['Projets', 'Salaire', '', '-R'],
    ]).filter(p => p.level === 'danger'),
    [],
  );
});

test('la relecture : un document public ajoute les visiteurs, la table des sauvegardes est laissée', () => {
  const rules = [OPEN_OWNER('Salaires'), ['Salaires', '*', '', '-R']];
  const points = lintOf(rules, { publicAccess: 'viewers' });
  assert.match(points.find(p => p.code === 'formula-leak').title, /les visiteurs sans compte/);
  assert.ok(
    points.find(p => p.code === 'formula-leak').fix.choices.some(c => c.audience.kind === 'anon'),
    'les visiteurs se visent par « non connectés »',
  );
  const spec = { PermissionsPlus: { Contenu: { type: 'Text', formula: 'Salaires.lookupOne(Nom=1).Nom' } }, Salaires: { Nom: 'Text' } };
  assert.deepEqual(lintOf(rules, { spec }), [], 'la table des sauvegardes du widget : jamais signalée');
});

// ---- Le chemin de la donnée : la formule en face de sa source ----

test("markFormula : les noms fermés sont marqués en entier, jamais au milieu d'un autre nom", () => {
  const text = parts => parts.map(p => (p.mark ? `[${p.text}]` : p.text)).join('');
  assert.equal(text(markFormula('Salaires.lookupOne(Nom=$Nom).Montant / 10', ['Salaires'])), '[Salaires].lookupOne(Nom=$Nom).Montant / 10');
  assert.equal(text(markFormula('$Corps2 + Corps', ['Corps'])), '$Corps2 + [Corps]', "« Corps » n'est pas dans « Corps2 »");
  assert.equal(text(markFormula('$Téléphone.upper()', ['Téléphone'])), '$[Téléphone].upper()', 'les lettres accentuées font partie du nom');
  assert.equal(text(markFormula('a.b + (x)', ['a.b', '(x)'])), '[a.b] + [(x)]', 'les signes du nom sont pris tels quels');
  assert.deepEqual(markFormula('$Nom', []), [{ text: '$Nom', mark: false }], 'rien à marquer');
  assert.deepEqual(markFormula('', ['A']), [{ text: '', mark: false }], 'pas de formule');
});

test('le point dit la formule de chaque colonne, rangée sous sa source, avec ce qui est fermé marqué', () => {
  const points = lintOf([OPEN_OWNER('Salaires'), ['Salaires', '*', '', '-R']]);
  const formulas = points.find(p => p.code === 'formula-leak');
  const [source] = formulas.context.hides[0].groups.filter(g => g.kind === 'table');
  assert.equal(source.name, 'Salaires', 'le nom, sans guillemets');
  assert.equal(source.tableId, 'Salaires');
  const prime = source.rows.find(r => r.label === 'Prime');
  assert.equal(prime.formula, 'Salaires.lookupOne(Nom=$Nom).Montant / 10', 'le texte de la formule');
  assert.ok(prime.marks.includes('Salaires'), 'la table fermée est marquée');
  const via = formulas.context.hides[0].groups.find(g => g.kind === 'via');
  assert.ok(
    via.rows.some(r => r.label === 'Derive' && r.formula === '$Prime + 1'),
    'une colonne qui reprend une autre : sa formule aussi',
  );
  const refs = points.find(p => p.code === 'ref-display');
  const shown = refs.context.hides[0].groups[0].rows[0];
  assert.equal(shown.formula, '', "une référence n'a pas de formule");
  assert.equal(shown.says, 'Référence vers « Salaires » : affiche sa colonne « Nom »', "elle dit ce qu'elle fait");
});

test('les sources fermées sont toutes expliquées : une règle par table fermée, sans doublon', () => {
  const spec = {
    Projets: {
      Nom: 'Text',
      A: { type: 'Text', formula: 'Salaires.lookupOne(Nom=$Nom).Service' },
      B: { type: 'Text', formula: 'Primes.lookupOne(Nom=$Nom).Montant' },
    },
    Salaires: { Nom: 'Text', Service: 'Text' },
    Primes: { Nom: 'Text', Montant: 'Numeric' },
  };
  const rules = [OPEN_OWNER('Salaires'), ['Salaires', '*', '', '-R'], OPEN_OWNER('Primes'), ['Primes', '*', '', '-R']];
  const [formulas] = lintOf(rules, { spec });
  assert.equal(
    formulas.lead,
    'Ces données viennent de « Salaires » et « Primes » : 2 colonnes de « Projets » les recopient avec une formule.',
  );
  assert.equal(formulas.context.causes.length, 2, 'la règle de chaque table fermée');
  assert.deepEqual(
    formulas.context.causes.map(c => c.sentence.includes('Salaires') || c.sentence.includes('Primes')),
    [true, true],
  );
});

test('whoBrief : le rôle entier, « certains » quand une partie seulement, les visiteurs ; lookAs : le premier type, au singulier', () => {
  const all = subjectsOf({ people: PEOPLE, publicAccess: 'viewers' });
  const pick = ids => all.filter(s => ids.includes(s.id));
  assert.deepEqual(
    whoBrief(pick(['editors', 'viewers']), all),
    ['certains éditeurs', 'certains lecteurs'],
    'le type sans groupe seulement : certains',
  );
  const editors = all.filter(s => s.role === 'editors' && s.kind !== 'anon');
  assert.deepEqual(whoBrief(editors, all), ['les éditeurs'], 'tous les sujets du rôle : le rôle entier');
  assert.deepEqual(whoBrief(pick(['editors:group:RH']), all), ['certains éditeurs'], 'un seul groupe : certains');
  assert.deepEqual(whoBrief(pick(['anon']), all), ['les visiteurs sans compte']);
  assert.deepEqual(lookAs(all.find(s => s.id === 'editors')), {
    persona: { kind: 'role', value: 'editors', role: 'editors' },
    label: 'un éditeur',
  });
  assert.equal(lookAs(all.find(s => s.id === 'viewers:group:RH')).label, 'un lecteur du groupe « RH »');
  assert.equal(lookAs(all.find(s => s.id === 'anon')).label, 'un visiteur sans compte');
  assert.equal(lookAs(all.find(s => s.kind === 'person')), null, 'une personne seule ne se regarde pas par un type');
});

test('chaque contrôle de la relecture a sa famille', () => {
  assert.equal(familyOf('formula-leak'), 'Colonnes calculées');
  assert.equal(familyOf('owners-limited'), 'Droits des propriétaires');
  assert.equal(familyOf('people-open'), 'Groupes et personnes');
  assert.equal(familyOf('shadowed-rule'), 'Règles');
  assert.equal(familyOf('inconnu'), '');
});
