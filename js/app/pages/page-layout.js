// La disposition d'une page comme Grist la range (`_grist_Views.layoutSpec`, lue dans schema.js). Sans DOM.
//
// Le texte de Grist : `{ children: [...], collapsed: [{ leaf: 13 }] }`. Chaque boîte est `{ leaf: numéro de widget }` ou `{ children: [...] }`, avec une taille relative
// `size` (100 quand elle manque). La boîte de départ empile ses enfants de haut en bas ; chaque niveau en dessous change de sens (côte à côte, puis empilés…).
// `collapsed` liste les widgets réduits, que Grist range en étiquettes dans la barre du haut de la page. Un widget que ni l'un ni l'autre ne cite (page jamais ouverte
// dans Grist, widget ajouté par l'API) est placé comme Grist le fait : à côté du dernier widget s'il est seul sur sa ligne, sinon sur une nouvelle ligne
// (d'où deux widgets par ligne, le dernier seul s'ils sont en nombre impair).
//
// Rend { tree, collapsed } : `tree` vaut null, `{ widget, size }` ou `{ dir: 'col' | 'row', children, size }` ; `collapsed` : les widgets réduits, dans l'ordre de Grist.
// `shown(widget)` : faux pour un widget que le type d'utilisateur ne voit pas (sa table est cachée) : il ne compte ni dans la disposition ni parmi les étiquettes.

const flexOf = node => (node && typeof node.size === 'number' && node.size > 0 ? node.size : 100);
export const flexSize = flexOf;

const DIRS = ['col', 'row'];

// Lit une boîte du texte de Grist : les widgets inconnus, cachés ou déjà placés disparaissent ; une boîte vide aussi.
function read(node, depth, ctx) {
  if (!node || typeof node !== 'object') return null;
  if (node.leaf !== undefined && node.leaf !== null) {
    const widget = ctx.byId.get(node.leaf);
    if (!widget || ctx.placed.has(widget.id)) return null;
    ctx.placed.add(widget.id);
    return { widget, size: flexOf(node) };
  }
  const children = (Array.isArray(node.children) ? node.children : []).map(c => read(c, depth + 1, ctx)).filter(Boolean);
  return children.length ? { dir: DIRS[depth % 2], children, size: flexOf(node) } : null;
}

// Une boîte à un seul enfant n'est que cet enfant ; un enfant qui va dans le même sens que sa boîte s'y fond.
function tidy(node) {
  if (!node.children) return node;
  const children = node.children.flatMap(child => {
    const inner = tidy(child);
    return inner.children && inner.dir === node.dir ? inner.children : [inner];
  });
  return children.length === 1 ? { ...children[0], size: node.size } : { ...node, children };
}

// Ajoute un widget comme le fait Grist : à côté du dernier si celui-ci est seul sur sa ligne, sinon en dessous.
function addLast(root, widget) {
  const leaf = { widget, size: 100 };
  const last = root.children[root.children.length - 1];
  if (last && last.widget) root.children[root.children.length - 1] = { dir: 'row', children: [last, leaf], size: last.size };
  else root.children.push(leaf);
}

const byPlace = (a, b) => (a.parentPos || 0) - (b.parentPos || 0) || a.id - b.id;

export function pageLayout(page, shown = () => true) {
  const widgets = (page.widgets || []).filter(shown);
  const spec = page.layout && typeof page.layout === 'object' ? page.layout : {};
  const ctx = { byId: new Map(widgets.map(w => [w.id, w])), placed: new Set() };
  const collapsed = [];
  for (const entry of Array.isArray(spec.collapsed) ? spec.collapsed : []) {
    const widget = entry && ctx.byId.get(entry.leaf);
    if (widget && !ctx.placed.has(widget.id)) {
      ctx.placed.add(widget.id);
      collapsed.push(widget);
    }
  }
  const read0 = read(spec, 0, ctx);
  const root = read0 ? tidy(read0) : null;
  const missing = widgets.filter(w => !ctx.placed.has(w.id)).sort(byPlace);
  if (!missing.length) return { tree: root, collapsed };
  // La boîte de départ empile : un widget ou une rangée seuls sont d'abord rangés dans une pile.
  const stack = root && root.dir === 'col' ? root : { dir: 'col', children: root ? [root] : [], size: 100 };
  for (const widget of missing) addLast(stack, widget);
  return { tree: tidy(stack), collapsed };
}
