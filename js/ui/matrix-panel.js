// « Qui voit quoi » : tous les types d'utilisateurs d'un coup d'œil. Un volet à droite du faux Grist avec une grille (une ligne par table, par page, puis la structure ; une colonne
// par type d'utilisateur, et par personne si on le demande) calculée avec les règles du document et le brouillon. Une case se touche : le détail s'écrit dessous, avec le geste
// « Voir comme ce type », qui ramène au faux Grist. L'export copie la grille (tabulations pour un tableur, ou Markdown).
import { h } from '../../kit/js/dom.js';
import { icon } from './icons.js';
import { copyText } from './clipboard.js';
import { matrixMarkdown, matrixRows, toTsv } from '../app/impact-report.js';

const TONE_ICON = { none: ['eye', true], read: ['eye', false], edit: ['pencil', false] };
const today = () => new Date().toISOString().slice(0, 10);

const chip = (tone, label) => {
  const [glyph, slash] = TONE_ICON[tone] || TONE_ICON.read;
  return h('span', { class: `imp-chip tone-${tone}` }, icon(glyph, { size: 12, slash }), label);
};

// Ce que dit une case, pour les lecteurs d'écran : « Éditeurs, Projets : Modifie en partie (1 colonne masquée) ».
const sayCell = (subject, where, cell) => `${subject.label}, ${where} : ${cell.label}${cell.sub ? ` (${cell.sub})` : ''}`;

function cellButton(store, matrix, { subject, where, key, tone, label, sub, target, open }) {
  const picked = store.state.matrixCell;
  const pressed = Boolean(picked) && picked.subject === subject.id && picked.key === key;
  const say = sayCell(subject, where, { label, sub });
  return h(
    'button',
    {
      type: 'button',
      class: `mx-cell${pressed ? ' is-picked' : ''}${subject.public && open ? ' is-public' : ''}`,
      'aria-pressed': String(pressed),
      'aria-label': say,
      title: say,
      dataset: { subject: subject.id, cell: `${subject.id}~${key}` }, // `cell` : main.js y retrouve le focus après chaque dessin, il doit être unique
      on: { click: () => store.set({ matrixCell: pressed ? null : { subject: subject.id, key, where, target } }) },
    },
    chip(tone, subject.public && open ? `${label} · public` : label),
    sub ? h('small', {}, sub) : null,
  );
}

function headRow(matrix) {
  return h(
    'tr',
    {},
    h('th', { scope: 'col', class: 'mx-what' }, 'Quoi'),
    matrix.subjects.map(s =>
      h(
        'th',
        { scope: 'col', title: s.public ? `${s.label} : le document est public` : s.label, dataset: { subject: s.id } },
        s.label,
        s.public ? h('small', {}, 'lien public') : null,
      ),
    ),
  );
}

const section = (matrix, title) =>
  h('tr', { class: 'mx-sec' }, h('th', { scope: 'colgroup', colspan: String(matrix.subjects.length + 1) }, title));

function tableRow(store, matrix, row, storageTable) {
  return h(
    'tr',
    { dataset: { table: row.tableId } },
    h('th', { scope: 'row', class: 'mx-what' }, row.tableId, row.tableId === storageTable ? h('small', {}, 'table technique') : null),
    row.cells.map((cell, i) =>
      h(
        'td',
        {},
        cellButton(store, matrix, {
          subject: matrix.subjects[i],
          where: `table « ${row.tableId} »`,
          key: `t|${row.tableId}`,
          tone: cell.tone,
          label: cell.label,
          sub: cell.sub,
          target: { kind: 'table', tableId: row.tableId },
          open: !cell.hidden,
        }),
      ),
    ),
  );
}

function pageRow(store, matrix, page) {
  return h(
    'tr',
    { dataset: { page: String(page.viewId) } },
    h('th', { scope: 'row', class: 'mx-what' }, page.name),
    page.cells.map((cell, i) =>
      h(
        'td',
        {},
        cellButton(store, matrix, {
          subject: matrix.subjects[i],
          where: `page « ${page.name} »`,
          key: `p|${page.viewId}`,
          tone: cell.visible ? 'read' : 'none',
          label: cell.visible ? 'Visible' : 'Cachée',
          sub: cell.visible ? '' : `car « ${cell.because} » est fermée`,
          target: { kind: 'page', viewId: page.viewId },
          open: cell.visible,
        }),
      ),
    ),
  );
}

function structureRow(store, matrix) {
  return h(
    'tr',
    { dataset: { structure: 'true' } },
    h('th', { scope: 'row', class: 'mx-what' }, 'Structure du document'),
    matrix.structure.map((cell, i) =>
      h(
        'td',
        {},
        cellButton(store, matrix, {
          subject: matrix.subjects[i],
          where: 'structure du document',
          key: 's',
          tone: cell.tone,
          label: cell.label,
          sub: '',
          target: null,
          open: false,
        }),
      ),
    ),
  );
}

// Le détail de la case touchée : qui, où, ce que la personne obtient, et le geste qui ramène au faux Grist vu par ce type.
function detail(store, matrix) {
  const picked = store.state.matrixCell;
  const index = picked ? matrix.subjects.findIndex(s => s.id === picked.subject) : -1;
  if (index < 0) return h('p', { class: 'fnote muted', id: 'pp-matrix-hint' }, 'Touchez une case pour lire ce que cette personne obtient.');
  const subject = matrix.subjects[index];
  let lines = [];
  let head = '';
  if (picked.key.startsWith('t|')) {
    const cell = matrix.tables.find(t => `t|${t.tableId}` === picked.key).cells[index];
    head = `${cell.label}${cell.sub ? ` (${cell.sub})` : ''}`;
    lines = cell.detail;
  } else if (picked.key.startsWith('p|')) {
    const cell = matrix.pages.find(p => `p|${p.viewId}` === picked.key).cells[index];
    head = cell.visible ? 'Visible' : 'Cachée';
    lines = [
      cell.visible
        ? 'Toutes les tables de la page sont lisibles.'
        : `La page disparaît parce que la table « ${cell.because} » est fermée à ce type d'utilisateur.`,
    ];
  } else {
    const cell = matrix.structure[index];
    head = cell.label;
    lines = [
      cell.label === 'Réservée'
        ? 'Ne peut changer ni les tables, ni les colonnes, ni les formules, ni les pages.'
        : cell.label === 'Ouverte'
          ? "Peut changer les tables, les colonnes, les formules et les pages (et donc lire ce qu'on lui cache)."
          : "Dépend d'une condition.",
    ];
  }
  return h(
    'section',
    { class: 'mx-detail', id: 'pp-matrix-detail', 'aria-live': 'polite' },
    h('h4', {}, `${subject.label} · ${picked.where}`),
    h('p', { class: 'mx-head' }, head),
    h(
      'ul',
      {},
      lines.map(l => h('li', {}, l)),
    ),
    h(
      'button',
      {
        type: 'button',
        class: 'btn',
        id: 'pp-matrix-see',
        title: "Ferme la grille et montre le faux Grist tel que ce type d'utilisateur le voit.",
        on: {
          click: () =>
            store.set({
              persona: { ...subject.persona },
              matrixOpen: false,
              matrixCell: null,
              selected: picked.target || store.state.selected,
              cell: null,
              pin: null,
            }),
        },
      },
      icon('eye', { size: 14 }),
      'Voir comme ce type',
    ),
  );
}

function exportMenu(store, matrix) {
  const run = format => async () => {
    const text = format === 'md' ? matrixMarkdown(matrix, { date: today() }) : toTsv(matrixRows(matrix));
    const ok = await copyText(text);
    store.set({
      notice: ok
        ? { kind: 'good', text: format === 'md' ? 'Grille copiée en Markdown.' : 'Grille copiée : collez-la dans un tableur.' }
        : { kind: 'warn', text: "Grist n'a pas permis de copier : copiez la grille à la main." },
    });
  };
  return h(
    'details',
    { class: 'imp-export', id: 'pp-matrix-export' },
    h(
      'summary',
      { class: 'btn', title: 'Garder cette grille : copier en texte pour un tableur, ou en Markdown' },
      icon('copy', { size: 14 }),
      'Exporter',
    ),
    h(
      'div',
      { class: 'menu', role: 'group', 'aria-label': 'Exporter la grille' },
      h(
        'button',
        {
          type: 'button',
          id: 'pp-matrix-copy-tsv',
          title: 'Une ligne par table, par page, séparée par des tabulations',
          on: { click: run('tsv') },
        },
        'Copier pour un tableur',
      ),
      h(
        'button',
        { type: 'button', id: 'pp-matrix-copy-md', title: 'Un tableau Markdown, à garder avec les décisions', on: { click: run('md') } },
        'Copier en Markdown',
      ),
    ),
  );
}

// `matrix` : store.matrix() ; `storageTable` : la table technique de Permissions+ (marquée).
export function renderMatrixPanel(store, { matrix, storageTable }) {
  const { state } = store;
  const people = store.people();
  const types = matrix.subjects.filter(s => s.group !== 'person').length;
  const counts = `${types} type${types > 1 ? 's' : ''} d'utilisateurs${matrix.peopleShown ? ` · ${matrix.peopleShown} personne${matrix.peopleShown > 1 ? 's' : ''}` : ''} · ${matrix.tables.length} table${matrix.tables.length > 1 ? 's' : ''} · ${matrix.pages.length} page${matrix.pages.length > 1 ? 's' : ''}`;
  return h(
    'section',
    { class: 'spanel matrixp', id: 'pp-matrix', 'aria-label': 'Qui voit quoi' },
    h(
      'div',
      { class: 'uph' },
      h(
        'h3',
        { title: "Ce que chaque type d'utilisateur obtient de chaque table, avec les règles du document et le brouillon" },
        'Qui voit quoi',
      ),
      exportMenu(store, matrix),
      h(
        'button',
        { type: 'button', class: 'lk', id: 'pp-matrix-close', on: { click: () => store.set({ matrixOpen: false, matrixCell: null }) } },
        'Fermer',
      ),
    ),
    h('p', { class: 'imp-sub' }, `${counts}${store.isDirty() ? ' · avec le brouillon' : ''}`),
    matrix.failed ? h('p', { class: 'fnote warn', role: 'alert' }, `La grille n'a pas pu être calculée (${matrix.failed}).`) : null,
    people && people.rows.length
      ? h(
          'label',
          { class: 'mx-opt' },
          h('input', {
            type: 'checkbox',
            id: 'pp-matrix-people',
            checked: state.matrixPeople,
            on: { change: e => store.set({ matrixPeople: e.target.checked, matrixCell: null }) },
          }),
          h('span', {}, 'Avec les personnes'),
          matrix.peopleShown && matrix.peopleTotal > matrix.peopleShown
            ? h('small', { class: 'soft' }, `les ${matrix.peopleShown} premières sur ${matrix.peopleTotal}`)
            : null,
        )
      : null,
    h(
      'div',
      {
        class: 'mx-wrap',
        role: 'region',
        'aria-label': "Grille : une ligne par table et par page, une colonne par type d'utilisateur",
        tabindex: 0,
      },
      h(
        'table',
        { class: 'mx' },
        h('thead', {}, headRow(matrix)),
        h(
          'tbody',
          {},
          section(matrix, 'Tables'),
          matrix.tables.map(row => tableRow(store, matrix, row, storageTable)),
          matrix.pages.length ? [section(matrix, 'Pages'), matrix.pages.map(page => pageRow(store, matrix, page))] : null,
          section(matrix, 'Structure'),
          structureRow(store, matrix),
        ),
      ),
    ),
    matrix.tables.some(t => t.cells.some(c => c.sub === 'selon les lignes')) && !matrix.rowsCounted
      ? h(
          'p',
          { class: 'fnote muted', id: 'pp-matrix-rows' },
          'Un accès dépend des lignes. ',
          h(
            'button',
            { type: 'button', class: 'lk', id: 'pp-matrix-count', disabled: state.loading, on: { click: () => store.countRows() } },
            state.loading ? 'Lecture…' : 'Compter les lignes',
          ),
        )
      : null,
    detail(store, matrix),
  );
}
