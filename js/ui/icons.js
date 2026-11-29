// Les icônes de l'aperçu, dessinées en SVG par le DOM (jamais de texte interprété, aucun attribut `style`) : de simples traits, qui
// prennent la couleur du texte. Quatre droits qu'on retire : voir (œil), ajouter (plus), modifier (crayon), supprimer (corbeille).
const NS = 'http://www.w3.org/2000/svg';

const GLYPHS = {
  eye: [['path', { d: 'M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z' }], ['circle', { cx: 12, cy: 12, r: 3 }]],
  plus: [['path', { d: 'M12 5v14M5 12h14' }]],
  pencil: [['path', { d: 'M4 20l1-4L16 5l3 3L8 19z' }], ['path', { d: 'M14 7l3 3' }]],
  trash: [['path', { d: 'M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13' }]],
  close: [['path', { d: 'M6 6l12 12M18 6L6 18' }]],
  table: [['rect', { x: 3, y: 4, width: 18, height: 16, rx: 2 }], ['path', { d: 'M3 10h18M9 4v16' }]],
  page: [['path', { d: 'M6 3h9l4 4v14H6z' }], ['path', { d: 'M15 3v4h4' }]],
  lock: [['rect', { x: 5, y: 11, width: 14, height: 9, rx: 2 }], ['path', { d: 'M8 11V8a4 4 0 018 0v3' }]],
};

// icon('eye', { slash: true }) : le droit barré d'un trait, pour dire « empêcher ».
export function icon(name, { slash = false, size = 16 } = {}) {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('class', 'ico');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  const parts = [...(GLYPHS[name] || [])];
  if (slash) parts.push(['path', { d: 'M4 4l16 16', class: 'slash' }]);
  for (const [tag, attrs] of parts) {
    const node = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
    svg.append(node);
  }
  return svg;
}
