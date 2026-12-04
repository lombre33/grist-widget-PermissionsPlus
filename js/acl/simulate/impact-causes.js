// Pourquoi une entrée de l'impact change : les règles retirées ou ajoutées qui visent le sujet (dites en phrases), et les tables dont on ne peut pas compter les lignes. Aucun DOM.
import { compileFormula } from '../formula/formula-eval.js';

// Les tables dont les lignes lues par le widget ne sont qu'une partie de celles du document : une règle du document en cache déjà aux propriétaires, et Grist ne les montre alors pas non plus
// au widget, qui lit comme un propriétaire. Les compter dirait « rien ne change » pour des lignes qu'on n'a pas : on s'en tient alors aux règles (« la condition change »).
export function partialTables(ruler, tables, subjects) {
  const owner = subjects.find(s => s.persona && s.persona.kind === 'owner');
  if (!owner) return new Set();
  return new Set(tables.filter(t => ruler.rowsAccess(t.tableId, { user: owner.user }).read === 'mixed').map(t => t.tableId));
}

// ---- Les règles en cause ----

const colsKey = res => (res.colIds === '*' ? '*' : res.colIds.join(','));
export const ruleKey = (res, rule) => `${res.tableId}|${colsKey(res)}|${rule.aclFormula}|${rule.permissionsText}`;

// Les règles qui diffèrent entre le document et le brouillon, par table : retirées ou ajoutées (une règle modifiée est les deux). Les règles par défaut du document (`*`) sont sous la clé `*`.
export function ruleChanges(before, after, ignoreMemos) {
  const keyed = model => {
    const map = new Map();
    for (const res of model.resources) {
      if (res.tableId === '*SPECIAL') continue;
      for (const rule of res.rules)
        if ((rule.aclFormula || rule.permissionsText) && !ignoreMemos.includes(rule.memo)) map.set(ruleKey(res, rule), { res, rule });
    }
    return map;
  };
  const was = keyed(before);
  const now = keyed(after);
  const byTable = new Map();
  const push = (found, kind) => {
    if (!byTable.has(found.res.tableId)) byTable.set(found.res.tableId, []);
    byTable.get(found.res.tableId).push({ kind, ...found });
  };
  for (const [key, found] of was) if (!now.has(key)) push(found, 'removed');
  for (const [key, found] of now) if (!was.has(key)) push(found, 'added');
  return byTable;
}

// La règle vise-t-elle cette personne ? Oui aussi quand elle dépend de la ligne (on ne sait pas encore).
function reaches(rule, user) {
  try {
    return Boolean(compileFormula(rule.tree)({ user }));
  } catch (e) {
    return Boolean(e && e.code === 'NEED_ROW_DATA');
  }
}

// Les règles en cause pour un sujet sur une table, dites en phrases (le même texte n'est calculé qu'une fois par règle).
export function causesOf({ changes, sentences, tableId, user }) {
  return [...(changes.get(tableId) || []), ...(changes.get('*') || [])]
    .filter(c => reaches(c.rule, user))
    .map(c => ({ kind: c.kind, text: sentences(c) }));
}
