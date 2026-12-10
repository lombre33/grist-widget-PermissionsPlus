// Faire tenir « tout donner » / « tout retirer » partout : la règle du document entier ne suffit pas, parce que Grist lit d'abord la colonne, puis la table, puis le document. Une table
// qui a ses propres règles (ou sa propre règle « tous les autres ») décide avant le document : ses règles ne disent rien du public ? alors le document décide ; elles disent autre chose
// pour lui ? alors le geste y pose sa règle, en tête. La simulation (Ruler) dit où : on essaie, on regarde, on complète, puis on vérifie une dernière fois.
import { Ruler } from '../simulate/ruler.js';
import { cloneModel, ensureResource, resourceKey, treeOf } from './model.js';
import { DOC_RIGHTS, textOf } from './document-rights.js';

const EXPECTED = { allow: 'allow', deny: 'deny' };

// Ce que le public a, droit par droit, sur une ressource : { read: 'allow'|'deny'|'mixed', … } (par la simulation : la table seule, ou une colonne de la table).
const accessOf = (ruler, res, colId, user) =>
  res.colIds === '*' ? ruler.rowsAccess(res.tableId, { user }) : ruler.columnAccess(res.tableId, colId, { user });

// Les droits qui ne sont pas comme voulu sur cette ressource : { allow: [...], deny: [...] } (vides quand tout y est).
function mismatches(ruler, res, bits, user) {
  const missing = { allow: [], deny: [] };
  const colIds = res.colIds === '*' ? [null] : res.colIds;
  for (const kind of ['allow', 'deny']) {
    for (const key of bits[kind]) {
      if (res.colIds !== '*' && (key === 'create' || key === 'delete')) continue; // une colonne n'a ni ajout ni suppression : ce sont des lignes
      if (colIds.some(colId => accessOf(ruler, res, colId, user)[key] !== EXPECTED[kind])) missing[kind].push(key);
    }
  }
  return missing;
}

const isEmptyBits = bits => !bits.allow.length && !bits.deny.length;
const liveCount = res => res.rules.filter(rule => !rule.disabled).length;

// Les règles à poser en tête des ressources précises pour que le public ait, partout, ce que le geste veut : [{ tableId, colIds, aclFormula, permissionsText, memo }].
// `model` : le modèle voulu sans la règle du geste ; `docRule` : la règle du document entier du geste (ou null) ; `bits` : { allow, deny } ; `user` : une personne de ce public
// (voir store.userOf) ; `who` : sa formule.
export function reachRules(model, { docRule, bits, user, who, memo }) {
  const found = [];
  const candidate = cloneModel(model);
  if (docRule)
    ensureResource(candidate, '*', '*').rules.unshift({ id: null, tree: treeOf(docRule.aclFormula), origin: 'draft', ...docRule });
  const done = new Set();
  for (let pass = 0; pass < 4; pass++) {
    const ruler = new Ruler(candidate);
    let added = 0;
    for (const res of candidate.resources) {
      if (res.tableId === '*' || res.tableId === '*SPECIAL' || !liveCount(res)) continue;
      const key = resourceKey(res.tableId, res.colIds);
      if (done.has(key)) continue;
      const missing = mismatches(ruler, res, bits, user);
      if (isEmptyBits(missing)) continue;
      const rule = { tableId: res.tableId, colIds: res.colIds, aclFormula: who, permissionsText: textOf(missing), memo };
      res.rules.unshift({ id: null, tree: treeOf(who), origin: 'draft', ...rule });
      done.add(key);
      found.push(rule);
      added++;
    }
    if (!added) break;
  }
  return found;
}

// Ce qui, une fois tout posé, n'est toujours pas comme voulu pour ce public : [{ tableId, colId, key, found }] (une règle plus précise, un rôle qui l'interdit, une formule qui échoue).
// `schema` : le schéma du document (tables et colonnes).
export function unmet(model, { bits, user, schema }) {
  const ruler = new Ruler(model);
  const out = [];
  for (const table of schema.tables.values()) {
    const targets = [{ colId: null, access: ruler.rowsAccess(table.tableId, { user }) }].concat(
      table.columns.map(col => ({ colId: col.colId, access: ruler.columnAccess(table.tableId, col.colId, { user }) })),
    );
    for (const { colId, access } of targets) {
      for (const kind of ['allow', 'deny']) {
        for (const key of bits[kind]) {
          if (colId && (key === 'create' || key === 'delete')) continue;
          if (access[key] !== EXPECTED[kind]) out.push({ tableId: table.tableId, colId, key, found: access[key], want: kind });
        }
      }
    }
  }
  return out;
}

// Le droit est-il donné au rôle de cette personne ? Un lecteur n'ajoute, ne modifie, ne supprime jamais : donner ces droits à un lecteur n'a pas de sens, et le geste le dit.
export const cappedBits = (bits, user) => (String(user && user.Access) === 'viewers' ? bits.allow.filter(key => key !== 'read') : []);

export const wordOf = key => DOC_RIGHTS.find(r => r.key === key).word;
