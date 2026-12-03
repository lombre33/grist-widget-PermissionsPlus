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

// La première raison qui ne soit pas « une autre colonne qui montre déjà » : la vraie source fermée.
export function rootOf(item) {
  const direct = item.why.find(w => w.state !== 'via');
  return direct || rootOf(item.why[0].through);
}
