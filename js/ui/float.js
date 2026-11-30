// La barre flottante des droits : une seule, qui suit ce qu'on survole (nom de table, en-tête de colonne, numéro de ligne, nom d'une table dans
// le volet de gauche) ou ce qu'on touche, clique ou choisit au clavier (Entrée : elle reste ouverte ; Échap : elle se ferme). Un clic sur une case
// l'ouvre sur « toutes les lignes où cette colonne vaut comme ici ». Elle vit hors de l'interface redessinée à chaque changement : on la repeint après.
import { h } from '../../kit/js/dom.js';
import { decodeCell } from '../acl/formula-eval.js';
import { floatContent } from './float-content.js';
import { floatPosition, markTarget, MARKS } from './float-place.js';

const HIDE_DELAY = 220;

// Les clés des éléments qui portent la barre : t|Table (titre), t|Table|nav|page (pastille de table sous une page du volet de gauche), c|Table|Col, r|Table|id ; q|Table|Col|id : une case.
export const keyOf = { table: t => `t|${t}`, nav: (t, viewId) => `t|${t}|nav|${viewId}`, column: (t, c) => `c|${t}|${c}`, row: (t, id) => `r|${t}|${id}`, cell: ({ tableId, colId, rowId }) => `q|${tableId}|${colId}|${rowId}` };

// Un élément qui porte la barre flottante : on y arrive au clavier, Entrée la garde ouverte.
export const focusable = (props, key, label) => ({ ...props, tabindex: 0, role: 'button', 'aria-label': label, dataset: { ...(props.dataset || {}), fk: key } });

// L'élément qui porte la barre le plus près de la cible d'un événement.
const keyTarget = e => (e.target.closest ? e.target.closest('[data-fk]') : null);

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

export function createFloat(store, root) {
  const toolbar = h('div', { id: 'pp-float', class: 'float', role: 'toolbar', 'aria-label': 'Droits de l\'élément', hidden: true });
  document.body.append(toolbar);
  let hover = null;
  let timer = 0;
  let sim = null;
  let frame = 0;
  let menu = null; // le clic droit : { key, x, y } ; la barre s'ouvre alors à la souris, et reste jusqu'à un clic ailleurs ou Échap
  let pointer = null; // la dernière position de la souris : la barre ne se pose pas dessous
  let intoBar = false; // la barre a été ouverte au clavier : le focus y entre dès qu'elle est dessinée
  let origin = null; // la clé de l'élément d'où l'on est parti au clavier : Échap y ramène le focus

  const find = key => [...root.querySelectorAll('[data-fk]')].find(el => el.dataset.fk === key) || null;
  const current = () => (menu ? menu.key : hover || (store.state.cell ? keyOf.cell(store.state.cell) : store.state.pin));

  function hide() { toolbar.hidden = true; toolbar.replaceChildren(); root.querySelectorAll('.is-cur,.cur-col,.cur-row,.cur-t').forEach(el => el.classList.remove(...MARKS)); }

  function paint() {
    frame = 0;
    const key = current();
    if (!key || !sim) return hide();
    const el = find(key);
    const built = floatContent(store, sim, key);
    if (!el || !built) return hide();
    const inNav = key.split('|')[2] === 'nav';
    const area = root.querySelector(inNav ? '.gnav' : '.stage');
    const rect = el.getBoundingClientRect();
    const box = area ? area.getBoundingClientRect() : { top: 0, bottom: innerHeight };
    if (rect.bottom < box.top + 4 || rect.top > box.bottom - 4) return hide();
    const buttons = () => [...toolbar.querySelectorAll('button:not(:disabled)')];
    const had = toolbar.contains(document.activeElement) ? buttons().indexOf(document.activeElement) : -1;
    toolbar.replaceChildren(...built.nodes);
    toolbar.hidden = false;
    markTarget(root, key, el, built);
    const atMouse = menu && menu.key === key ? menu : null;
    const w = toolbar.offsetWidth;
    const { x, y } = floatPosition({ kind: key[0], atMouse, side: inNav && !atMouse, rect, box, w, hgt: toolbar.offsetHeight, pointer });
    toolbar.style.left = `${Math.max(8, Math.min(x, innerWidth - w - 8))}px`;
    toolbar.style.top = `${Math.max(4, y)}px`;
    // Au clavier, le focus entre dans la barre dès qu'elle s'ouvre ; et si l'on vient d'y agir (elle se redessine), il reste sur le même bouton.
    const focusAt = intoBar ? 0 : had;
    intoBar = false;
    if (focusAt >= 0 && buttons()[focusAt]) buttons()[focusAt].focus({ preventScroll: true });
  }
  const later = () => { if (!frame) frame = requestAnimationFrame(paint); };

  function setHover(key) { clearTimeout(timer); if (hover !== key) { hover = key; later(); } }
  function leave() { clearTimeout(timer); timer = setTimeout(() => { hover = null; later(); }, HIDE_DELAY); }

  root.addEventListener('mouseover', e => {
    const target = keyTarget(e);
    if (target) setHover(target.dataset.fk); else if (hover) leave();
  });
  root.addEventListener('mouseleave', leave);
  root.addEventListener('mousemove', e => { pointer = { x: e.clientX, y: e.clientY }; }, { passive: true });
  root.addEventListener('contextmenu', e => {
    const key = contextKey(e.target);
    if (!key) return;
    e.preventDefault();
    clearTimeout(timer);
    hover = null;
    if (key.startsWith('q|') && !(store.state.cell && keyOf.cell(store.state.cell) === key)) keyTarget(e).click(); // la case devient « la cellule choisie »
    menu = { key, x: e.clientX, y: e.clientY };
    later();
  });
  document.addEventListener('pointerdown', e => {
    if (!menu || toolbar.contains(e.target)) return;
    menu = null;
    store.closeFloat();
    later();
  });
  toolbar.addEventListener('mouseover', () => clearTimeout(timer));
  toolbar.addEventListener('mouseleave', leave);
  root.addEventListener('focusin', e => { const t = keyTarget(e); if (t) setHover(t.dataset.fk); });
  root.addEventListener('click', e => {
    const target = keyTarget(e);
    if (!target || target.dataset.fk.startsWith('q|') || e.target.closest('button, a, input, select')) return;
    store.togglePin(target.dataset.fk);
  });
  root.addEventListener('keydown', e => {
    const target = keyTarget(e);
    if (target && (e.key === 'Enter' || e.key === ' ') && e.target === target) {
      e.preventDefault();
      const key = target.dataset.fk;
      intoBar = store.state.pin !== key; // elle s'ouvre : le focus y entre ; elle se referme : il reste là
      origin = intoBar ? key : null;
      store.togglePin(key);
    }
  });
  // Dans la barre, les flèches passent d'un bouton à l'autre (barre d'outils : un seul arrêt de tabulation à la fois n'est pas nécessaire, mais les flèches vont plus vite).
  toolbar.addEventListener('keydown', e => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    const list = [...toolbar.querySelectorAll('button:not(:disabled)')];
    const at = list.indexOf(document.activeElement);
    if (at < 0 || !list.length) return;
    e.preventDefault();
    list[(at + (e.key === 'ArrowRight' ? 1 : list.length - 1)) % list.length].focus();
  });
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape' || !(menu || hover || store.state.pin || store.state.cell)) return;
    const back = origin;
    origin = null;
    menu = null; hover = null; store.closeFloat(); later();
    // Le focus revient là d'où l'on est parti (l'interface se redessine d'abord).
    if (back) requestAnimationFrame(() => requestAnimationFrame(() => { const el = find(back); if (el) el.focus({ preventScroll: true }); }));
  });
  addEventListener('scroll', later, true);
  addEventListener('resize', later);

  return { refresh(next) { sim = next; later(); }, hide, paintNow: () => { sim = sim || null; paint(); } };
}

// Une cellule telle qu'on la trouve en cliquant dessus : de quoi dire « toutes les lignes où cette colonne vaut ceci ».
export const cellTarget = (table, col, row) => ({ tableId: table.tableId, colId: col.colId, rowId: row.id, value: decodeCell(row[col.colId]) });
