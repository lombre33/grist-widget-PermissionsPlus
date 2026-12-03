// La page comme Grist la dessine : les widgets dépliés dans leur disposition (rangées et colonnes, tailles relatives), puis les widgets réduits en étiquettes
// dans la barre du haut. Un clic sur une étiquette déplie un instant le widget en dessous (comme l'aperçu de Grist), un second le referme. Le calcul de la disposition
// est dans app/pages/page-layout.js ; chaque widget est dessiné par `draw` (stage.js).
import { h } from '../../../kit/js/dom.js';
import { flexSize, pageLayout } from '../../app/pages/page-layout.js';
import { icon } from '../parts/icons.js';

const GLYPH = {
  record: 'grid',
  single: 'card',
  detail: 'cardlist',
  chart: 'chart',
  form: 'form',
  custom: 'custom',
  'custom.calendar': 'calendar',
  calendar: 'calendar',
};
const KIND_WORD = {
  single: 'Fiche',
  detail: 'Liste de fiches',
  chart: 'Graphique',
  form: 'Formulaire',
  custom: 'Personnalisée',
  'custom.calendar': 'Calendrier',
  calendar: 'Calendrier',
};

// Le titre d'un widget comme Grist l'écrit : son titre, sinon sa table, suivie de son genre quand ce n'est pas un tableau (Grist met la table en capitales et le genre en minuscules : « TACHES Chart »).
export const titleParts = widget =>
  widget.title ? { name: widget.title, kind: '' } : { name: widget.tableId, kind: KIND_WORD[widget.kind] || '' };
export const widgetTitle = widget => Object.values(titleParts(widget)).filter(Boolean).join(' ');

// Une étiquette de la barre du haut : le genre du widget en icône, son titre ; ouverte, elle montre le widget en dessous.
function chip(store, widget, open) {
  return h(
    'button',
    {
      type: 'button',
      class: `pl-chip ${open ? 'is-open' : ''}`,
      'aria-pressed': String(open),
      dataset: { collapsed: String(widget.id) },
      title: `Widget réduit dans Grist : « ${widgetTitle(widget)} ». ${open ? 'Cliquer pour le refermer.' : 'Cliquer pour le voir.'}`,
      on: { click: () => store.togglePeek(widget.id) },
    },
    icon(GLYPH[widget.kind] || 'table', { size: 16 }),
    h('span', {}, titleParts(widget).name, titleParts(widget).kind ? h('small', {}, titleParts(widget).kind) : null),
  );
}

const box = (node, draw) =>
  node.widget
    ? h('div', { class: 'pl-leaf', vars: { '--pl-size': String(flexSize(node)) } }, draw(node.widget))
    : h(
        'div',
        { class: `pl-box pl-${node.dir}`, vars: { '--pl-size': String(flexSize(node)) } },
        node.children.map(child => box(child, draw)),
      );

// Les parties de la page : la barre des widgets réduits, ceux qu'on a ouverts, puis la disposition des widgets dépliés. `shown(widget)` : faux quand la table est cachée à la personne regardée.
export function renderLayout(store, page, { shown, draw }) {
  const { tree, collapsed } = pageLayout(page, shown);
  const peek = store.state.peek || new Set();
  const bar = collapsed.length
    ? h(
        'div',
        { class: 'pl-tray', role: 'group', 'aria-label': 'Widgets réduits' },
        collapsed.map(w => chip(store, w, peek.has(w.id))),
      )
    : null;
  const opened = collapsed.filter(w => peek.has(w.id)).map(w => h('div', { class: 'pl-leaf pl-peek' }, draw(w)));
  return [bar, ...opened, tree ? h('div', { class: 'pl-root' }, box(tree, draw)) : null].filter(Boolean);
}
