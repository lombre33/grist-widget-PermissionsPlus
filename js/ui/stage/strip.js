// Sous chaque table : ce qui est caché ou limité pour le type d'utilisateur regardé (colonnes, lignes, conditions), en pastilles qu'un clic
// rétablit ; et dans le titre de la table, les droits retirés sur la table entière. Une pastille en pointillés vient d'une règle déjà
// présente dans le document : la rétablir la retire du document à la validation (et le panneau « Règles d'accès » le dit).
import { h } from '../../../kit/js/dom.js';
import { matchingRows, itemText, EFFECT_WORD } from '../../acl/simulate/rules-applied.js';
import { personaLabel, viewFor, lockedEffects } from '../../app/state/persona.js';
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

// Une condition dite avec des mots, pour le détail : « Type_projet n'est ni « Projet » ni « prolongation » » plutôt que « Type_projet ≠ « Projet », « prolongation » ».
const NOT_TWICE = /(\S+) est différent de (« [^»]+ ») et \1 est différent de (« [^»]+ »)/;
const NOT_MORE = /(\S+) n'est ni (.+?) et \1 est différent de (« [^»]+ »)/;
export function plainSentence(text) {
  let out = String(text).replace(NOT_TWICE, "$1 n'est ni $2 ni $3");
  for (let previous = ''; previous !== out; ) {
    previous = out;
    out = out.replace(NOT_MORE, "$1 n'est ni $2 ni $3");
  }
  return out;
}

// Ce que dit une ligne du détail : « Cachées quand Type_projet n'est ni « Projet » ni « prolongation » » pour des lignes visées par une condition, la phrase de la règle sinon.
export function detailText(item) {
  const rowsByCondition = item.scope === 'rows' && !item.rowId && EFFECT_WORD[item.effect];
  if (!rowsByCondition) return itemText(item);
  const word = EFFECT_WORD[item.effect];
  return `${word[0].toUpperCase()}${word.slice(1)} quand ${plainSentence(item.conditionText || item.condition)}`;
}

// Ce que dit une pastille, en une ligne : « Cachées : Type_projet ≠ « Projet », « prolongation » » pour des lignes, la phrase de la règle sinon (le détail est dans l'info-bulle).
export function chipText(item) {
  const rowsByCondition = item.scope === 'rows' && !item.rowId && EFFECT_WORD[item.effect];
  if (!rowsByCondition) return itemText(item);
  const word = EFFECT_WORD[item.effect];
  return `${word[0].toUpperCase()}${word.slice(1)} : ${shortSentence(item.conditionText || item.condition)}`;
}

// Ce que devient une règle quand on la rétablit, et qui elle vise : retirer une règle du document vaut pour tous ceux qu'elle vise, pas seulement pour le type regardé.
const source = item => {
  const who = item.who ? ` (elle vise ${item.who})` : '';
  if (item.docWide) return `La règle sur tout le document reste : cette table seule reprend ses droits${who}.`;
  if (item.choiceId || item.rawId) return `Ce choix du brouillon sera retiré${who}.`;
  return `Cette règle du document sera retirée à la validation${who}.`;
};

// Pour qui valent des règles, en une phrase : « Pour les éditeurs du groupe « RH » » ; une formule écrite à la main peut ne pas se lire.
const UNREADABLE_WHO = "Permissions+ ne sait pas dire en mots à qui s'adresse cette règle : sa formule se lit dans « Règles d'accès ».";
const audienceTitle = who => (who ? `Pour ${who}` : 'Pour qui : voir la formule de la règle');

// Les éléments rangés par public (ceux d'une même règle ou de règles qui visent les mêmes personnes ensemble), dans l'ordre où ils paraissent : [{ who, items }].
export function groupByAudience(items) {
  const groups = new Map();
  for (const item of items) {
    const who = item.who || '';
    if (!groups.has(who)) groups.set(who, []);
    groups.get(who).push(item);
  }
  return [...groups].map(([who, list]) => ({ who, items: list }));
}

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

// Le résumé d'une table en une ligne : « 179 lignes cachées par 2 règles · 1 colonne cachée · 1 autre limite ». Le nombre de lignes manque quand les lignes ne sont pas lues (« Données » décochée).
function summaryText(items, rows, user, partial) {
  const hiddenRows = items.filter(i => i.scope === 'rows' && i.effect === 'hide');
  const hiddenCols = items.filter(i => i.scope === 'column' && i.effect === 'hide');
  const others = items.length - hiddenRows.length - hiddenCols.length;
  const parts = [];
  if (hiddenRows.length) {
    const ids = new Set();
    let known = Boolean(rows);
    for (const item of hiddenRows) {
      if (item.rowId) ids.add(item.rowId);
      else {
        const found = known ? matchingRows(item.condition, rows, user) : null;
        if (found) found.forEach(id => ids.add(id));
        else known = false;
      }
    }
    const by = ` par ${plural(hiddenRows.length, 'règle', 'règles')}`;
    // Une table plus longue que ce que le widget lit : les lignes comptées sont celles des premières seulement, le vrai nombre est au moins celui-là.
    const counted =
      partial && ids.size
        ? `au moins ${plural(ids.size, 'ligne cachée', 'lignes cachées')}`
        : plural(ids.size, 'ligne cachée', 'lignes cachées');
    parts.push(known ? `${counted}${by}` : `Lignes cachées${by}`);
  }
  if (hiddenCols.length) parts.push(plural(hiddenCols.length, 'colonne cachée', 'colonnes cachées'));
  if (others) parts.push(plural(others, 'autre limite', 'autres limites'));
  return parts.join(' · ');
}

// Une ligne du détail : l'icône de la règle, sa phrase, ses lignes comptées (quand on les lit) et « Rétablir », qui n'apparaît qu'au survol ou au clavier.
function limitLine(store, table, item, rows, user) {
  const n = rows && item.scope === 'rows' && !item.rowId ? (matchingRows(item.condition, rows, user) || []).length : null;
  const text = chipText(item) === itemText(item) ? itemText(item) : detailText(item);
  return h(
    'li',
    { class: `hrow ${item.effect === 'hide' ? 'hd' : ''} ${isOnly(item.effect) ? 'only' : ''} ${item.choiceId ? '' : 'is-existing'}` },
    h('span', { class: 'ico' }, icon(GLYPH[item.effect], isOnly(item.effect) ? { tick: true, size: 14 } : { slash: true, size: 14 })),
    h('span', { class: 'hct', title: item.choiceId ? null : 'Règle déjà dans le document' }, text),
    h('span', { class: 'hn' }, n !== null ? plural(n, 'ligne', 'lignes') : ''),
    h(
      'button',
      {
        type: 'button',
        class: 'hrest',
        title: `Rétablir : ${itemText(item)}. ${source(item)}`,
        'aria-label': `Rétablir : ${itemText(item)}`,
        dataset: { restore: [table.tableId, item.scope, item.colId || item.rowId || 'cond', item.effect].join('|') },
        on: { click: () => store.restoreItem(item) },
      },
      icon('restore', { size: 12 }),
      h('span', { class: 'rt' }, 'Rétablir'),
    ),
  );
}

// Un public et les règles qui le visent : « Pour les éditeurs du groupe « RH » », puis une ligne par règle.
function audienceBlock(store, table, { who, items }, rows, user) {
  const title = audienceTitle(who);
  return h(
    'li',
    { class: 'hgroup' },
    h('p', { class: 'hwho', title: who ? null : UNREADABLE_WHO }, title),
    h(
      'ul',
      { class: 'hgl', 'aria-label': title },
      items.map(item => limitLine(store, table, item, rows, user)),
    ),
  );
}

// Le bandeau du bas d'une table, sur une ligne : ce qui est caché ou limité en un résumé, « Tout rétablir » à côté, le détail (une phrase par règle, qu'un clic rétablit) au dépliage.
export function renderStrip(store, sim, table) {
  const items = (sim.applied.get(table.tableId) || { items: [] }).items;
  if (!items.length) return null;
  const rows = store.state.rows.has(table.tableId) ? store.rowsOf(table.tableId) : null;
  const user = rows ? store.userOf() : null;
  const help = store.state.widgetHelp;
  const id = `${table.tableId}:limites`;
  const who = viewFor(store.state.persona, store.people());
  const whoFull = personaLabel(store.state.persona, store.people());
  const open = help.has(id);
  return h(
    'div',
    { class: `hbar ${open ? 'is-open' : ''}`, role: 'group', 'aria-label': 'Éléments cachés ou limités' },
    h(
      'button',
      {
        type: 'button',
        class: 'hsumbtn',
        'aria-expanded': String(open),
        title: `Limité pour ${whoFull} : ${items.map(detailText).join(' · ')}. Cliquer pour voir le détail et rétablir règle par règle.`,
        on: { click: () => store.toggleHelp(id) },
      },
      h('span', { class: 'hl' }, icon('eye', { slash: true, size: 13 }), h('span', { class: 'hlt' }, `Limité pour ${who}`)),
      h('span', { class: 'hsum' }, summaryText(items, rows, user, store.state.rowTotals.has(table.tableId))),
      icon('chevron', { size: 12 }),
    ),
    h(
      'button',
      {
        type: 'button',
        class: 'btn link hall',
        title: `Rétablir ${items.length > 1 ? 'toutes les règles ci-dessus' : 'cette règle'}`,
        on: { click: () => store.restoreItems(items) },
      },
      items.length > 1 ? 'Tout rétablir' : 'Rétablir',
    ),
    open
      ? h(
          'ul',
          { class: 'hlist' },
          groupByAudience(items).map(group => audienceBlock(store, table, group, rows, user)),
        )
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
