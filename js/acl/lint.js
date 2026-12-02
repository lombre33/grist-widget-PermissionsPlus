// La relecture de sécurité : parcourt les règles (celles du document avec le brouillon) et dit, une ligne chacune, ce qui est dangereux ou cassé.
// Tout est lu sans rien changer : des arbres de formules (analyse) et la simulation (ce que voit chaque type d'utilisateur). Un point : { id, code, level, title, detail, fix? }.
// `level` : 'danger' (des données exposées ou une protection absente), 'warn' (à vérifier), 'info' (un conseil). `fix` : { label, choice } : un choix du brouillon qui règle le point.
// Chaque contrôle s'appuie sur un fait mesuré dans un vrai Grist 1.7.22 (test/reel/relecture.test.mjs).
import { dotted, emptyComparisons, readsUserAttribute, substringTests, targetsViewers, unknownNames } from './formula-patterns.js';
import { causeOf, ownersContext, ruleContext, tableContext } from './lint-context.js';
import { createWords } from './ref-labels.js';
import { Ruler } from './ruler.js';
import { lenientPermissions } from './permissions.js';
import { shadowFindings, subjectsOf, whoText } from './shadow.js';
import { listed, plural, quote } from './wording.js';

const LEVELS = { danger: 0, warn: 1, info: 2 };
const NON_OWNERS = { kind: 'all' };

// Un point de la relecture : `code` dit le contrôle, `target` ce qu'il vise (les deux font l'identifiant) ; le reste (tableId, context, fix) est repris tel quel.
const point = ({ code, level, target, title, detail, ...extra }) => ({ id: `${code}:${target}`, code, level, title, detail, ...extra });
const hideTable = tableId => ({
  label: 'Réserver aux propriétaires',
  choice: { effect: 'hide', scope: 'table', tableId, audience: NON_OWNERS },
});

// ---- Les contrôles ----
const rulesOf = model => model.resources.flatMap(res => res.rules.filter(r => !r.disabled).map(rule => ({ res, rule })));
const where = res => (res.tableId === '*' ? 'le document' : quote(res.tableId));
const short = text => (text.length > 60 ? `${text.slice(0, 57)}…` : text);
const writable = access => [access.create, access.update, access.delete].some(v => v !== 'deny');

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
    point({
      code: 'empty-equal',
      level: 'warn',
      target: `${target}:${hit.rec}`,
      title: `Une ligne vide s'ouvre à une personne vide (${hit.rec})`,
      detail:
        `${quote(formula)} compare ${quote(hit.rec)} à une valeur de la personne : une personne sans valeur voit les lignes sans valeur (mesuré dans Grist). ` +
        `Forme sûre : rec.${hit.rec} and ${dotted(hit.person)} and (la comparaison).`,
      ...base,
    }),
  );
  const unknown = unknownNames(rule.tree, attrs, columnsOf);
  if (unknown.length) {
    out.push(
      point({
        code: 'unknown-names',
        level: 'warn',
        target,
        title: `${quote(unknown[0])} n'existe pas : la condition est toujours fausse`,
        detail: `La règle ${quote(formula)} (${where(res)}) lit ${unknown.join(', ')}, que Grist lit « vide » sans rien dire : faute de frappe ?`,
        ...base,
      }),
    );
  }
  const substr = substringTests(rule.tree, typeOf);
  if (substr.length) {
    out.push(
      point({
        code: 'substring',
        level: 'warn',
        target,
        title: `« in » sur du texte teste une partie du texte (${where(res)})`,
        detail:
          `${quote(formula)} : ${substr[0]} est un texte, « in » cherche donc dedans au lieu de comparer : « a@x.fr » est trouvé dans « ba@x.fr ». ` +
          'Utilisez une liste ou « == ».',
        ...base,
      }),
    );
  }
  const rights = lenientPermissions(rule.permissionsText);
  const grantsWrite = ['create', 'update', 'delete', 'schemaEdit'].some(p => rights[p] === 'allow');
  if (grantsWrite && targetsViewers(rule.tree)) {
    out.push(
      point({
        code: 'viewer-write',
        level: 'info',
        target,
        title: `Un lecteur n'écrit jamais (${where(res)})`,
        detail: `La règle ${quote(formula)} donne à des lecteurs un droit d'écriture : Grist le refuse quand même (mesuré), elle ne sert à rien.`,
        ...base,
      }),
    );
  }
  return out;
}

function ruleChecks(model, schema, people, words) {
  const attrs = new Set(model.userAttributes.filter(u => !u.broken).map(u => u.name));
  const columnsOf = name => {
    const attr = model.userAttributes.find(u => u.name === name);
    const table = attr && schema.tables.get(attr.tableId);
    return table ? table.columns.map(c => c.colId) : null;
  };
  return rulesOf(model).flatMap(entry => checkRule(entry, { attrs, columnsOf, schema, people, words }));
}

// Ce que les propriétaires ne voient pas d'une table, dit pour le titre du point.
function ownersLimit(read, context) {
  if (read === 'deny') return 'ne lisent pas la table';
  if (read === 'mixedColumns') return 'ne voient pas toutes les colonnes de';
  // Seules des cases sont vides (une règle de colonne qui lit la ligne) : aucune ligne n'est retirée.
  const cellsOnly = read === 'mixed' && context.hides.length > 0 && context.hides.every(h => h.kind === 'cells');
  return cellsOnly ? 'ne voient pas toutes les cases de' : 'ne voient pas toutes les lignes de';
}

function ownersCheck(ruler, schema, userOf, { people, words, rowsOf, rowsComplete }) {
  const owner = userOf({ kind: 'owner' });
  const out = [];
  for (const table of schema.tables.values()) {
    if (table.summary) continue;
    const { tableId } = table;
    const read = ruler.tableAccess(tableId, { user: owner }).read;
    if (read === 'allow') continue;
    const context = ownersContext({ ruler, table, user: owner, words, people, rows: rowsOf(tableId), complete: rowsComplete(tableId) });
    out.push(
      point({
        code: 'owners-limited',
        level: read === 'deny' ? 'danger' : 'warn',
        target: tableId,
        title: `Les propriétaires ${ownersLimit(read, context)} ${quote(tableId)}`,
        detail:
          "Grist ne met pas les propriétaires à part : une règle de lecture sans « user.Access != OWNER » les cache aussi. Ajoutez cette condition si ce n'est pas voulu.",
        tableId,
        context,
      }),
    );
  }
  return out;
}

// Une table fermée aux propriétaires perd même son nom dans les tables de Grist (mesuré : `tableId` vide) : le widget ne peut plus la relire.
function censoredCheck(schema) {
  if (!schema.tables.has('')) return [];
  return [
    point({
      code: 'owners-censored',
      level: 'danger',
      target: 'nom',
      title: "Une table est fermée aux propriétaires : son nom n'est même plus lisible",
      detail:
        "Une règle de lecture sans « user.Access == OWNER » en tête ferme la table aux propriétaires aussi : Grist en cache jusqu'au nom. " +
        "Retirez cette règle dans la page « Règles d'accès » de Grist.",
    }),
  ];
}

// La table des personnes décide des groupes : qui peut la modifier peut s'ajouter à un groupe (mesuré : un éditeur s'est ajouté à « RH » et a lu ce qui lui était fermé).
function peopleCheck(ruler, model, people, userOf) {
  const usesGroups = people && rulesOf(model).some(({ rule }) => readsUserAttribute(rule.tree, people.attrName));
  if (!usesGroups) return [];
  const editor = userOf({ kind: 'role', value: 'editors', role: 'editors' });
  const table = ruler.tableAccess(people.tableId, { user: editor });
  const columns = [people.groupsColId, people.lookupColId].filter(Boolean);
  const locked = columns.every(colId => ruler.columnAccess(people.tableId, colId, { user: editor }).update === 'deny');
  if (!writable(table) && locked) return [];
  return [
    point({
      code: 'people-open',
      level: 'danger',
      target: people.tableId,
      title: `Les éditeurs peuvent s'ajouter à un groupe (${quote(people.tableId)})`,
      detail:
        `Les groupes viennent de la table ${quote(people.tableId)} : un éditeur qui peut la modifier choisit ses propres droits. ` +
        'Réservez-la aux propriétaires (les règles par groupe continuent de marcher : mesuré).',
      tableId: people.tableId,
      fix: hideTable(people.tableId),
      context: tableContext(people.tableId),
    }),
  ];
}

function storageCheck(ruler, schema, userOf, storage) {
  if (!storage || !schema.tables.has(storage)) return [];
  const open = ['editors', 'viewers'].some(role => {
    const access = ruler.tableAccess(storage, { user: userOf({ kind: 'role', value: role, role }) });
    return access.read !== 'deny' || writable(access);
  });
  if (!open) return [];
  return [
    point({
      code: 'backup-open',
      level: 'danger',
      target: storage,
      title: `Les sauvegardes de règles sont ouvertes (${quote(storage)})`,
      detail:
        'Cette table garde les règles, les modèles et les sauvegardes : elle ne doit être lisible et modifiable que par les propriétaires.',
      tableId: storage,
      fix: hideTable(storage),
      context: tableContext(storage),
    }),
  ];
}

// Un document public : un visiteur lit en entier une table que des règles limitent pour d'autres.
function publicCheck(ruler, model, schema, userOf, { publicAccess, storage }) {
  if (!publicAccess || publicAccess === 'none') return [];
  const visitor = userOf({ kind: 'anon', role: publicAccess });
  const hides = res => res.rules.some(rule => !rule.disabled && lenientPermissions(rule.permissionsText).read === 'deny');
  const limited = new Set(model.resources.filter(r => r.tableId !== '*' && r.tableId !== '*SPECIAL' && hides(r)).map(r => r.tableId));
  return [...limited]
    .filter(t => schema.tables.has(t) && t !== storage && ruler.tableAccess(t, { user: visitor }).read === 'allow')
    .map(t =>
      point({
        code: 'open-public',
        level: 'warn',
        target: t,
        title: `Le document est public : les visiteurs lisent ${quote(t)} en entier`,
        detail:
          `Des règles limitent ${quote(t)} pour d'autres personnes, mais aucune ne vise les visiteurs sans compte : ils la lisent entièrement. ` +
          'Cachez-la ou limitez-la pour « une personne non connectée ».',
        tableId: t,
        context: tableContext(t),
      }),
    );
}

// L'ordre des règles : Grist lit une liste de haut en bas et, pour chaque droit, la première règle qui vise la personne décide (mesuré dans Grist 1.7.22, test/reel/ordre.test.mjs). Deux cas
// se disent : une règle qui accorde un droit que celle du dessus retire d'abord à une partie de ceux qu'elle vise (« groupe RH : lecture » sous « éditeurs : pas de lecture » : l'éditeur du groupe RH
// ne lit pas), et un refus qu'une règle du dessus accorde déjà à tous ceux qu'il vise (il ne retire rien). Une exception placée au-dessus d'un refus, elle, est voulue : on n'en dit rien.
const BIT_WORD = { read: 'lire', create: 'ajouter', update: 'modifier', delete: 'supprimer', schemaEdit: 'changer la structure' };
const ORDER_RULE = 'Grist lit les règles de haut en bas : la première qui vise la personne décide, droit par droit.';
const place = res => {
  if (res.tableId === '*') return 'le document';
  return res.colIds === '*' ? quote(res.tableId) : `${quote(res.tableId)} · ${res.colIds.join(', ')}`;
};
const formulaOf = rule => (rule.aclFormula ? quote(short(rule.aclFormula)) : 'la règle « Tous les autres »');
const distinct = (items, keyOf) => [...new Map(items.map(item => [keyOf(item), item])).values()];

// Un point par règle masquée : soit un droit qu'elle accorde et qu'une règle du dessus retire d'abord, soit un refus qu'une règle du dessus accorde déjà.
function shadowChecks(model, { userOf, people, publicAccess, storageTable, words }) {
  const subjects = subjectsOf({ people, publicAccess }).map(s => ({ ...s, user: userOf(s.persona) }));
  const out = [];
  for (const found of shadowFindings(model, subjects, { skipTables: [storageTable] })) {
    const grants = found.lost.filter(l => found.perms[l.bit] === 'allow' && l.by.perms[l.bit] === 'deny');
    const refusals = found.never ? found.lost.filter(l => found.perms[l.bit] === 'deny' && l.by.perms[l.bit] === 'allow') : [];
    const hits = grants.length ? grants : refusals;
    if (!hits.length) continue;
    const { res, rule } = found;
    const above = distinct(hits, l => l.by.rule).map(l => l.by.rule);
    const who = whoText(
      distinct(hits, l => l.subject.id).map(l => l.subject),
      subjects,
      people,
    );
    const what = listed([...new Set(hits.map(l => BIT_WORD[l.bit]))]);
    const top = above.slice(0, 2).map(formulaOf).join(' et ');
    const cause = (r, label) => causeOf({ rule: r, tableId: res.tableId, colIds: res.colIds, label }, { people, words });
    const context = {
      tableId: res.tableId,
      more: 0,
      hides: [],
      causes: [cause(rule, 'Règle masquée'), ...above.slice(0, 2).map(r => cause(r, 'Règle au-dessus'))],
    };
    const wording = grants.length
      ? {
          title: `Règle masquée pour ${who} (${place(res)})`,
          detail:
            `${formulaOf(rule)} donne le droit de ${what} à ${who}, mais ${top}, placée au-dessus, décide avant. ${ORDER_RULE} ` +
            "Pour que la règle du dessous compte, elle doit se trouver au-dessus de l'autre.",
        }
      : {
          title: `Un refus ne s'applique pas à ${who} (${place(res)})`,
          detail: `${formulaOf(rule)} refuse le droit de ${what} à ${who}, mais ${top}, placée au-dessus, l'accorde d'abord : ce refus ne leur retire rien. ${ORDER_RULE}`,
        };
    const columns = res.colIds === '*' ? '*' : res.colIds.join(',');
    out.push(
      point({
        code: 'shadowed-rule',
        level: 'warn',
        target: `${res.tableId}:${columns}:${rule.id || rule.choiceId || rule.aclFormula}`,
        ...wording,
        tableId: res.tableId,
        context,
      }),
    );
  }
  return out;
}

// « « a », « b », « c » et 2 autres » : les trois premières adresses d'une liste, nettoyées.
const firstThree = items => {
  const more = items.length > 3 ? ` et ${plural(items.length - 3, 'autre', 'autres')}` : '';
  return (
    items
      .slice(0, 3)
      .map(item => quote(item.trim()))
      .join(', ') + more
  );
};

// Les données de la table des personnes : une adresse deux fois (seule la première ligne compte), une adresse avec une espace (jamais reconnue). Mesuré dans Grist.
function dataCheck(people) {
  if (!people) return [];
  const counts = new Map(); // adresse (minuscules, sans espaces autour) -> nombre de lignes
  const spaced = [];
  for (const row of people.rows) {
    const raw = String(row.values[people.lookupColId] ?? '');
    if (raw && raw !== raw.trim()) spaced.push(raw);
    const key = raw.trim().toLowerCase();
    if (key) counts.set(key, (counts.get(key) || 0) + 1);
  }
  const twice = [...counts].filter(([, n]) => n > 1).map(([address]) => address);
  const out = [];
  if (twice.length) {
    out.push(
      point({
        code: 'people-duplicates',
        level: 'warn',
        target: people.tableId,
        title: `Adresse en double dans ${quote(people.tableId)} : ${firstThree(twice)}`,
        detail: 'Grist ne lit que la première ligne trouvée (sans tenir compte de la casse) : les groupes des autres lignes sont ignorés.',
        tableId: people.tableId,
      }),
    );
  }
  if (spaced.length) {
    out.push(
      point({
        code: 'people-spaces',
        level: 'warn',
        target: people.tableId,
        title: `Adresse avec une espace dans ${quote(people.tableId)} : ${firstThree(spaced)}`,
        detail: 'Une espace au début ou à la fin empêche Grist de reconnaître la personne : elle est traitée comme absente de la table.',
        tableId: people.tableId,
      }),
    );
  }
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
