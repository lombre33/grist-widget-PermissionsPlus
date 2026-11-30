// Comment une cellule s'écrit dans l'aperçu, comme Grist l'écrit : case à cocher, pastilles de choix, dates, nombres,
// références (la valeur affichée de la fiche désignée). Rend une description simple ; le dessin est dans grid.js.
import { decodeCell } from '../acl/formula-eval.js';

const two = n => String(n).padStart(2, '0');
const isoDate = secs => {
  const date = new Date(secs * 1000);
  return `${date.getUTCFullYear()}-${two(date.getUTCMonth() + 1)}-${two(date.getUTCDate())}`;
};
const isoDateTime = secs => {
  const date = new Date(secs * 1000);
  return `${isoDate(secs)} ${two(date.getUTCHours())}:${two(date.getUTCMinutes())}`;
};

// L'alignement d'une colonne : les nombres à droite, les cases au centre.
export function alignOf(type) {
  const t = String(type || 'Text');
  if (t === 'Bool') return 'center';
  return t === 'Numeric' || t === 'Int' ? 'right' : 'left';
}

// `column` : { colId, type, display? } ; `row` : { id, … } ; rend { kind: 'empty' | 'text' | 'bool' | 'chips', text?, checked?, chips? }.
export function cellView(column, row) {
  const type = String(column.type || 'Text');
  const value = decodeCell(row[column.colId]);
  if (type === 'Bool') return { kind: 'bool', checked: value === true };
  if (!hasValue(value)) return { kind: 'empty', text: '' };
  const typed = typedView(type, value);
  if (typed) return typed;
  if (type.startsWith('Ref:') || type.startsWith('RefList:')) return refView(column, row, type, value);
  return { kind: 'text', text: typeof value === 'object' ? JSON.stringify(value) : String(value) };
}

// Une cellule porte une valeur quand elle n'est ni absente, ni vide, ni une liste vide.
const isSet = value => value !== null && value !== undefined && value !== '';
const hasValue = value => isSet(value) && !(Array.isArray(value) && !value.length);

// Les types qu'on dit d'un mot : pastilles de choix, dates, nombre de pièces jointes. Rien (null) pour les autres.
function typedView(type, value) {
  if (type === 'Choice') return { kind: 'chips', chips: [String(value)] };
  if (type === 'ChoiceList') return { kind: 'chips', chips: [].concat(value).map(String) };
  if (type === 'Date' && typeof value === 'number') return { kind: 'text', text: isoDate(value) };
  if (type.startsWith('DateTime') && typeof value === 'number') return { kind: 'text', text: isoDateTime(value) };
  if (type === 'Attachments') return { kind: 'text', text: `${[].concat(value).length} fichier(s)` };
  return null;
}

// Une référence : la valeur affichée de la fiche désignée, à défaut son numéro.
function refView(column, row, type, value) {
  const shown = column.display ? decodeCell(row[column.display]) : null;
  if (isSet(shown)) return { kind: type.startsWith('RefList') ? 'chips' : 'text', text: String(shown), chips: [].concat(shown).map(String) };
  return { kind: 'text', text: [].concat(value).map(v => `#${v}`).join(', ') };
}
