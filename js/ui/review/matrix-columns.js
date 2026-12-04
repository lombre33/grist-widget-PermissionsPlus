// Choisir et ranger les colonnes de « Qui voit quoi » (la logique est dans js/app/state/matrix-columns.js) : le menu « Colonnes » (une case et deux flèches par type d'utilisateur,
// donc tout se fait au clavier) et le glisser-déposer des en-têtes de la grille (pour déplacer une colonne à côté d'une autre, à la souris).
import { h } from '../../../kit/js/dom.js';
import { icon } from '../parts/icons.js';

const WORDS = {
  summary: "Choisir les types d'utilisateurs à comparer et leur ordre",
  group: 'Colonnes de la grille',
  reset: 'Tout remettre',
  last: 'Au moins une colonne reste affichée',
  lastWhy: 'Au moins une colonne reste affichée : cochez-en une autre avant de retirer celle-ci.',
};

// Ce que dit l'infobulle d'un en-tête, après son nom.
export const DRAG_HINT = 'Glisser pour déplacer cette colonne';

// Une ligne du menu : la case (cocher = montrer la colonne) puis « vers la gauche » et « vers la droite ». Les flèches du bout ne sont pas désactivées (le focus s'y perdrait) : elles disent juste qu'elles n'ont rien à faire.
function pickRow(store, column, { index, count, onlyOne }) {
  const arrow = (name, by, label) => {
    const edge = by < 0 ? index === 0 : index === count - 1;
    const said = edge ? `${label} : déjà ${by < 0 ? 'la première' : 'la dernière'} colonne` : label;
    return h(
      'button',
      {
        type: 'button',
        class: 'mx-mv',
        'aria-label': `${said} : ${column.label}`,
        'aria-disabled': edge ? 'true' : null,
        title: said,
        dataset: { mx: `${name}:${column.id}` },
        on: { click: () => (edge ? null : store.moveMatrixColumn(column.id, { by })) },
      },
      icon(name === 'up' ? 'chevron' : 'down', { size: 14 }),
    );
  };
  const locked = column.on && onlyOne;
  return h(
    'li',
    { class: 'mx-pick-row', dataset: { col: column.id } },
    h(
      'label',
      { class: 'mx-pick-name', title: locked ? WORDS.last : null },
      h('input', {
        type: 'checkbox',
        checked: column.on,
        'aria-disabled': locked ? 'true' : null,
        dataset: { mx: `on:${column.id}` },
        on: {
          change: e => {
            // La dernière colonne ne se retire pas : on le dit au lieu de la laisser cochée sans réponse.
            if (locked && !e.target.checked) {
              e.target.checked = true;
              store.set({ notice: { kind: 'warn', text: WORDS.lastWhy } });
              return;
            }
            store.setMatrixColumn(column.id, e.target.checked);
          },
        },
      }),
      h('span', {}, column.label),
    ),
    arrow('up', -1, 'Placer avant (à gauche)'),
    arrow('down', 1, 'Placer après (à droite)'),
  );
}

// Le menu « Colonnes » : `matrix.columns` donne toutes les colonnes possibles, dans l'ordre rangé, cochées ou non.
export function columnsMenu(store, matrix) {
  const { columns } = matrix;
  const shown = columns.filter(c => c.on).length;
  const arranged = shown < columns.length || store.state.matrixOrder.length > 0;
  return h(
    'details',
    { class: 'imp-export mx-cols', id: 'pp-matrix-cols', open: store.state.matrixColumnsOpen },
    h(
      'summary',
      {
        class: 'btn',
        id: 'pp-matrix-cols-toggle',
        title: WORDS.summary,
        // Le menu s'ouvre et se ferme par l'état du widget, pas par le <details> : un redessin ne le referme jamais, et Échap ou un clic ailleurs sait s'il est ouvert.
        on: {
          click: e => {
            e.preventDefault();
            store.set({ matrixColumnsOpen: !store.state.matrixColumnsOpen });
          },
        },
      },
      icon('columns', { size: 14 }),
      'Colonnes',
      shown < columns.length ? h('small', { class: 'soft' }, `${shown} sur ${columns.length}`) : null,
    ),
    h(
      'div',
      { class: 'menu mx-pick', role: 'group', 'aria-label': WORDS.group },
      h(
        'ul',
        { class: 'mx-pick-list' },
        columns.map((column, index) => pickRow(store, column, { index, count: columns.length, onlyOne: shown === 1 })),
      ),
      arranged
        ? h(
            'button',
            { type: 'button', class: 'lk', id: 'pp-matrix-cols-reset', on: { click: () => store.resetMatrixColumns() } },
            WORDS.reset,
          )
        : null,
    ),
  );
}

// Le glisser-déposer d'un en-tête : à lâcher sur la moitié gauche d'un autre en-tête pour passer avant lui, sur la moitié droite pour passer après. Les repères du trajet
// (classes `drop-before` / `drop-after`) se posent sur le DOM sans redessiner : un redessin en plein glisser l'interromprait ; le seul redessin est celui du dépôt.
let dragged = null;
const MARKS = ['is-dragging', 'drop-before', 'drop-after'];
const clearMarks = th =>
  th
    .closest('table')
    ?.querySelectorAll('th')
    .forEach(el => el.classList.remove(...MARKS));
const sideOf = (e, th) => {
  const box = th.getBoundingClientRect();
  return e.clientX > box.left + box.width / 2;
};

export function headerDrag(store, subject) {
  return {
    draggable: 'true',
    on: {
      dragstart: e => {
        dragged = subject.id;
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', subject.id);
        e.currentTarget.classList.add('is-dragging');
      },
      dragover: e => {
        if (!dragged || dragged === subject.id) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        const th = e.currentTarget;
        const after = sideOf(e, th);
        th.classList.toggle('drop-after', after);
        th.classList.toggle('drop-before', !after);
      },
      dragleave: e => e.currentTarget.classList.remove('drop-before', 'drop-after'),
      drop: e => {
        if (!dragged || dragged === subject.id) return;
        e.preventDefault();
        const id = dragged;
        dragged = null;
        clearMarks(e.currentTarget);
        store.moveMatrixColumn(id, { near: subject.id, after: sideOf(e, e.currentTarget) });
      },
      dragend: e => {
        dragged = null;
        clearMarks(e.currentTarget);
      },
    },
  };
}
