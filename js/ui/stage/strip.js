// Sous chaque table : ce qui est caché ou limité pour le type d'utilisateur regardé (colonnes, lignes, conditions), en pastilles qu'un clic
// rétablit ; et dans le titre de la table, les droits retirés sur la table entière. Une pastille en pointillés vient d'une règle déjà
// présente dans le document : la rétablir la retire du document à la validation (et le panneau « Règles d'accès » le dit).
import { h } from '../../../kit/js/dom.js';
import { matchingRows, itemText, EFFECT_WORD } from '../../acl/simulate/rules-applied.js';
import { viewFor, lockedEffects } from '../../app/state/persona.js';
import { isOnly } from '../../acl/rules/only.js';
import { plural } from '../../acl/words/wording.js';
import { icon } from '../parts/icons.js';

const GLYPH = {
  hide: 'eye',
  nocreate: 'plus',
  noupdate: 'pencil',
  nodelete: 'trash',
  onlyread: 'eye',
  onlyupdate: 'pencil',
  onlydelete: 'trash',
};
const FLAG_TEXT = { hide: 'Table cachée', nocreate: "Pas d'ajout", noupdate: 'Pas de modification', nodelete: 'Pas de suppression' };

// Une condition en phrase courte : « Type_projet ≠ « Projet », « prolongation » » plutôt que « … est différent de « Projet » et Type_projet est différent de « prolongation » ».
const SYMBOLS = [
  [/ est égal à /g, ' = '],
  [/ est différent de /g, ' ≠ '],
  [/ est supérieur à /g, ' > '],
  [/ est inférieur à /g, ' < '],
];
const SAME_COLUMN = /(\S+) (≠|=) ((?:« [^»]+ »)(?:, « [^»]+ »)*) et \1 \2 (« [^»]+ »)/;
export function shortSentence(text) {
  let out = SYMBOLS.reduce((t, [from, to]) => t.replace(from, to), String(text));
  for (let previous = ''; previous !== out; ) {
    previous = out;
    out = out.replace(SAME_COLUMN, '$1 $2 $3, $4');
  }
  return out;
}

// Ce que dit une pastille, en une ligne : « Cachées : Type_projet ≠ « Projet », « prolongation » » pour des lignes, la phrase de la règle sinon (le détail est dans l'info-bulle).
export function chipText(item) {
  const rowsByCondition = item.scope === 'rows' && !item.rowId && EFFECT_WORD[item.effect];
  if (!rowsByCondition) return itemText(item);
  const word = EFFECT_WORD[item.effect];
  return `${word[0].toUpperCase()}${word.slice(1)} : ${shortSentence(item.conditionText || item.condition)}`;
}

const source = item => (item.choiceId ? 'Ce choix du brouillon sera retiré.' : 'Cette règle du document sera retirée à la validation.');

// Les pastilles de la table entière, pour le titre : les droits retirés par une règle, et ceux que le rôle retire d'office.
export function tablePills(store, sim, table) {
  const mine = sim.applied.get(table.tableId) || { flags: [] };
  const lock = lockedEffects(store.state.persona);
  const pills = [];
  if (lock.effects.length && !lock.all)
    pills.push(h('span', { class: 'pill inh', title: lock.why }, icon('lock', { size: 12 }), 'Lecture seule (rôle)'));
  for (const flag of mine.flags.filter(f => f.effect !== 'hide')) {
    pills.push(
      h(
        'button',
        {
          type: 'button',
          class: `pill ${flag.choiceId ? '' : 'is-existing'}`,
          title: `Rétablir. ${source(flag)}`,
          'aria-label': `Rétablir : ${FLAG_TEXT[flag.effect]}`,
          dataset: { restore: `${table.tableId}|${flag.effect}` },
          on: { click: () => store.restoreItem(flag) },
        },
        FLAG_TEXT[flag.effect],
        icon('restore', { size: 12 }),
      ),
    );
  }
  return pills;
}

// Le bandeau du bas d'une table : colonnes cachées ou non modifiables, lignes cachées ou limitées, conditions.
export function renderStrip(store, sim, table) {
  const items = (sim.applied.get(table.tableId) || { items: [] }).items;
  if (!items.length) return null;
  const rows = store.state.rows.has(table.tableId) ? store.rowsOf(table.tableId) : null;
  const user = rows ? store.userOf() : null;
  const chips = items.map(item => {
    const n = rows && item.scope === 'rows' && !item.rowId ? (matchingRows(item.condition, rows, user) || []).length : null;
    return h(
      'button',
      {
        type: 'button',
        class: `hc ${item.effect === 'hide' ? 'hd' : ''} ${isOnly(item.effect) ? 'only' : ''} ${item.choiceId ? '' : 'is-existing'}`,
        title: `Rétablir : ${itemText(item)}. ${source(item)}`,
        'aria-label': `Rétablir : ${itemText(item)}`,
        dataset: { restore: [table.tableId, item.scope, item.colId || item.rowId || 'cond', item.effect].join('|') },
        on: { click: () => store.restoreItem(item) },
      },
      h('span', { class: 'ico' }, icon(GLYPH[item.effect], isOnly(item.effect) ? { tick: true, size: 13 } : { slash: true, size: 13 })),
      h('span', { class: 'hct' }, chipText(item)),
      n !== null ? h('small', {}, `${n} ligne${n > 1 ? 's' : ''}`) : null,
      icon('restore', { size: 12 }),
    );
  });
  return h(
    'div',
    { class: 'hbar', role: 'group', 'aria-label': 'Éléments cachés ou limités' },
    h(
      'span',
      { class: 'hl', title: `Colonnes et lignes limitées pour ${viewFor(store.state.persona, store.people())}` },
      icon('eye', { slash: true, size: 13 }),
      'Limité',
    ),
    chips,
    items.length > 1
      ? h('button', { type: 'button', class: 'btn link', on: { click: () => store.restoreItems(items) } }, 'Tout rétablir')
      : null,
  );
}

// Le repère discret de la barre de titre d'un widget : combien de colonnes de la table n'y sont pas, et pourquoi (au survol) : masquées dans la vue de Grist (le champ n'est pas dans le widget),
// ou fermées par les règles pour ce type d'utilisateur (on les rétablit par leur pastille sous la table). Rien quand toutes les colonnes y sont.
export function columnsMark(widget, table, view) {
  const fields = widget && ['record', 'single', 'detail'].includes(widget.kind) && widget.fields.length ? new Set(widget.fields) : null;
  const inView = fields ? table.columns.filter(c => !fields.has(c.colId)).map(c => c.colId) : [];
  const closed = (view ? view.hiddenColumns : []).filter(id => !fields || fields.has(id));
  const n = inView.length + closed.length;
  if (!n) return null;
  const why = [
    inView.length ? `Masquées dans cette vue de Grist : ${inView.join(', ')}.` : '',
    closed.length ? `Fermées par les règles pour ce type d'utilisateur : ${closed.join(', ')}.` : '',
  ].filter(Boolean);
  return h(
    'span',
    {
      class: 'hidmark',
      tabindex: '0',
      role: 'img',
      title: why.join(' '),
      'aria-label': `${plural(n, 'colonne cachée', 'colonnes cachées')}. ${why.join(' ')}`,
      dataset: { hidden: String(n) },
    },
    icon('eye', { slash: true, size: 13 }),
    String(n),
  );
}
