// Le moteur de simulation : à partir d'un modèle de règles (voir model.js), dit ce qu'une personne peut
// lire et modifier, table par table, colonne par colonne, ligne par ligne. Il suit l'ordre de Grist
// (app/server/lib/PermissionInfo.ts) : règles de la colonne, puis de la table, puis du document, puis
// les règles par défaut (propriétaires et éditeurs : tout ; lecteurs : lecture seule ; autres : rien).
// Pour chaque droit, la première règle qui s'applique et qui le dit décide. Un lecteur n'écrit jamais, quoi que disent les règles
// (mesuré dans Grist 1.7.22 : `user.Access == VIEWER` → `+U`, un `+CUD` sans condition, un `+CRUD` : l'API répond 403 à l'ajout, à la modification, à la suppression).
import { compileFormula } from '../formula/formula-eval.js';
import { emptySet, makePartial, map, mergePartial, mergeSets, parsePermissions, toMixed } from '../rules/permissions.js';

const ROW_RIGHTS = ['read', 'create', 'update', 'delete'];

const DEFAULT_BODY = [
  {
    aclFormula: 'user.Access in [EDITOR, OWNER]',
    match: i => ['editors', 'owners'].includes(String(i.user.Access)),
    permissions: parsePermissions('all'),
  },
  { aclFormula: 'user.Access in [VIEWER]', match: i => String(i.user.Access) === 'viewers', permissions: parsePermissions('+R-CUDS') },
  { aclFormula: '', match: () => true, permissions: parsePermissions('none') },
];

// Un lecteur ne crée, ne modifie, ne supprime rien et ne change pas la structure : ce plafond passe avant toute règle.
const isViewer = input => String(input.user && input.user.Access) === 'viewers';
const capViewer = (set, input) => (isViewer(input) ? { ...set, create: 'deny', update: 'deny', delete: 'deny', schemaEdit: 'deny' } : set);

function compiledRule(rule) {
  let match;
  try {
    match = compileFormula(rule.tree);
  } catch (e) {
    match = () => {
      throw e;
    };
  }
  let permissions;
  try {
    permissions = parsePermissions(rule.permissionsText);
  } catch (e) {
    permissions = emptySet();
  }
  return { ...rule, match, permissions };
}

// Une ressource du modèle devient un jeu de règles évaluable.
function ruleSet(resource, extra = []) {
  return {
    tableId: resource.tableId,
    colIds: resource.colIds,
    body: [...resource.rules.filter(r => !r.disabled).map(compiledRule), ...extra],
  };
}

// Évalue les règles d'un jeu pour une entrée { user, rec } (rec absent : « sans ligne »). Les erreurs
// suivent Grist : une ligne manquante rend le droit partiel ; une autre erreur rend la règle prudente
// (ce qu'elle refuserait est refusé, ce qu'elle permettrait ne l'est pas). `errors` reçoit les erreurs.
function evaluate(set, input, errors) {
  let out = emptySet();
  for (const rule of set.body) {
    try {
      if (rule.match(input)) out = mergePartial(out, rule.permissions);
    } catch (e) {
      if (e && e.code === 'NEED_ROW_DATA') {
        out = mergePartial(out, makePartial(rule.permissions));
      } else {
        out = mergePartial(
          out,
          map(rule.permissions, v => (v === 'allow' ? '' : v)),
        );
        if (errors) errors.push({ rule, message: String((e && e.message) || e) });
      }
    }
  }
  return out;
}

export class Ruler {
  // `model` : { resources: [{ tableId, colIds: '*' | [colId…], rules: [{ tree, permissionsText, … }] }] }.
  constructor(model) {
    this.errors = [];
    this.memory = new WeakMap(); // par entrée (ou par personne) : jeu de règles -> droits (voir `_process`)
    this.tableSets = new Map();
    this.columnSets = new Map(); // tableId -> [jeu]
    this.columnMap = new Map(); // 'table:col' -> jeu
    let docDefault = null;
    for (const resource of model.resources) {
      if (resource.tableId === '*SPECIAL') continue;
      if (resource.tableId === '*') {
        docDefault = resource;
        continue;
      }
      if (resource.colIds === '*') {
        this.tableSets.set(resource.tableId, ruleSet(resource));
        continue;
      }
      const set = ruleSet(resource);
      if (!this.columnSets.has(resource.tableId)) this.columnSets.set(resource.tableId, []);
      this.columnSets.get(resource.tableId).push(set);
      for (const colId of resource.colIds) this.columnMap.set(`${resource.tableId}:${colId}`, set);
    }
    this.docDefault = docDefault ? ruleSet(docDefault, DEFAULT_BODY) : { tableId: '*', colIds: '*', body: DEFAULT_BODY };
  }

  // Les droits que les règles d'un jeu donnent pour cette entrée. Les règles de la colonne, de la table puis du document se suivent (chacune retombe sur la suivante) : sans mémoire, la table
  // et le document seraient relus pour chaque colonne de chaque ligne. Un jeu rend toujours le même résultat pour la même entrée (et la même suite) : on le garde pour elle. Une entrée sans ligne
  // ne dépend que de la personne : elle est gardée pour la personne, que ceux qui la demandent la recréent ou non.
  _process(set, input, fallback) {
    const kept = this._kept(input);
    if (kept.has(set)) return kept.get(set);
    let out = evaluate(set, input, this.errors);
    if (fallback) out = mergePartial(out, fallback());
    const access = toMixed(out);
    kept.set(set, access);
    return access;
  }
  _kept(input) {
    const byPerson = input.rec === undefined && input.newRec === undefined && input.user !== null && typeof input.user === 'object';
    const key = byPerson ? input.user : input;
    if (!this.memory.has(key)) this.memory.set(key, new Map());
    return this.memory.get(key);
  }
  _docDefault(input) {
    return this._process(this.docDefault, input);
  }
  _tableDefault(tableId, input) {
    const set = this.tableSets.get(tableId);
    return set ? this._process(set, input, () => this._docDefault(input)) : this._docDefault(input);
  }

  // Le droit de changer la structure (colonnes, tables, formules, pages) : 'allow', 'deny' ou 'mixed'. Il ne vient que des règles du document entier.
  schemaAccess(input) {
    return capViewer(this._docDefault(input), input).schemaEdit;
  }

  // Droits sur une colonne : { read, update, … } valant 'allow', 'deny' ou 'mixed' (sans ligne : dépend des lignes).
  columnAccess(tableId, colId, input) {
    const set = this.columnMap.get(`${tableId}:${colId}`);
    return capViewer(set ? this._process(set, input, () => this._tableDefault(tableId, input)) : this._tableDefault(tableId, input), input);
  }

  // Les règles du document qui retirent la lecture à cette personne : celles qui la visent (ou qui dépendent de la ligne) et qui disent « pas de lecture », dans l'ordre de Grist
  // (colonnes, puis table, puis document). Une règle qui la vise sans condition sur la ligne et qui dit la lecture tranche : les suivantes de la chaîne ne comptent plus.
  // Rend [{ rule, tableId, colIds, partial }] ; `partial` : la règle lit la ligne (elle ne retire que certaines lignes). Les règles par défaut de Grist n'y figurent pas :
  // elles ne sont écrites nulle part dans le document.
  readDenials(tableId, input) {
    const tail = [this.tableSets.get(tableId), this.docDefault].filter(Boolean);
    const chains = [...(this.columnSets.get(tableId) || []).map(set => [set, ...tail]), tail];
    const seen = new Set();
    const out = [];
    for (const chain of chains) {
      walk: for (const set of chain) {
        for (const rule of set.body) {
          let verdict = 'yes';
          try {
            if (!rule.match(input)) continue;
          } catch (e) {
            verdict = e && e.code === 'NEED_ROW_DATA' ? 'row' : 'yes';
          }
          const read = rule.permissions.read;
          if (!read) continue;
          if (read === 'deny' && !DEFAULT_BODY.includes(rule) && !seen.has(rule)) {
            seen.add(rule);
            out.push({ rule, tableId: set.tableId, colIds: set.colIds, partial: verdict === 'row' });
          }
          if (verdict === 'yes') break walk;
        }
      }
    }
    return out;
  }

  // Pour chaque droit des lignes (lire, ajouter, modifier, supprimer), les règles de la table puis du document qui le décident ligne par ligne pour cette personne, dans l'ordre
  // de Grist : celles qui la visent, qui disent ce droit et qui lisent la ligne, jusqu'à la première qui le tranche sans la lire. Rend { read: [{ key, deny }], … } ; `key` est le texte
  // de la règle (formule et droits), pour comparer deux jeux de règles : quand une table reste « selon les lignes » avant et après, c'est ce qui dit que les lignes ne sont plus les mêmes.
  rowRules(tableId, input) {
    const chain = [this.tableSets.get(tableId), this.docDefault].filter(Boolean);
    const out = {};
    for (const right of ROW_RIGHTS) {
      out[right] = [];
      walk: for (const set of chain) {
        for (const rule of set.body) {
          if (!rule.permissions[right]) continue;
          try {
            if (!rule.match(input)) continue;
          } catch (e) {
            if (e && e.code === 'NEED_ROW_DATA') {
              out[right].push({
                key: `${set.tableId}|${rule.aclFormula}|${rule.permissionsText}`,
                deny: rule.permissions[right] === 'deny',
              });
              continue;
            }
            if (rule.permissions[right] !== 'deny') continue; // une règle qui échoue ne donne pas ce qu'elle permet (voir `evaluate`)
          }
          break walk;
        }
      }
    }
    return out;
  }

  // Les droits que donnent les règles de la table elle-même, sans celles de ses colonnes : 'mixed' quand ils dépendent de la ligne (des lignes sont retirées).
  rowsAccess(tableId, input) {
    return capViewer(this._tableDefault(tableId, input), input);
  }

  // Droits sur la table entière (toutes ses règles de colonnes et la sienne) : 'allow', 'deny',
  // 'mixedColumns' (selon la colonne) ou 'mixed' (selon la ligne). Avec `rec`, c'est le droit sur la ligne :
  // Grist retire une ligne dont la lecture vaut 'deny'.
  tableAccess(tableId, input) {
    const parts = (this.columnSets.get(tableId) || []).map(set => this._process(set, input, () => this._tableDefault(tableId, input)));
    parts.push(this._tableDefault(tableId, input));
    return capViewer(
      mergeSets(parts, bits =>
        bits.every(b => b === 'allow')
          ? 'allow'
          : bits.every(b => b === 'deny')
            ? 'deny'
            : bits.every(b => b === 'allow' || b === 'deny')
              ? 'mixedColumns'
              : 'mixed',
      ),
      input,
    );
  }
}

// Ce que voit une personne d'une table : la table est-elle cachée, quelles colonnes le sont, quelles
// lignes sont retirées, quelles cellules sont censurées. `columns` : [colId…] ; `rows` : [{ id, values }].
export function viewOfTable(ruler, tableId, columns, rows, user) {
  const base = { user };
  const table = ruler.tableAccess(tableId, base);
  const colState = {};
  for (const colId of columns) colState[colId] = ruler.columnAccess(tableId, colId, base);
  const hiddenColumns = columns.filter(c => colState[c].read === 'deny');
  const visibleRows = [];
  const removedRows = [];
  const censored = {};
  const rowAccess = {}; // par ligne visible : { update, delete } valant 'allow' ou 'deny'
  const readOnlyCells = {}; // par ligne visible : les colonnes (visibles, pas déjà en lecture seule) dont une règle de colonne sur cette ligne interdit la modification
  for (const row of rows) {
    const input = { user, rec: row.view, newRec: row.view };
    const access = ruler.tableAccess(tableId, input);
    if (access.read === 'deny') {
      removedRows.push(row.id);
      continue;
    }
    visibleRows.push(row.id);
    rowAccess[row.id] = { update: access.update, delete: access.delete };
    if (access.read !== 'allow') {
      const cells = columns.filter(c => !hiddenColumns.includes(c) && ruler.columnAccess(tableId, c, input).read === 'deny');
      if (cells.length) censored[row.id] = cells;
    }
    if (access.update !== 'allow') {
      const locked = columns.filter(
        c =>
          !hiddenColumns.includes(c) &&
          colState[c].update !== 'deny' &&
          !(censored[row.id] || []).includes(c) &&
          ruler.columnAccess(tableId, c, input).update === 'deny',
      );
      if (locked.length) readOnlyCells[row.id] = locked;
    }
  }
  return {
    hidden: table.read === 'deny',
    table,
    colState,
    hiddenColumns,
    visibleRows,
    removedRows,
    censored,
    readOnlyCells,
    rowAccess,
  };
}
