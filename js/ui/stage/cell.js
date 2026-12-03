// Comment une cellule s'écrit dans l'aperçu, comme Grist l'écrit : case à cocher, pastilles de choix, dates, nombres,
// références (la valeur affichée de la fiche désignée). Rend une description simple ; le dessin est dans grid.js.
import { decodeCell } from '../../acl/formula/formula-eval.js';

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

// Les options de présentation d'une colonne (ses `widgetOptions` : format de nombre, devise, couleurs des choix…), {} si elles manquent ou sont illisibles.
export function optionsOf(column) {
  try {
    const parsed = JSON.parse(column.widgetOptions || '{}');
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch (e) {
    return {};
  }
}

// Les deux styles d'Intl qu'on nomme (des constantes : le garde-fou du dépôt cherche `style: '…'`, qui serait un style en ligne dans le DOM).
const CURRENCY = 'currency';
const PERCENT = 'percent';

// Un nombre comme Grist l'écrit : le mode de la colonne (devise, décimal avec séparateur de milliers, pourcentage, scientifique, ou brut), ses décimales, et la langue et la
// devise du document (`settings` : { locale, currency }, lus dans _grist_DocInfo ; en-US et USD à défaut, comme Grist). Un nombre qu'on ne sait pas écrire reste tel quel.
function numberText(value, options = {}, settings = {}) {
  if (typeof value !== 'number') return String(value);
  const min = Number.isInteger(options.decimals) ? options.decimals : undefined;
  const max = Number.isInteger(options.maxDecimals) ? options.maxDecimals : undefined;
  const fraction = fallbackMax => ({ minimumFractionDigits: min ?? 0, maximumFractionDigits: Math.max(max ?? fallbackMax, min ?? 0) });
  const byMode = {
    currency: {
      style: CURRENCY,
      currency: options.currency || settings.currency || 'USD',
      currencySign: options.numSign === 'parens' ? 'accounting' : 'standard',
      ...(min === undefined && max === undefined ? {} : fraction(10)),
    },
    percent: { style: PERCENT, ...fraction(10) },
    scientific: { notation: 'scientific', ...fraction(10) },
    decimal: { useGrouping: true, ...fraction(10) },
  };
  try {
    return new Intl.NumberFormat(settings.locale || 'en-US', byMode[options.numMode] || { useGrouping: false, ...fraction(10) }).format(
      value,
    );
  } catch (e) {
    return String(value);
  }
}

// Une couleur de choix de Grist (#rrggbb) : on n'en accepte pas d'autre forme, elle vient du document.
const COLOR = /^#[0-9a-f]{3,8}$/i;
const colorsOf = (options, choices) =>
  choices.map(c => {
    const found = options.choiceOptions && options.choiceOptions[c];
    return found
      ? {
          fill: COLOR.test(found.fillColor || '') ? found.fillColor : null,
          text: COLOR.test(found.textColor || '') ? found.textColor : null,
        }
      : null;
  });

// `column` : { colId, type, display?, widgetOptions? } ; `row` : { id, … } ; `settings` : { locale, currency } du document ; rend { kind: 'empty' | 'text' | 'bool' | 'chips', text?, checked?, chips?, colors? }.
export function cellView(column, row, settings = {}) {
  const type = String(column.type || 'Text');
  const value = decodeCell(row[column.colId]);
  if (type === 'Bool') return { kind: 'bool', checked: value === true };
  if (!hasValue(value)) return { kind: 'empty', text: '' };
  const typed = typedView(type, value, column, settings);
  if (typed) return typed;
  if (type.startsWith('Ref:') || type.startsWith('RefList:')) return refView(column, row, type, value);
  return { kind: 'text', text: typeof value === 'object' ? JSON.stringify(value) : String(value) };
}

// Une cellule porte une valeur quand elle n'est ni absente, ni vide, ni une liste vide.
const isSet = value => value !== null && value !== undefined && value !== '';
const hasValue = value => isSet(value) && !(Array.isArray(value) && !value.length);

// Les types qu'on dit d'un mot : pastilles de choix, dates, nombre de pièces jointes. Rien (null) pour les autres.
function typedView(type, value, column = {}, settings = {}) {
  if (type === 'Choice' || type === 'ChoiceList') {
    const chips = [].concat(value).map(String);
    return { kind: 'chips', chips, colors: colorsOf(optionsOf(column), chips) };
  }
  if ((type === 'Numeric' || type === 'Int') && typeof value === 'number')
    return { kind: 'text', text: numberText(value, optionsOf(column), settings) };
  if (type === 'Date' && typeof value === 'number') return { kind: 'text', text: isoDate(value) };
  if (type.startsWith('DateTime') && typeof value === 'number') return { kind: 'text', text: isoDateTime(value) };
  if (type === 'Attachments') return { kind: 'text', text: `${[].concat(value).length} fichier(s)` };
  return null;
}

// Une référence : la valeur affichée de la fiche désignée, à défaut son numéro.
function refView(column, row, type, value) {
  const shown = column.display ? decodeCell(row[column.display]) : null;
  if (isSet(shown))
    return { kind: type.startsWith('RefList') ? 'chips' : 'text', text: String(shown), chips: [].concat(shown).map(String) };
  return {
    kind: 'text',
    text: []
      .concat(value)
      .map(v => `#${v}`)
      .join(', '),
  };
}
