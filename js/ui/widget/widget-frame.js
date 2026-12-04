// Un widget personnalisé tel que Grist le place dans la page : un cadre qui porte le widget (son adresse, son niveau d'accès), ce qu'il reçoit du document pour le type
// d'utilisateur regardé (les colonnes et les lignes de sa table que cette personne peut lire, pas une de plus), et, sur un geste (« Exécuter ce widget »), le widget lui-même
// dans un cadre isolé (widget-host.js). Décision du porteur du projet du 29/11/2026 : les widgets s'exécutent pour qu'on les teste avec les règles de chaque type d'utilisateur ; c'est une
// exception, dite dans GFS-ETAT.md, à la consigne « aucun code chargé depuis une adresse lue dans le document ».
import { h } from '../../../kit/js/dom.js';
import { plural } from '../../acl/words/wording.js';
import { icon } from '../parts/icons.js';
import { renderGrid } from '../stage/grid.js';
import { runnableUrl, widgetKey } from './widget-host.js';
import { receivedTables } from './widget-data.js';
import { stopButton, widgetPane, writesList } from './widget-pane.js';

// Le niveau d'accès demandé : un mot court dans la carte, la phrase entière dans l'infobulle.
export const ACCESS = {
  none: { label: 'Aucun accès', says: 'Aucun accès aux données du document', tone: 'muted' },
  'read table': { label: 'Lit la table', says: 'Lit la table de sa vue', tone: 'accent' },
  full: { label: 'Accès complet', says: 'Accès complet au document : lit toutes les tables que la personne lit', tone: 'danger' },
};
const accessOf = def => (ACCESS[def.access] ? def.access : 'none');

// Le nom du site du widget, pour le reconnaître sans afficher une adresse entière ; l'adresse complète reste dans l'infobulle (texte seulement).
export function hostOf(url) {
  try {
    return new URL(url).host || url;
  } catch (e) {
    return String(url || 'adresse inconnue');
  }
}

// Les phrases sur ce que le widget reçoit ou peut faire, d'après son niveau d'accès et les droits du type d'utilisateur : [{ kind, text }].
export function widgetNotes({ widget, table, view, user, tables }) {
  const def = widget.customView || { access: 'none' };
  const access = accessOf(def);
  const hidden = view.hiddenColumns;
  const notes = [];
  if (access === 'none')
    return [
      { kind: 'muted', text: "Ce widget ne reçoit aucune donnée du document : les règles d'accès ne changent rien à ce qu'il affiche." },
    ];
  if (view.hidden)
    return [{ kind: 'bad', text: `La table « ${table.tableId} » est cachée pour cette personne : le widget ne reçoit rien.` }];
  const shown = (widget.fields.length ? widget.fields : table.columns.map(c => c.colId)).filter(c => !hidden.includes(c));
  notes.push({
    kind: 'good',
    text: `Il reçoit les lignes de « ${table.tableId} » que cette personne peut lire, avec ${shown.length} colonne${shown.length > 1 ? 's' : ''}${hidden.length ? ` ; ne lui parviennent pas : ${hidden.join(', ')}` : ''}.`,
  });
  if (access === 'read table') return notes;
  const others = tables.filter(t => t !== table.tableId);
  notes.push({
    kind: 'warn',
    text: `Accès complet : il peut aussi lire les autres tables que cette personne lit${others.length ? ` (${others.join(', ')})` : ''}, et écrire là où ses droits l'autorisent : il agit avec les droits de la personne qui l'ouvre.`,
  });
  if (user && user.Access === 'owners')
    notes.push({
      kind: 'bad',
      text: "Ouvert par un propriétaire, un widget à accès complet peut lire et changer les règles d'accès du document.",
    });
  return notes;
}

// Ce que l'exécution dit au fil de l'eau : le widget attend, est prêt, demande plus d'accès que la page ne lui en donne, ou des colonnes pas encore associées.
function runNotes(run) {
  const notes = [];
  if (!run || !run.running) return notes;
  if (run.status === 'refused') notes.push({ kind: 'bad', text: run.reason });
  else if (run.status === 'loading' || run.status === 'starting') notes.push({ kind: 'muted', text: 'Chargement du widget…' });
  else if (run.status === 'silent')
    notes.push({
      kind: 'warn',
      text: "Le widget ne répond pas : son adresse est peut-être injoignable, ou son site refuse de s'afficher dans un cadre. Arrêtez-le, vérifiez l'adresse (info-bulle du nom du widget), puis relancez-le.",
    });
  if (run.blocked)
    notes.push({
      kind: 'warn',
      text: `Il demande l'accès « ${ACCESS[run.asked] ? ACCESS[run.asked].label : run.asked} » mais la page ne lui donne que « ${ACCESS[run.level].label} » : il ne reçoit rien.`,
    });
  if (run.missing && run.missing.length) notes.push({ kind: 'warn', text: `Colonnes à associer : ${run.missing.join(', ')}.` });
  if (run.hiddenTable) notes.push({ kind: 'bad', text: 'Table cachée à cette personne : il ne reçoit rien.' });
  return notes;
}

// Les colonnes que le widget reçoit en principe : celles de ses champs, ou toutes celles de sa table.
const columnsOfWidget = (widget, table) =>
  (widget.fields.length ? widget.fields : table.columns.map(c => c.colId))
    .map(id => table.columns.find(c => c.colId === id))
    .filter(Boolean);

// Les colonnes que le widget a associées à ses emplacements : [{ name, cols }].
function mappedColumns(def, table) {
  if (!def.mapping) return [];
  return Object.entries(def.mapping).map(([name, ref]) => ({
    name,
    cols: []
      .concat(ref)
      .map(r => table.columns.find(c => c.id === r))
      .filter(Boolean),
  }));
}

// Le tableau des colonnes reçues : une colonne par table (celle du widget, puis, avec l'accès complet, les autres tables que la personne lit), une ligne par colonne reçue.
// Les colonnes que cette personne ne lit pas viennent en premier, barrées et en gris : le widget ne les reçoit pas. La boîte défile, l'en-tête reste en haut.
const CLOSED_TITLE = 'Cachée pour cette personne : le widget ne la reçoit pas';

function receivedGrid(tables, id) {
  const head = t =>
    h(
      'th',
      { scope: 'col' },
      h('span', { class: 'wftn' }, t.tableId),
      h('span', { class: 'wftc' }, plural(t.open, 'colonne', 'colonnes'), t.closed ? ` · ${plural(t.closed, 'fermée', 'fermées')}` : ''),
    );
  const cell = c =>
    c
      ? h('td', { class: c.closed ? 'gone' : null, title: c.closed ? CLOSED_TITLE : c.label }, c.closed ? h('s', {}, c.label) : c.label)
      : h('td', { class: 'none' });
  const lines = Math.max(...tables.map(t => t.columns.length));
  return h(
    'div',
    { id, class: 'wft', role: 'region', tabindex: '0', 'aria-label': 'Colonnes que le widget reçoit, par table' },
    h(
      'table',
      {},
      h('thead', {}, h('tr', {}, tables.map(head))),
      h(
        'tbody',
        {},
        Array.from({ length: lines }, (_, i) =>
          h(
            'tr',
            {},
            tables.map(t => cell(t.columns[i])),
          ),
        ),
      ),
    ),
  );
}

// Une seule ligne dit ce que le widget reçoit : « Reçoit 81 colonnes · 3 fermées ⌄ » (les fermées à cette personne, ce qui pose question, sont dites d'abord). Un clic sur la
// ligne (le chevron le dit) déplie ou replie, sous l'en-tête de la carte, le tableau des colonnes par table ; les phrases entières sont derrière le « ? ».
// Rend { line, grid } : la ligne va dans l'en-tête, le tableau (caché tant que la ligne est repliée, sans que la page se redessine) dessous.
function receivesLine(store, key, access, view, tables) {
  const plain = line => ({ line, grid: null });
  if (access === 'none') return plain(h('span', { class: 'muted' }, 'Ne reçoit aucune donnée'));
  if (view.hidden) return plain(h('span', { class: 'muted' }, 'Table cachée : ne reçoit rien'));
  const open = tables.reduce((n, t) => n + t.open, 0);
  const closed = tables.reduce((n, t) => n + t.closed, 0);
  if (!open && !closed) return plain([h('span', { class: 'muted' }, 'Reçoit'), h('em', {}, 'aucune colonne')]);
  const help = store.state.widgetHelp;
  const id = `${key}:colonnes`;
  const gridId = `wft-${String(key).replace(/[^\w-]/g, '_')}`;
  const grid = receivedGrid(tables, gridId);
  grid.hidden = !help.has(id);
  const closedNames = tables.flatMap(t => t.columns.filter(c => c.closed).map(c => c.label));
  const button = h(
    'button',
    {
      type: 'button',
      class: 'wfcols',
      'aria-expanded': String(help.has(id)),
      'aria-controls': gridId,
      title: `Voir les colonnes que le widget reçoit, par table : ${tables.map(t => t.tableId).join(', ')}`,
      dataset: { closed: String(closed) },
      on: {
        click: () => {
          if (help.has(id)) help.delete(id);
          else help.add(id);
          grid.hidden = !help.has(id);
          button.setAttribute('aria-expanded', String(help.has(id)));
        },
      },
    },
    h('span', { class: 'muted' }, 'Reçoit '),
    h('b', {}, plural(open, 'colonne', 'colonnes')),
    tables.length > 1 ? ` de ${plural(tables.length, 'table', 'tables')}` : null,
    closed
      ? [
          ' · ',
          h(
            'span',
            { class: 'wfx', title: `Fermées à cette personne, le widget ne les reçoit pas : ${closedNames.join(', ')}` },
            plural(closed, 'fermée', 'fermées'),
          ),
        ]
      : null,
    h('span', { class: 'chev' }, icon('chevron', { size: 14 })),
  );
  return { line: button, grid };
}

// Le « ? » : les phrases sur ce que le widget reçoit et peut faire, et sur son exécution.
function detailsBox(store, key, { notes, running, url, def }) {
  const help = store.state.widgetHelp;
  const execution = running
    ? "Cadre isolé : les écritures du widget sont jugées par les règles et jamais écrites dans le document ; aucun jeton d'accès ne lui est donné."
    : url
      ? `Pas exécuté tant que vous ne cliquez pas : il serait chargé depuis ${hostOf(def.url)} dans un cadre isolé.`
      : 'Non exécutable ici : seules les adresses en https le sont.';
  return h(
    'details',
    {
      class: 'wfd',
      open: help.has(key),
      on: {
        toggle: e => {
          if (e.target.open) help.add(key);
          else help.delete(key);
        },
      },
    },
    h('summary', { title: 'Ce que le widget reçoit et peut faire', 'aria-label': 'Détails sur ce widget' }, '?'),
    h(
      'div',
      { class: 'wfn' },
      notes.map(n => h('p', { class: `fnote ${n.kind}` }, n.text)),
      h('p', { class: 'fnote muted' }, execution),
    ),
  );
}

// Les colonnes associées, avec celles que cette personne ne lit pas barrées.
const mappingLine = (mapped, view) =>
  h(
    'p',
    { class: 'wfm' },
    'Colonnes associées : ',
    mapped.map((m, i) => [
      i ? ' · ' : '',
      h('b', {}, m.name),
      ' → ',
      m.cols.length
        ? m.cols.map(c =>
            view.hiddenColumns.includes(c.colId)
              ? h('s', { title: 'Cachée pour cette personne : le widget ne la reçoit pas' }, c.label)
              : c.label,
          )
        : 'non associée',
    ]),
  );

export function renderCustomWidget(store, sim, widget, table, view, level) {
  const def = widget.customView || { url: '', access: 'none' };
  const access = accessOf(def);
  const key = widgetKey(widget);
  const run = store.state.widgetRuns.get(key);
  const running = Boolean(run && run.running);
  const url = runnableUrl(def.url);
  const readable = [...store.state.schema.tables.keys()].filter(
    t => sim.tables.get(t) && !sim.tables.get(t).hidden && !store.state.schema.tables.get(t).summary,
  );
  const notes = widgetNotes({ widget, table, view, user: sim.user, tables: readable });
  const cols = columnsOfWidget(widget, table);
  const tables = receivedTables({ schema: store.state.schema, sim, tableId: table.tableId, columns: cols, access });
  const mapped = mappedColumns(def, table);
  const details = detailsBox(store, key, { notes, running, url, def });
  const received = access === 'none' || level === 'tables' ? null : receivesLine(store, key, access, view, tables);
  const showsData = access !== 'none' && level === 'data' && cols.some(c => !view.hiddenColumns.includes(c.colId)) && !view.hidden;
  return h(
    'div',
    { class: 'wfr' },
    widgetPane(store, { key, def, run, url, host: def.url ? hostOf(def.url) : 'Widget non configuré' }),
    h(
      'div',
      { class: 'wfh' },
      h('span', { class: 'wfu', title: def.url || 'Aucune adresse' }, def.url ? hostOf(def.url) : 'Widget non configuré'),
      h('span', { class: `wfa t-${ACCESS[access].tone}`, title: ACCESS[access].says }, ACCESS[access].label),
      received ? [received.line, details] : details,
      running ? stopButton(store, key) : null,
    ),
    received ? received.grid : null,
    runNotes(run).map(n => h('p', { class: `fnote ${n.kind}` }, n.text)),
    writesList(run),
    mapped.length ? mappingLine(mapped, view) : null,
    showsData ? renderGrid(store, sim, table, view, { columns: cols, showData: true }) : null,
  );
}
