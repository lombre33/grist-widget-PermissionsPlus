// La relecture de sécurité : parcourt les règles (celles du document avec le brouillon) et dit, une ligne chacune, ce qui est dangereux ou cassé.
// Tout est lu sans rien changer : des arbres de formules (analyse) et la simulation (ce que voit chaque type d'utilisateur). Un point : { id, code, level, title, detail, fix? }.
// `level` : 'danger' (des données exposées ou une protection absente), 'warn' (à vérifier), 'info' (un conseil). `fix` : { label, choice } : un choix du brouillon qui règle le point.
// Chaque contrôle s'appuie sur un fait mesuré dans un vrai Grist 1.7.22 (test/reel/relecture.test.mjs). Les contrôles du document (propriétaires, personnes, sauvegardes, public) : lint-document.js.
import { dotted, emptyComparisons, substringTests, targetsViewers, unknownNames } from '../formula/formula-patterns.js';
import { causeOf, point, ruleContext, rulesOf } from './lint-context.js';
import { createWords } from '../formula/ref-labels.js';
import { Ruler } from '../simulate/ruler.js';
import { isGestureRule } from '../rules/document-rights.js';
import { lenientPermissions } from '../rules/permissions.js';
import { shadowFindings, subjectsOf, whoText } from '../simulate/shadow.js';
import { listed, quote } from '../words/wording.js';
import { censoredCheck, dataCheck, ownersCheck, peopleCheck, publicCheck, storageCheck } from './lint-document.js';
import { formulaChecks } from './lint-formulas.js';

const LEVELS = { danger: 0, warn: 1, info: 2 };
// ---- Les contrôles ----
const where = res => (res.tableId === '*' ? 'le document' : quote(res.tableId));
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
    point({
      code: 'empty-equal',
      level: 'warn',
      target: `${target}:${hit.rec}`,
      title: `Une ligne vide s'ouvre à une personne vide (${hit.rec})`,
      why: `${quote(formula)} compare ${quote(hit.rec)} à une valeur de la personne : une personne sans valeur voit les lignes sans valeur (mesuré dans Grist).`,
      advice: `Forme sûre : rec.${hit.rec} and ${dotted(hit.person)} and (la comparaison).`,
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
        why: `La règle ${quote(formula)} (${where(res)}) lit ${unknown.join(', ')}, que Grist lit « vide » sans rien dire : faute de frappe ?`,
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
        why: `${quote(formula)} : ${substr[0]} est un texte, « in » cherche donc dedans au lieu de comparer : « a@x.fr » est trouvé dans « ba@x.fr ».`,
        advice: 'Utilisez une liste ou « == ».',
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
        why: `La règle ${quote(formula)} donne à des lecteurs un droit d'écriture : Grist le refuse quand même (mesuré), elle ne sert à rien.`,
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
    // Une règle posée par « tout donner / tout retirer » passe exprès avant celles qu'elle remplace : ce n'est pas une règle masquée par erreur.
    const decided = found.lost.filter(l => !isGestureRule(l.by.rule));
    const grants = decided.filter(l => found.perms[l.bit] === 'allow' && l.by.perms[l.bit] === 'deny');
    const refusals = found.never ? decided.filter(l => found.perms[l.bit] === 'deny' && l.by.perms[l.bit] === 'allow') : [];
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
          why: `${formulaOf(rule)} donne le droit de ${what} à ${who}, mais ${top}, placée au-dessus, décide avant. ${ORDER_RULE}`,
          advice: "Pour que la règle du dessous compte, elle doit se trouver au-dessus de l'autre.",
        }
      : {
          title: `Un refus ne s'applique pas à ${who} (${place(res)})`,
          why: `${formulaOf(rule)} refuse le droit de ${what} à ${who}, mais ${top}, placée au-dessus, l'accorde d'abord : ce refus ne leur retire rien. ${ORDER_RULE}`,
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
    ...formulaChecks(ruler, schema, { userOf, people, publicAccess, storageTable, words }),
    ...dataCheck(people),
  ];
  return points.sort((a, b) => LEVELS[a.level] - LEVELS[b.level]);
}
