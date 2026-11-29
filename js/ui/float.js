// La barre flottante des droits : une seule, qui suit ce qu'on survole (nom de table, en-tête de colonne, numéro de ligne, nom d'une table dans
// le volet de gauche) ou ce qu'on touche, clique ou choisit au clavier (Entrée : elle reste ouverte ; Échap : elle se ferme). Un clic sur une case
// l'ouvre sur « toutes les lignes où cette colonne vaut comme ici ». Elle vit hors de l'interface redessinée à chaque changement : on la repeint après.
import { h } from '../../kit/js/dom.js';
import { cellCondition, conditionFormula } from '../acl/condition.js';
import { matchingRows } from '../acl/rules-view.js';
import { decodeCell } from '../acl/formula-eval.js';
import { effectButtons } from './tools.js';

const HIDE_DELAY = 220;
const MARKS = ['is-cur', 'cur-col', 'cur-row', 'cur-q', 'cur-t'];

// Les clés des éléments qui portent la barre : t|Table (titre), t|Table|nav (volet de gauche), c|Table|Col, r|Table|id ; q|Table|Col|id : une case.
export const keyOf = { table: t => `t|${t}`, nav: t => `t|${t}|nav`, column: (t, c) => `c|${t}|${c}`, row: (t, id) => `r|${t}|${id}`, cell: ({ tableId, colId, rowId }) => `q|${tableId}|${colId}|${rowId}` };

// Un élément qui porte la barre flottante : on y arrive au clavier, Entrée la garde ouverte.
export const focusable = (props, key, label) => ({ ...props, tabindex: 0, role: 'button', 'aria-label': label, dataset: { ...(props.dataset || {}), fk: key } });

export function createFloat(store, root) {
  const bar = h('div', { id: 'pp-float', class: 'float', role: 'toolbar', 'aria-label': 'Droits de l\'élément', hidden: true });
  document.body.append(bar);
  let hover = null;
  let timer = 0;
  let sim = null;
  let frame = 0;

  const find = key => [...root.querySelectorAll('[data-fk]')].find(el => el.dataset.fk === key) || null;
  const current = () => hover || (store.state.cell ? keyOf.cell(store.state.cell) : store.state.pin);

  function content(key) {
    const [kind, tableId, a, b] = key.split('|');
    const table = store.state.schema.tables.get(tableId);
    if (!table) return null;
    if (kind === 't') return { nodes: effectButtons(store, sim, 'table', { tableId }, { what: `La table « ${tableId} »` }) };
    if (kind === 'c') return { nodes: effectButtons(store, sim, 'column', { tableId, colId: a }, { what: `La colonne « ${a} »` }) };
    if (kind === 'r') {
      const rowId = Number(a);
      const target = { tableId, rowId, condition: `$id == ${rowId}`, conditionText: `la ligne n° ${rowId}` };
      return { nodes: effectButtons(store, sim, 'rows', target, { what: `La ligne n° ${rowId}` }) };
    }
    const sel = store.state.cell;
    const col = table.columns.find(c => c.colId === a);
    if (!sel || !col || String(sel.rowId) !== b) return null;
    const people = store.people();
    const { cond, text } = cellCondition(col, sel.value);
    const condition = conditionFormula(cond, people && people.attrName);
    if (!condition) return null;
    const ids = store.state.rows.has(tableId) ? matchingRows(condition, store.rowsOf(tableId), store.userOf()) : null;
    const target = { tableId, condition, conditionText: text };
    return {
      ids,
      nodes: [h('div', { class: 'fcap' }, 'Toutes les lignes où ', h('strong', {}, text), ids ? h('span', {}, `${ids.length} ligne${ids.length > 1 ? 's' : ''}`) : null),
        ...effectButtons(store, sim, 'rows', target, { fixed: 'off', what: 'Ces lignes' })],
    };
  }

  function mark(key, built) {
    root.querySelectorAll(MARKS.map(c => `.${c}`).join(',')).forEach(el => el.classList.remove(...MARKS));
    const [kind, tableId, a, b] = key.split('|');
    const el = find(key);
    if (el) el.classList.add('is-cur');
    const stage = root.querySelector('.stage');
    if (kind === 't' && b !== 'nav') stage && stage.querySelectorAll('.wg').forEach(w => { if (w.dataset.table === tableId) w.classList.add('cur-t'); });
    if (kind === 'r' && el) el.closest('tr').classList.add('cur-row');
    if (kind === 'c') root.querySelectorAll('td[data-cc]').forEach(td => { if (td.dataset.cc === `${tableId}|${a}`) td.classList.add('cur-col'); });
    if (kind === 'q' && built && built.ids) {
      const ids = new Set(built.ids.map(String));
      root.querySelectorAll(`tr[data-row]`).forEach(tr => { if (tr.closest('.wg') && tr.closest('.wg').dataset.table === tableId && ids.has(tr.dataset.row)) tr.classList.add('cur-row'); });
    }
  }

  function hide() { bar.hidden = true; bar.replaceChildren(); root.querySelectorAll('.is-cur,.cur-col,.cur-row,.cur-t').forEach(el => el.classList.remove(...MARKS)); }

  function paint() {
    frame = 0;
    const key = current();
    if (!key || !sim) return hide();
    const el = find(key) || (key.startsWith('q|') ? find(`${key}`) : null);
    const built = content(key);
    if (!el || !built) return hide();
    const side = key.endsWith('|nav');
    const area = (side ? root.querySelector('.gnav') : root.querySelector('.stage'));
    const rect = el.getBoundingClientRect();
    const box = area ? area.getBoundingClientRect() : { top: 0, bottom: innerHeight };
    if (rect.bottom < box.top + 4 || rect.top > box.bottom - 4) return hide();
    bar.replaceChildren(...built.nodes);
    bar.hidden = false;
    mark(key, built);
    const w = bar.offsetWidth;
    const hgt = bar.offsetHeight;
    const kind = key[0];
    let x;
    let y;
    if (side) { x = rect.right - 6; y = rect.top + (rect.height - hgt) / 2; }
    else if (kind === 't') { x = rect.right - w - 10; y = rect.top + (rect.height - hgt) / 2; }
    else if (kind === 'c') { x = rect.left; y = rect.top - hgt + 3; if (y < box.top) y = rect.bottom - 3; }
    else if (kind === 'q') { x = rect.left; y = rect.bottom + 4; if (y + hgt > innerHeight - 8) y = rect.top - hgt - 4; }
    else { x = rect.right - 6; y = rect.top + (rect.height - hgt) / 2; }
    bar.style.left = `${Math.max(8, Math.min(x, innerWidth - w - 8))}px`;
    bar.style.top = `${Math.max(4, y)}px`;
  }
  const later = () => { if (!frame) frame = requestAnimationFrame(paint); };

  function setHover(key) { clearTimeout(timer); if (hover !== key) { hover = key; later(); } }
  function leave() { clearTimeout(timer); timer = setTimeout(() => { hover = null; later(); }, HIDE_DELAY); }

  root.addEventListener('mouseover', e => {
    const target = e.target.closest && e.target.closest('[data-fk]');
    if (target) setHover(target.dataset.fk); else if (hover) leave();
  });
  root.addEventListener('mouseleave', leave);
  bar.addEventListener('mouseover', () => clearTimeout(timer));
  bar.addEventListener('mouseleave', leave);
  root.addEventListener('focusin', e => { const t = e.target.closest && e.target.closest('[data-fk]'); if (t) setHover(t.dataset.fk); });
  root.addEventListener('click', e => {
    const target = e.target.closest && e.target.closest('[data-fk]');
    if (!target || target.dataset.fk.startsWith('q|') || e.target.closest('button, a, input, select')) return;
    store.togglePin(target.dataset.fk);
  });
  root.addEventListener('keydown', e => {
    const target = e.target.closest && e.target.closest('[data-fk]');
    if (target && (e.key === 'Enter' || e.key === ' ') && e.target === target) { e.preventDefault(); store.togglePin(target.dataset.fk); }
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && (hover || store.state.pin || store.state.cell)) { hover = null; store.closeFloat(); later(); } });
  addEventListener('scroll', later, true);
  addEventListener('resize', later);

  return { refresh(next) { sim = next; later(); }, hide, paintNow: () => { sim = sim || null; paint(); } };
}

// Une cellule telle qu'on la trouve en cliquant dessus : de quoi dire « toutes les lignes où cette colonne vaut ceci ».
export const cellTarget = (table, col, row) => ({ tableId: table.tableId, colId: col.colId, rowId: row.id, value: decodeCell(row[col.colId]) });
