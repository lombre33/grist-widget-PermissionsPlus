// Sous chaque table : ce qui est caché ou limité pour le type d'utilisateur regardé (colonnes, lignes, conditions), en pastilles qu'un clic
// rétablit ; et dans le titre de la table, les droits retirés sur la table entière. Une pastille en pointillés vient d'une règle déjà
// présente dans le document : la rétablir la retire du document à la validation (et le panneau « Règles d'accès » le dit).
import { h } from '../../../kit/js/dom.js';
import { matchingRows, itemText } from '../../acl/simulate/rules-applied.js';
import { viewFor, lockedEffects } from '../../app/state/persona.js';
import { isOnly } from '../../acl/rules/only.js';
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
      h('span', {}, itemText(item)),
      n !== null ? h('small', {}, `${n} ligne${n > 1 ? 's' : ''}`) : null,
      icon('restore', { size: 12 }),
    );
  });
  return h(
    'div',
    { class: 'hbar', role: 'group', 'aria-label': 'Éléments cachés ou limités' },
    h('span', { class: 'hl' }, `Colonnes et lignes limitées pour ${viewFor(store.state.persona, store.people())}`),
    chips,
    items.length > 1
      ? h('button', { type: 'button', class: 'btn link', on: { click: () => store.restoreItems(items) } }, 'Tout rétablir')
      : null,
  );
}
