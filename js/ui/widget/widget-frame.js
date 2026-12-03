// Un widget personnalisé tel que Grist le place dans la page : un cadre qui porte le widget (son adresse, son niveau d'accès), ce qu'il reçoit du document pour le type
// d'utilisateur regardé (les colonnes et les lignes de sa table que cette personne peut lire, pas une de plus), et, sur un geste (« Exécuter ce widget »), le widget lui-même
// dans un cadre isolé (widget-host.js). Décision d'Antoine du 29/11/2026 : les widgets s'exécutent pour qu'on les teste avec les règles de chaque type d'utilisateur ; c'est une
// exception, dite dans GFS-ETAT.md, à la consigne « aucun code chargé depuis une adresse lue dans le document ».
import { h } from '../../../kit/js/dom.js';
import { plural } from '../../acl/words/wording.js';
import { icon } from '../parts/icons.js';
import { renderGrid } from '../stage/grid.js';
import { runnableUrl, widgetKey } from './widget-host.js';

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

// « Exécuter ce widget », ou « Arrêter » quand il tourne.
function runButton(store, key, running, url) {
  if (running)
    return h('button', { type: 'button', class: 'btn', id: 'pp-widget-stop', on: { click: () => store.stopWidget(key) } }, 'Arrêter');
  return h(
    'button',
    {
      type: 'button',
      class: 'btn primary',
      id: 'pp-widget-run',
      disabled: !url,
      title: url
        ? `Charge ${url} dans un cadre isolé, avec les données que cette personne lit`
        : 'Seules les adresses en https sont exécutées',
      on: { click: () => store.runWidget(key) },
    },
    'Exécuter ce widget',
  );
}

// Une seule ligne dit ce que le widget reçoit : « Reçoit 80 colonnes · 3 fermées » (les fermées à cette personne, ce qui pose question, sont dites d'abord). La liste des colonnes,
// celles que cette personne ne lit pas en premier et barrées, s'ouvre d'un clic ; les phrases entières sont derrière le « ? ».
function receivesLine(store, key, access, view, cols) {
  if (access === 'none') return h('span', { class: 'muted' }, 'Ne reçoit aucune donnée');
  if (view.hidden) return h('span', { class: 'muted' }, 'Table cachée : ne reçoit rien');
  if (!cols.length) return [h('span', { class: 'muted' }, 'Reçoit'), h('em', {}, 'aucune colonne')];
  const closed = cols.filter(c => view.hiddenColumns.includes(c.colId));
  const open = cols.filter(c => !view.hiddenColumns.includes(c.colId));
  const chip = c =>
    closed.includes(c)
      ? h('s', { class: 'chipc gone', title: 'Cachée pour cette personne : le widget ne la reçoit pas' }, c.label)
      : h('span', { class: 'chipc' }, c.label);
  const help = store.state.widgetHelp;
  const id = `${key}:colonnes`;
  return h(
    'details',
    {
      class: 'wfcols',
      open: help.has(id),
      on: {
        toggle: e => {
          if (e.target.open) help.add(id);
          else help.delete(id);
        },
      },
    },
    h(
      'summary',
      { title: 'Voir les colonnes que le widget reçoit', dataset: { closed: String(closed.length) } },
      h('span', { class: 'muted' }, 'Reçoit '),
      h('b', {}, plural(open.length, 'colonne', 'colonnes')),
      closed.length
        ? [
            ' · ',
            h(
              'span',
              { class: 'wfx', title: `Fermées à cette personne, le widget ne les reçoit pas : ${closed.map(c => c.label).join(', ')}` },
              plural(closed.length, 'fermée', 'fermées'),
            ),
          ]
        : null,
    ),
    h('p', { class: 'wfc' }, [...closed, ...open].map(chip)),
  );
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

// Le cadre où le widget s'exécute et, dessous, les écritures qu'il a tentées (jugées, jamais écrites).
function runningParts(run, key, def) {
  if (!run || !run.running) return [];
  const slot = h('div', {
    class: 'wfslot',
    dataset: { wkey: key },
    role: 'region',
    'aria-label': `Widget personnalisé : ${hostOf(def.url)}`,
  });
  if (!run.writes || !run.writes.length) return [slot];
  return [
    slot,
    h(
      'div',
      { class: 'wfw' },
      h('p', { class: 'wfc' }, h('b', {}, 'Écritures tentées'), ' (jugées, jamais écrites)'),
      h(
        'ul',
        {},
        run.writes.map(w => h('li', { class: w.ok ? 'ok' : 'no' }, w.text)),
      ),
    ),
  ];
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
  const mapped = mappedColumns(def, table);
  const details = detailsBox(store, key, { notes, running, url, def });
  const showsData = access !== 'none' && level === 'data' && cols.some(c => !view.hiddenColumns.includes(c.colId)) && !view.hidden;
  return h(
    'div',
    { class: 'wfr' },
    h(
      'div',
      { class: 'wfh' },
      icon('page', { size: 14 }),
      h('span', { class: 'wfu', title: def.url || 'Aucune adresse' }, def.url ? hostOf(def.url) : 'Widget non configuré'),
      h('span', { class: `wfa t-${ACCESS[access].tone}`, title: ACCESS[access].says }, ACCESS[access].label),
      runButton(store, key, running, url),
    ),
    access === 'none' || level === 'tables' ? details : h('div', { class: 'wfl' }, receivesLine(store, key, access, view, cols), details),
    runNotes(run).map(n => h('p', { class: `fnote ${n.kind}` }, n.text)),
    url ? null : h('p', { class: 'fnote muted' }, "Il n'a pas d'adresse en https : non exécutable ici."),
    runningParts(run, key, def),
    mapped.length ? mappingLine(mapped, view) : null,
    showsData ? renderGrid(store, sim, table, view, { columns: cols, showData: true }) : null,
  );
}
