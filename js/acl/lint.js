// La relecture de sécurité : parcourt les règles (celles du document avec le brouillon) et dit, une ligne chacune, ce qui est dangereux ou cassé.
// Tout est lu sans rien changer : des arbres de formules (analyse) et la simulation (ce que voit chaque type d'utilisateur). Un point : { id, code, level, title, detail, fix? }.
// `level` : 'danger' (des données exposées ou une protection absente), 'warn' (à vérifier), 'info' (un conseil). `fix` : { label, choice } : un choix du brouillon qui règle le point.
// Chaque contrôle s'appuie sur un fait mesuré dans un vrai Grist 1.7.22 (test/reel/relecture.test.mjs).
import { causeOf, ownersContext, ruleContext, tableContext } from './lint-context.js';
import { createWords } from './ref-labels.js';
import { Ruler } from './ruler.js';
import { emptySet, parsePermissions } from './permissions.js';
import { shadowFindings, subjectsOf, whoText } from './shadow.js';

export const USER_FIELDS = [
  'Access',
  'Email',
  'Name',
  'UserID',
  'UserRef',
  'IsLoggedIn',
  'SessionID',
  'ShareRef',
  'LinkKey',
  'Origin',
  'Type',
];
const LEVELS = { danger: 0, warn: 1, info: 2 };
const NON_OWNERS = { kind: 'all' };

const point = (code, level, target, title, detail, extra = {}) => ({ id: `${code}:${target}`, code, level, title, detail, ...extra });
const hideTable = tableId => ({
  label: 'Réserver aux propriétaires',
  choice: { effect: 'hide', scope: 'table', tableId, audience: NON_OWNERS },
});
// Des droits mal écrits (Grist les refuse, mais un document ancien peut les garder) valent « rien dit » : la relecture ne s'arrête pas pour eux.
const permsOf = text => {
  try {
    return parsePermissions(text);
  } catch (e) {
    return emptySet();
  }
};
const nodes = tree => (Array.isArray(tree) ? tree.slice(1).filter(Array.isArray) : []);

// ---- Lecture d'un arbre de formule ----
const isName = (n, ...names) => Array.isArray(n) && n[0] === 'Name' && names.includes(n[1]);
const isRec = n => Array.isArray(n) && n[0] === 'Attr' && isName(n[1], 'rec', 'newRec');
const isUserField = (n, ...fields) =>
  Array.isArray(n) && n[0] === 'Attr' && isName(n[1], 'user') && (!fields.length || fields.includes(n[2]));
const isConst = (n, value) => Array.isArray(n) && n[0] === 'Const' && (value === undefined || n[1] === value);
const isViewer = n => isConst(n, 'viewers') || isName(n, 'VIEWER');
// `x.lower()` et `x.upper()` valent x pour savoir si une valeur peut être vide.
const unwrap = n =>
  Array.isArray(n) && n[0] === 'Call' && Array.isArray(n[1]) && n[1][0] === 'Attr' && ['lower', 'upper'].includes(n[1][2]) ? n[1][1] : n;
const keyOf = n => JSON.stringify(unwrap(n));
const dotted = n => (n[0] === 'Attr' ? `${dotted(n[1])}.${n[2]}` : n[1]);
// « La personne » : un champ de sa fiche dans la table des personnes (`user.Personne.Service`), pas un champ de `user` lui-même.
const attrCall = (n, attrs) => {
  const u = unwrap(n);
  return Array.isArray(u) && u[0] === 'Attr' && Array.isArray(u[1]) && u[1][0] === 'Attr' && isName(u[1][1], 'user') && attrs.has(u[1][2]);
};

// La valeur testée par un terme d'un « et » qui l'écarte quand elle est vide : `x`, `x is not None`, `x != ""`.
function guardedBy(term) {
  if (!Array.isArray(term)) return null;
  if (term[0] === 'Attr' || term[0] === 'Call') return keyOf(term);
  if (term[0] === 'IsNot' && isConst(term[2], null)) return keyOf(term[1]);
  if (term[0] === 'NotEq' && [null, '', 0].some(v => isConst(term[2], v))) return keyOf(term[1]);
  return null;
}

// Les comparaisons `ligne == personne` qu'aucun terme voisin n'écarte quand l'une des deux valeurs est vide.
export function emptyComparisons(tree, attrs) {
  const found = [];
  const visit = (node, guards) => {
    if (!Array.isArray(node)) return;
    if (node[0] === 'And') {
      const own = new Set(guards);
      for (const term of nodes(node)) {
        const g = guardedBy(term);
        if (g) own.add(g);
      }
      nodes(node).forEach(term => visit(term, own));
      return;
    }
    if (node[0] === 'Eq') {
      const [, a, b] = node;
      const mixed = (isRec(unwrap(a)) && attrCall(b, attrs)) || (isRec(unwrap(b)) && attrCall(a, attrs));
      if (mixed && !guards.has(keyOf(a)) && !guards.has(keyOf(b)))
        found.push({ rec: isRec(unwrap(a)) ? unwrap(a)[2] : unwrap(b)[2], person: isRec(unwrap(a)) ? unwrap(b) : unwrap(a) });
    }
    nodes(node).forEach(child => visit(child, guards));
  };
  visit(tree, new Set());
  return found;
}

// Les attributs de `user` qui n'existent pas (`user.Acces`) ou la colonne d'une fiche de personne qui n'existe pas : Grist les lit « vide », la condition est alors fausse sans bruit.
export function unknownNames(tree, attrs, columnsOf) {
  const found = [];
  const visit = node => {
    if (!Array.isArray(node)) return;
    if (node[0] === 'Attr' && isName(node[1], 'user') && !USER_FIELDS.includes(node[2]) && !attrs.has(node[2]))
      found.push(`user.${node[2]}`);
    if (node[0] === 'Attr' && isUserField(node[1]) && attrs.has(node[1][2])) {
      const columns = columnsOf(node[1][2]);
      if (columns && !columns.includes(node[2]) && !['id', 'get'].includes(node[2])) found.push(`user.${node[1][2]}.${node[2]}`);
    }
    nodes(node).forEach(visit);
  };
  visit(tree);
  return [...new Set(found)];
}

// `x in "texte"` teste une partie du texte, pas l'égalité : `"a@x.fr" in "ba@x.fr"` est vrai.
export function substringTests(tree, typeOf) {
  const found = [];
  const visit = node => {
    if (!Array.isArray(node)) return;
    if (node[0] === 'In' || node[0] === 'NotIn') {
      const right = node[2];
      if (isConst(right) && typeof right[1] === 'string') found.push(JSON.stringify(right[1]));
      else if (isRec(right) && typeOf(right[2]) === 'Text') found.push(`rec.${right[2]}`);
    }
    nodes(node).forEach(visit);
  };
  visit(tree);
  return found;
}

// La règle ne vise que les lecteurs : `user.Access == VIEWER` ou `user.Access in [VIEWER]`.
export function targetsViewers(tree) {
  if (!Array.isArray(tree)) return false;
  if (tree[0] === 'Eq') return isUserField(tree[1], 'Access') && isViewer(tree[2]);
  if (tree[0] === 'In')
    return isUserField(tree[1], 'Access') && Array.isArray(tree[2]) && tree[2][0] === 'List' && nodes(tree[2]).every(isViewer);
  return false;
}

// ---- Les contrôles ----
const rulesOf = model => model.resources.flatMap(res => res.rules.filter(r => !r.disabled).map(rule => ({ res, rule })));
const where = res => (res.tableId === '*' ? 'le document' : `« ${res.tableId} »`);
const short = text => (text.length > 60 ? `${text.slice(0, 57)}…` : text);

// Les contrôles qui lisent la formule d'une règle.
function checkRule({ res, rule }, { attrs, columnsOf, schema, people, words }) {
  const formula = short(rule.aclFormula);
  const target = `${res.tableId}:${rule.id || rule.aclFormula}`;
  const base = { tableId: res.tableId, context: ruleContext({ res, rule }, { people, words }) };
  const typeOf = colId => {
    const table = schema.tables.get(res.tableId);
    const column = table && table.columns.find(col => col.colId === colId);
    return column ? column.type : '';
  };
  const out = emptyComparisons(rule.tree, attrs).map(hit =>
    point(
      'empty-equal',
      'warn',
      `${target}:${hit.rec}`,
      `Une ligne vide s'ouvre à une personne vide (${hit.rec})`,
      `« ${formula} » compare « ${hit.rec} » à une valeur de la personne : une personne sans valeur voit les lignes sans valeur (mesuré dans Grist). Forme sûre : rec.${hit.rec} and ${dotted(hit.person)} and (la comparaison).`,
      base,
    ),
  );
  const unknown = unknownNames(rule.tree, attrs, columnsOf);
  if (unknown.length)
    out.push(
      point(
        'unknown-names',
        'warn',
        target,
        `« ${unknown[0]} » n'existe pas : la condition est toujours fausse`,
        `La règle « ${formula} » (${where(res)}) lit ${unknown.join(', ')}, que Grist lit « vide » sans rien dire : faute de frappe ?`,
        base,
      ),
    );
  const substr = substringTests(rule.tree, typeOf);
  if (substr.length)
    out.push(
      point(
        'substring',
        'warn',
        target,
        `« in » sur du texte teste une partie du texte (${where(res)})`,
        `« ${formula} » : ${substr[0]} est un texte, « in » cherche donc dedans au lieu de comparer : « a@x.fr » est trouvé dans « ba@x.fr ». Utilisez une liste ou « == ».`,
        base,
      ),
    );
  const grants = ['create', 'update', 'delete', 'schemaEdit'].some(p => permsOf(rule.permissionsText)[p] === 'allow');
  if (grants && targetsViewers(rule.tree))
    out.push(
      point(
        'viewer-write',
        'info',
        target,
        `Un lecteur n'écrit jamais (${where(res)})`,
        `La règle « ${formula} » donne à des lecteurs un droit d'écriture : Grist le refuse quand même (mesuré), elle ne sert à rien.`,
        base,
      ),
    );
  return out;
}

function ruleChecks(model, schema, people, words) {
  const attrs = new Set(model.userAttributes.filter(u => !u.broken).map(u => u.name));
  const columnsOf = name => {
    const attr = model.userAttributes.find(u => u.name === name);
    const t = attr && schema.tables.get(attr.tableId);
    return t ? t.columns.map(c => c.colId) : null;
  };
  return rulesOf(model).flatMap(entry => checkRule(entry, { attrs, columnsOf, schema, people, words }));
}

function ownersCheck(ruler, schema, userOf, { people, words, rowsOf, rowsComplete }) {
  const owner = userOf({ kind: 'owner' });
  const out = [];
  for (const table of schema.tables.values()) {
    if (table.summary) continue;
    const read = ruler.tableAccess(table.tableId, { user: owner }).read;
    if (read === 'allow') continue;
    const context = ownersContext({
      ruler,
      table,
      user: owner,
      words,
      people,
      rows: rowsOf(table.tableId),
      complete: rowsComplete(table.tableId),
    });
    // Seules des cases sont vides (une règle de colonne qui lit la ligne) : aucune ligne n'est retirée.
    const cellsOnly = read === 'mixed' && context.hides.length > 0 && context.hides.every(h => h.kind === 'cells');
    const what =
      read === 'deny'
        ? 'ne lisent pas la table'
        : read === 'mixedColumns'
          ? 'ne voient pas toutes les colonnes de'
          : cellsOnly
            ? 'ne voient pas toutes les cases de'
            : 'ne voient pas toutes les lignes de';
    out.push(
      point(
        'owners-limited',
        read === 'deny' ? 'danger' : 'warn',
        table.tableId,
        `Les propriétaires ${what} « ${table.tableId} »`,
        "Grist ne met pas les propriétaires à part : une règle de lecture sans « user.Access != OWNER » les cache aussi. Ajoutez cette condition si ce n'est pas voulu.",
        { tableId: table.tableId, context },
      ),
    );
  }
  return out;
}

// Une table fermée aux propriétaires perd même son nom dans les tables de Grist (mesuré : `tableId` vide) : le widget ne peut plus la relire.
function censoredCheck(schema) {
  return schema.tables.has('')
    ? [
        point(
          'owners-censored',
          'danger',
          'nom',
          "Une table est fermée aux propriétaires : son nom n'est même plus lisible",
          "Une règle de lecture sans « user.Access == OWNER » en tête ferme la table aux propriétaires aussi : Grist en cache jusqu'au nom. Retirez cette règle dans la page « Règles d'accès » de Grist.",
        ),
      ]
    : [];
}

const writable = access => [access.create, access.update, access.delete].some(v => v !== 'deny');

function usesAttribute(model, name) {
  const visit = n => Array.isArray(n) && ((n[0] === 'Attr' && isUserField(n[1]) && n[1][2] === name) || nodes(n).some(visit));
  return rulesOf(model).some(({ rule }) => visit(rule.tree));
}

// La table des personnes décide des groupes : qui peut la modifier peut s'ajouter à un groupe (mesuré : un éditeur s'est ajouté à « RH » et a lu ce qui lui était fermé).
function peopleCheck(ruler, model, people, userOf) {
  if (!people || !usesAttribute(model, people.attrName)) return [];
  const editor = userOf({ kind: 'role', value: 'editors', role: 'editors' });
  const table = ruler.tableAccess(people.tableId, { user: editor });
  const cols = [people.groupsColId, people.lookupColId]
    .filter(Boolean)
    .map(c => ruler.columnAccess(people.tableId, c, { user: editor }).update);
  if (!writable(table) && cols.every(v => v === 'deny')) return [];
  return [
    point(
      'people-open',
      'danger',
      people.tableId,
      `Les éditeurs peuvent s'ajouter à un groupe (« ${people.tableId} »)`,
      `Les groupes viennent de la table « ${people.tableId} » : un éditeur qui peut la modifier choisit ses propres droits. Réservez-la aux propriétaires (les règles par groupe continuent de marcher : mesuré).`,
      { tableId: people.tableId, fix: hideTable(people.tableId), context: tableContext(people.tableId) },
    ),
  ];
}

function storageCheck(ruler, schema, userOf, storage) {
  if (!storage || !schema.tables.has(storage)) return [];
  const open = ['editors', 'viewers'].some(role => {
    const access = ruler.tableAccess(storage, { user: userOf({ kind: 'role', value: role, role }) });
    return access.read !== 'deny' || writable(access);
  });
  return open
    ? [
        point(
          'backup-open',
          'danger',
          storage,
          `Les sauvegardes de règles sont ouvertes (« ${storage} »)`,
          'Cette table garde les règles, les modèles et les sauvegardes : elle ne doit être lisible et modifiable que par les propriétaires.',
          { tableId: storage, fix: hideTable(storage), context: tableContext(storage) },
        ),
      ]
    : [];
}

// Un document public : un visiteur lit en entier une table que des règles limitent pour d'autres.
function publicCheck(ruler, model, schema, userOf, { publicAccess, storage }) {
  if (!publicAccess || publicAccess === 'none') return [];
  const visitor = userOf({ kind: 'anon', role: publicAccess });
  const hides = r => r.rules.some(rule => !rule.disabled && permsOf(rule.permissionsText).read === 'deny');
  const limited = new Set(model.resources.filter(r => r.tableId !== '*' && r.tableId !== '*SPECIAL' && hides(r)).map(r => r.tableId));
  return [...limited]
    .filter(t => schema.tables.has(t) && t !== storage && ruler.tableAccess(t, { user: visitor }).read === 'allow')
    .map(t =>
      point(
        'open-public',
        'warn',
        t,
        `Le document est public : les visiteurs lisent « ${t} » en entier`,
        `Des règles limitent « ${t} » pour d'autres personnes, mais aucune ne vise les visiteurs sans compte : ils la lisent entièrement. Cachez-la ou limitez-la pour « une personne non connectée ».`,
        { tableId: t, context: tableContext(t) },
      ),
    );
}

// L'ordre des règles : Grist lit une liste de haut en bas et, pour chaque droit, la première règle qui vise la personne décide (mesuré dans Grist 1.7.22, test/reel/ordre.test.mjs). Deux cas
// se disent : une règle qui accorde un droit que celle du dessus retire d'abord à une partie de ceux qu'elle vise (« groupe RH : lecture » sous « éditeurs : pas de lecture » : l'éditeur du groupe RH
// ne lit pas), et un refus qu'une règle du dessus accorde déjà à tous ceux qu'il vise (il ne retire rien). Une exception placée au-dessus d'un refus, elle, est voulue : on n'en dit rien.
const BIT_WORD = { read: 'lire', create: 'ajouter', update: 'modifier', delete: 'supprimer', schemaEdit: 'changer la structure' };
const place = res =>
  res.tableId === '*' ? 'le document' : res.colIds === '*' ? `« ${res.tableId} »` : `« ${res.tableId} » · ${res.colIds.join(', ')}`;
const formulaOf = rule => (rule.aclFormula ? `« ${short(rule.aclFormula)} »` : 'la règle « Tous les autres »');
const listed = items => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} et ${items[items.length - 1]}`);

function shadowChecks(model, { userOf, people, publicAccess, storageTable, words }) {
  const subjects = subjectsOf({ people, publicAccess }).map(s => ({ ...s, user: userOf(s.persona) }));
  const out = [];
  for (const found of shadowFindings(model, subjects, { skipTables: [storageTable] })) {
    const grants = found.lost.filter(l => found.perms[l.bit] === 'allow' && l.by.perms[l.bit] === 'deny');
    const refusals = found.never ? found.lost.filter(l => found.perms[l.bit] === 'deny' && l.by.perms[l.bit] === 'allow') : [];
    const hits = grants.length ? grants : refusals;
    if (!hits.length) continue;
    const { res, rule } = found;
    const above = [...new Map(hits.map(l => [l.by.rule, l.by.rule])).values()];
    const who = whoText([...new Map(hits.map(l => [l.subject.id, l.subject])).values()], subjects, people);
    const what = listed([...new Set(hits.map(l => BIT_WORD[l.bit]))]);
    const top = above.slice(0, 2).map(formulaOf).join(' et ');
    const order = 'Grist lit les règles de haut en bas : la première qui vise la personne décide, droit par droit.';
    const target = `${res.tableId}:${res.colIds === '*' ? '*' : res.colIds.join(',')}:${rule.id || rule.choiceId || rule.aclFormula}`;
    const where = place(res);
    const context = {
      tableId: res.tableId,
      more: 0,
      hides: [],
      causes: [
        causeOf({ rule, tableId: res.tableId, colIds: res.colIds, label: 'Règle masquée' }, { people, words }),
        ...above
          .slice(0, 2)
          .map(r => causeOf({ rule: r, tableId: res.tableId, colIds: res.colIds, label: 'Règle au-dessus' }, { people, words })),
      ],
    };
    out.push(
      grants.length
        ? point(
            'shadowed-rule',
            'warn',
            target,
            `Règle masquée pour ${who} (${where})`,
            `${formulaOf(rule)} donne le droit de ${what} à ${who}, mais ${top}, placée au-dessus, décide avant. ${order} Pour que la règle du dessous compte, elle doit se trouver au-dessus de l'autre.`,
            { tableId: res.tableId, context },
          )
        : point(
            'shadowed-rule',
            'warn',
            target,
            `Un refus ne s'applique pas à ${who} (${where})`,
            `${formulaOf(rule)} refuse le droit de ${what} à ${who}, mais ${top}, placée au-dessus, l'accorde d'abord : ce refus ne leur retire rien. ${order}`,
            { tableId: res.tableId, context },
          ),
    );
  }
  return out;
}

// Les données de la table des personnes : une adresse deux fois (seule la première ligne compte), une adresse avec une espace (jamais reconnue). Mesuré dans Grist.
function dataCheck(people) {
  if (!people) return [];
  const out = [];
  const seen = new Map();
  const spaced = [];
  for (const row of people.rows) {
    const raw = String(row.values[people.lookupColId] ?? '');
    if (raw && raw !== raw.trim()) spaced.push(raw);
    const key = raw.trim().toLowerCase();
    if (key) seen.set(key, (seen.get(key) || 0) + 1);
  }
  const twice = [...seen].filter(([, n]) => n > 1).map(([k]) => k);
  const list = items =>
    items
      .slice(0, 3)
      .map(s => `« ${s.trim()} »`)
      .join(', ') + (items.length > 3 ? ` et ${items.length - 3} autre${items.length > 4 ? 's' : ''}` : '');
  if (twice.length)
    out.push(
      point(
        'people-duplicates',
        'warn',
        people.tableId,
        `Adresse en double dans « ${people.tableId} » : ${list(twice)}`,
        'Grist ne lit que la première ligne trouvée (sans tenir compte de la casse) : les groupes des autres lignes sont ignorés.',
        { tableId: people.tableId },
      ),
    );
  if (spaced.length)
    out.push(
      point(
        'people-spaces',
        'warn',
        people.tableId,
        `Adresse avec une espace dans « ${people.tableId} » : ${list(spaced)}`,
        'Une espace au début ou à la fin empêche Grist de reconnaître la personne : elle est traitée comme absente de la table.',
        { tableId: people.tableId },
      ),
    );
  return out;
}

// Les points à vérifier, du plus grave au moins grave. `ctx` : { model, schema, people, userOf(persona), publicAccess, storageTable, rowsOf(tableId) } (`storageTable` : la table des
// sauvegardes du widget ; `rowsOf` : les lignes déjà chargées d'une table, ou null si on ne les a pas : les points disent alors les lignes sans les compter ; `rowsComplete(tableId)` :
// faux quand les règles du document cachent déjà des lignes aux propriétaires, donc à ce widget : les lignes lues ne sont qu'une partie de la table).
export function lintRules(ctx) {
  const { model, schema, people, userOf, publicAccess, storageTable, rowsOf = () => null, rowsComplete = () => true } = ctx;
  const ruler = new Ruler(model);
  const words = createWords({ schema: () => schema, rowsOf: tableId => rowsOf(tableId) || [] });
  const points = [
    ...censoredCheck(schema),
    ...peopleCheck(ruler, model, people, userOf),
    ...storageCheck(ruler, schema, userOf, storageTable),
    ...ownersCheck(ruler, schema, userOf, { people, words, rowsOf, rowsComplete }),
    ...publicCheck(ruler, model, schema, userOf, { publicAccess, storage: storageTable }),
    ...ruleChecks(model, schema, people, words),
    ...shadowChecks(model, { userOf, people, publicAccess, storageTable, words }),
    ...dataCheck(people),
  ];
  return points.sort((a, b) => LEVELS[a.level] - LEVELS[b.level]);
}
