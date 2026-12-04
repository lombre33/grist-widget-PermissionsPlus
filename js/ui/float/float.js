// La barre flottante des droits : une seule, qui suit ce qu'on survole (nom de table, en-tête de colonne, numéro de ligne, nom d'une table dans
// le volet de gauche) ou ce qu'on touche, clique ou choisit au clavier (Entrée : elle reste ouverte ; Échap : elle se ferme). Un clic sur une case
// l'ouvre sur « toutes les lignes où cette colonne vaut comme ici ». Elle vit hors de l'interface redessinée à chaque changement : on la repeint après.
import { h } from '../../../kit/js/dom.js';
import { decodeCell } from '../../acl/formula/formula-eval.js';
import { floatContent } from './float-content.js';
import { floatPosition, markTarget, MARKS } from './float-place.js';

const HIDE_DELAY = 220;

// Les clés des éléments qui portent la barre : t|Table (titre), t|Table|nav|page (pastille de table sous une page du volet de gauche), c|Table|Col, r|Table|id ; q|Table|Col|id : une case.
export const keyOf = {
  table: t => `t|${t}`,
  nav: (t, viewId) => `t|${t}|nav|${viewId}`,
  column: (t, c) => `c|${t}|${c}`,
  row: (t, id) => `r|${t}|${id}`,
  cell: ({ tableId, colId, rowId }) => `q|${tableId}|${colId}|${rowId}`,
};

// Un élément qui porte la barre flottante : on y arrive au clavier, Entrée la garde ouverte.
export const focusable = (props, key, label) => ({
  ...props,
  tabindex: 0,
  role: 'button',
  'aria-label': label,
  dataset: { ...(props.dataset || {}), fk: key },
});

// Les boutons de la barre qu'on peut activer.
const buttonsOf = toolbar => [...toolbar.querySelectorAll('button:not(:disabled)')];

// L'élément qui porte la barre le plus près de la cible d'un événement. Un bouton marqué `data-own-float` (« Droits de la table ») la commande lui-même : le survol et le focus qui y arrivent
// n'ouvrent rien, sinon la barre resterait ouverte sous le pointeur après son clic de fermeture et le bouton semblerait inutile.
const keyTarget = e => (e.target.closest && !e.target.closest('[data-own-float]') ? e.target.closest('[data-fk]') : null);

// Clic droit sur un nom de table, un en-tête de colonne, un numéro de ligne, une case, la mention d'une table ou le nom d'une page du volet de gauche : la barre des droits
// s'ouvre à la souris, sur cet objet (pour une page : sa première table ; ailleurs dans une table : sur la table). Le menu du navigateur n'apparaît pas ; Échap ou un clic ailleurs referme.
// La clé de l'objet visé par un clic droit : un élément qui porte la barre, une page du volet de gauche (les droits de sa première table), ou la table de la section survolée.
function contextKey(target) {
  const closest = selector => (target.closest ? target.closest(selector) : null);
  const own = closest('[data-fk]');
  if (own) return own.dataset.fk;
  const page = closest('.gnav [data-ctx]');
  if (page) return page.dataset.ctx;
  const section = closest('.wg[data-table]');
  return section ? keyOf.table(section.dataset.table) : null;
}

// La zone où la barre peut se poser : le volet de gauche quand elle vise une table du volet, sinon la scène.
const areaBox = (root, inNav) => {
  const area = root.querySelector(inNav ? '.gnav' : '.stage');
  return area ? area.getBoundingClientRect() : { top: 0, bottom: innerHeight };
};

// L'état de la barre : ce qui est survolé, le clic droit en cours, et ce qu'il faut retenir d'un dessin au suivant.
//   hover : la clé de l'élément survolé ; menu : le clic droit { key, x, y } (la barre s'ouvre alors à la souris, et reste jusqu'à un clic ailleurs ou Échap) ;
//   pointer : la dernière position de la souris (la barre ne se pose pas dessous) ; intoBar : ouverte au clavier, le focus y entre dès qu'elle est dessinée ;
//   origin : la clé de l'élément d'où l'on est parti au clavier (Échap y ramène le focus) ; sim : la simulation à montrer ; timer, frame : les délais en cours ;
//   placed : la clé et la place de l'élément pour lesquelles la barre est posée (un nouveau dessin au même endroit ne la déplace pas : un bouton cliqué reste sous le pointeur) ; reflow : un défilement ou un redimensionnement la fait replacer.
const initialState = () => ({
  hover: null,
  timer: 0,
  sim: null,
  frame: 0,
  menu: null,
  pointer: null,
  intoBar: false,
  origin: null,
  placed: null,
  reflow: false,
});

// La souris et le toucher : survol, clic droit, clic (qui garde la barre ouverte), focus.
function bindPointer({ store, root, toolbar, s, setHover, leave, later }) {
  root.addEventListener('mouseover', e => {
    const target = keyTarget(e);
    if (target) setHover(target.dataset.fk);
    else if (s.hover) leave();
  });
  root.addEventListener('mouseleave', leave);
  root.addEventListener(
    'mousemove',
    e => {
      s.pointer = { x: e.clientX, y: e.clientY };
    },
    { passive: true },
  );
  root.addEventListener('contextmenu', e => {
    const key = contextKey(e.target);
    if (!key) return;
    e.preventDefault();
    clearTimeout(s.timer);
    s.hover = null;
    if (key.startsWith('q|') && !(store.state.cell && keyOf.cell(store.state.cell) === key)) keyTarget(e).click(); // la case devient « la cellule choisie »
    s.menu = { key, x: e.clientX, y: e.clientY };
    later();
  });
  document.addEventListener('pointerdown', e => {
    if (!s.menu || toolbar.contains(e.target)) return;
    s.menu = null;
    store.closeFloat();
    later();
  });
  toolbar.addEventListener('mouseover', () => clearTimeout(s.timer));
  // « Condition… » ouvre une fenêtre : la barre se referme au lieu d'attendre que la souris la quitte.
  toolbar.addEventListener(
    'click',
    e => {
      if (!e.target.closest('[data-condition]')) return;
      clearTimeout(s.timer);
      s.hover = null;
      s.menu = null;
      later();
    },
    true, // le bouton arrête la propagation du clic : on l'écoute avant lui
  );
  toolbar.addEventListener('mouseleave', leave);
  root.addEventListener('focusin', e => {
    const target = keyTarget(e);
    if (target) setHover(target.dataset.fk);
  });
  root.addEventListener('click', e => {
    const target = keyTarget(e);
    if (!target || target.dataset.fk.startsWith('q|') || e.target.closest('button, a, input, select')) return;
    store.togglePin(target.dataset.fk);
  });
}

// Le clavier : Entrée ou Espace garde la barre ouverte, les flèches passent d'un bouton à l'autre, Échap referme et ramène le focus.
function bindKeyboard({ store, root, toolbar, s, find, later }) {
  root.addEventListener('keydown', e => {
    const target = keyTarget(e);
    if (target && (e.key === 'Enter' || e.key === ' ') && e.target === target) {
      e.preventDefault();
      const key = target.dataset.fk;
      s.intoBar = store.state.pin !== key; // elle s'ouvre : le focus y entre ; elle se referme : il reste là
      s.origin = s.intoBar ? key : null;
      store.togglePin(key);
    }
  });
  // Dans la barre, les flèches passent d'un bouton à l'autre (barre d'outils : un seul arrêt de tabulation à la fois n'est pas nécessaire, mais les flèches vont plus vite).
  toolbar.addEventListener('keydown', e => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    const list = buttonsOf(toolbar);
    const at = list.indexOf(document.activeElement);
    if (at < 0 || !list.length) return;
    e.preventDefault();
    list[(at + (e.key === 'ArrowRight' ? 1 : list.length - 1)) % list.length].focus();
  });
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape' || !(s.menu || s.hover || store.state.pin || store.state.cell)) return;
    const back = s.origin;
    s.origin = null;
    s.menu = null;
    s.hover = null;
    store.closeFloat();
    later();
    // Le focus revient là d'où l'on est parti (l'interface se redessine d'abord).
    if (back)
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          const el = find(back);
          if (el) el.focus({ preventScroll: true });
        }),
      );
  });
}

// La barre se pose près de l'élément (à la souris pour un clic droit), sans sortir de la fenêtre.
function placeToolbar({ toolbar, s, key, rect, box, inNav }) {
  const atMouse = s.menu && s.menu.key === key ? s.menu : null;
  const w = toolbar.offsetWidth;
  const { x, y } = floatPosition({
    kind: key[0],
    atMouse,
    side: inNav && !atMouse,
    rect,
    box,
    w,
    hgt: toolbar.offsetHeight,
    pointer: s.pointer,
  });
  toolbar.style.left = `${Math.max(8, Math.min(x, innerWidth - w - 8))}px`;
  toolbar.style.top = `${Math.max(4, y)}px`;
}

// La barre qui reste où elle est ne sort pas de la fenêtre si elle s'est élargie.
function clampLeft(toolbar) {
  toolbar.style.left = `${Math.max(8, Math.min(parseFloat(toolbar.style.left) || 0, innerWidth - toolbar.offsetWidth - 8))}px`;
}

// Au clavier, le focus entre dans la barre dès qu'elle s'ouvre ; et si l'on vient d'y agir (elle se redessine), il reste sur le même bouton.
function restoreFocus(toolbar, s, had) {
  const focusAt = s.intoBar ? 0 : had;
  s.intoBar = false;
  const button = buttonsOf(toolbar)[focusAt];
  if (focusAt >= 0 && button) button.focus({ preventScroll: true });
}

export function createFloat(store, root) {
  const toolbar = h('div', { id: 'pp-float', class: 'float', role: 'toolbar', 'aria-label': "Droits de l'élément", hidden: true });
  document.body.append(toolbar);
  const s = initialState();
  const find = key => [...root.querySelectorAll('[data-fk]')].find(el => el.dataset.fk === key) || null;
  const current = () => (s.menu ? s.menu.key : s.hover || (store.state.cell ? keyOf.cell(store.state.cell) : store.state.pin));

  function hide() {
    toolbar.hidden = true;
    s.placed = null;
    toolbar.replaceChildren();
    root.querySelectorAll('.is-cur,.cur-col,.cur-row,.cur-t').forEach(el => el.classList.remove(...MARKS));
  }

  function paint() {
    s.frame = 0;
    const key = current();
    if (!key || !s.sim) return hide();
    const el = find(key);
    const built = floatContent(store, s.sim, key);
    if (!el || !built) return hide();
    const inNav = key.split('|')[2] === 'nav';
    const rect = el.getBoundingClientRect();
    const spot = `${key}|${Math.round(rect.left)}|${Math.round(rect.top)}`;
    const stay = !toolbar.hidden && s.placed === spot && !s.reflow; // la même barre, au même endroit, redessinée (un bouton vient d'être cliqué) : elle ne bouge pas
    const box = areaBox(root, inNav);
    if (rect.bottom < box.top + 4 || rect.top > box.bottom - 4) return hide();
    const had = toolbar.contains(document.activeElement) ? buttonsOf(toolbar).indexOf(document.activeElement) : -1;
    toolbar.replaceChildren(...built.nodes.filter(Boolean));
    toolbar.hidden = false;
    markTarget(root, key, el, built);
    if (stay) clampLeft(toolbar);
    else placeToolbar({ toolbar, s, key, rect, box, inNav });
    s.placed = spot;
    s.reflow = false;
    restoreFocus(toolbar, s, had);
  }
  const later = () => {
    if (!s.frame) s.frame = requestAnimationFrame(paint);
  };
  function setHover(key) {
    clearTimeout(s.timer);
    if (s.hover !== key) {
      s.hover = key;
      later();
    }
  }
  function leave() {
    clearTimeout(s.timer);
    s.timer = setTimeout(() => {
      s.hover = null;
      later();
    }, HIDE_DELAY);
  }

  const wiring = { store, root, toolbar, s, find, later, setHover, leave };
  bindPointer(wiring);
  bindKeyboard(wiring);
  const reflow = () => {
    s.reflow = true;
    later();
  };
  addEventListener('scroll', reflow, true);
  addEventListener('resize', reflow);

  return {
    refresh(next) {
      s.sim = next;
      later();
    },
    hide,
    paintNow: paint,
  };
}

// Une cellule telle qu'on la trouve en cliquant dessus : de quoi dire « toutes les lignes où cette colonne vaut ceci ».
export const cellTarget = (table, col, row) => ({
  tableId: table.tableId,
  colId: col.colId,
  rowId: row.id,
  value: decodeCell(row[col.colId]),
});
