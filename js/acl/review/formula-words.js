// Les mots pour dire qu'une colonne calculée montre ce qui est fermé à une personne : le nom de la colonne, et ce qu'elle lit de fermé (voir formula-leaks.js). Partagé par la relecture
// (lint-formulas.js) et par le repère sur l'en-tête de colonne du faux Grist. Aucun DOM.
import { listed, plural, quote } from '../words/wording.js';

const MAX_SOURCES = 3;

export const nameOf = item => (item.kind === 'style' ? 'la mise en forme conditionnelle' : quote(item.label));

// Ce que ces colonnes lisent de fermé, dit en peu de mots et sans répéter : « Salaires » (table fermée), « Salaires · Montant » (colonne cachée), des lignes de « Projets » (cachées),
// « Lk » (une colonne qui montre déjà ce qui est fermé). Une table fermée se dit une fois, sans ses colonnes.
export function sourcesOfItems(items) {
  const closed = new Set();
  const rows = new Set();
  const columns = new Map(); // « Table » → [colonnes cachées]
  const via = new Set();
  for (const item of items) {
    for (const why of item.why) {
      if (why.state === 'table') closed.add(why.tableId);
      else if (why.state === 'rows') rows.add(why.tableId);
      else if (why.state === 'via') via.add(why.colId);
      else columns.set(why.tableId, [...new Set([...(columns.get(why.tableId) || []), why.colId])]);
    }
  }
  const parts = [
    ...[...closed].map(t => `${quote(t)} (table fermée)`),
    ...[...rows].filter(t => !closed.has(t)).map(t => `des lignes de ${quote(t)} (cachées)`),
    ...[...columns].filter(([t]) => !closed.has(t)).flatMap(([t, cols]) => cols.map(c => `${quote(`${t} · ${c}`)} (colonne cachée)`)),
    ...(via.size ? [`${listed([...via].map(quote))} (montre déjà ce qui est fermé)`] : []),
  ];
  return parts.length > MAX_SOURCES
    ? `${parts.slice(0, MAX_SOURCES).join(', ')} et ${plural(parts.length - MAX_SOURCES, 'autre', 'autres')}`
    : parts.join(', ');
}

// Ce que ces colonnes lisent de fermé, regroupé par source : [{ kind, source (entre guillemets), name, tableId, note, names, rows }] ; « Postes2 » (table fermée) avec les noms des colonnes qui la lisent. `rows` : pour chacune,
// { label, kind, formula (le texte, coupé s'il est long), says (ce qu'elle fait quand elle n'a pas de formule), marks (les noms de la formule qui désignent ce qui est fermé) }, de quoi montrer la
// formule en face de sa source. Une table fermée se dit sans ses colonnes ; l'ordre est celui de sourcesOfItems (tables, lignes, colonnes, colonnes qui montrent déjà ce qui est fermé).
const NOTES = { table: 'table fermée', rows: 'lignes cachées', column: 'colonne cachée', via: 'montre déjà ce qui est fermé' };
const KINDS = ['table', 'rows', 'column', 'via'];
const MAX_FORMULA = 400;
const sourceOf = (why, closed) => {
  const table = { key: why.tableId, name: why.tableId, tableId: why.tableId, mark: why.tableId };
  if (why.state === 'table') return { kind: 'table', ...table };
  if (closed.has(why.tableId) && why.state !== 'via') return null;
  if (why.state === 'rows') return { kind: 'rows', ...table };
  if (why.state === 'via') return { kind: 'via', key: why.colId, name: why.colId, tableId: null, mark: why.colId };
  return {
    kind: 'column',
    key: `${why.tableId}|${why.colId}`,
    name: `${why.tableId} · ${why.colId}`,
    tableId: why.tableId,
    mark: why.colId,
  };
};

export function sourceGroups(items) {
  const groups = new Map();
  for (const item of items) {
    const closed = new Set(item.why.filter(w => w.state === 'table').map(w => w.tableId));
    const name = item.kind === 'style' ? 'mise en forme conditionnelle' : item.label;
    for (const found of item.why.map(why => sourceOf(why, closed)).filter(Boolean)) {
      const id = `${found.kind}|${found.key}`;
      if (!groups.has(id))
        groups.set(id, {
          kind: found.kind,
          source: quote(found.name),
          name: found.name,
          tableId: found.tableId,
          note: NOTES[found.kind],
          names: [],
          rows: [],
        });
      const group = groups.get(id);
      if (!group.names.includes(name)) group.names.push(name);
      const row = group.rows.find(r => r.label === name);
      if (row) row.marks.push(found.mark);
      else {
        const formula = item.formula || '';
        group.rows.push({
          label: name,
          kind: item.kind,
          formula: formula.length > MAX_FORMULA ? `${formula.slice(0, MAX_FORMULA - 1)}…` : formula,
          says: item.says || '',
          marks: [found.mark],
        });
      }
    }
  }
  return [...groups.values()].sort((a, b) => KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind));
}

// Le texte d'une formule en morceaux, ceux qui nomment ce qui est fermé marqués : [{ text, mark }]. Un nom compte en entier (« Corps » n'est pas dans « Corps2 »).
export function markFormula(formula, names) {
  const wanted = [...new Set(names.filter(Boolean))].sort((a, b) => b.length - a.length);
  if (!formula || !wanted.length) return [{ text: formula || '', mark: false }];
  const any = wanted.map(name => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  const word = new RegExp(`(?<![\\p{L}\\p{N}_])(?:${any})(?![\\p{L}\\p{N}_])`, 'gu');
  const out = [];
  let at = 0;
  for (const found of formula.matchAll(word)) {
    if (found.index > at) out.push({ text: formula.slice(at, found.index), mark: false });
    out.push({ text: found[0], mark: true });
    at = found.index + found[0].length;
  }
  if (at < formula.length) out.push({ text: formula.slice(at), mark: false });
  return out;
}

// La première raison qui ne soit pas « une autre colonne qui montre déjà » : la vraie source fermée.
export function rootOf(item) {
  const direct = item.why.find(w => w.state !== 'via');
  return direct || rootOf(item.why[0].through);
}
