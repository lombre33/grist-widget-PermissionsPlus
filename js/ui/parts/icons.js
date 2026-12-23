// Les icônes de l'aperçu, dessinées en SVG par le DOM (jamais de texte interprété, aucun attribut `style`) : de simples traits, qui
// prennent la couleur du texte. Quatre droits qu'on retire : voir (œil), ajouter (plus), modifier (crayon), supprimer (corbeille).
const NS = 'http://www.w3.org/2000/svg';

const GLYPHS = {
  eye: [
    ['path', { d: 'M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z' }],
    ['circle', { cx: 12, cy: 12, r: 3 }],
  ],
  plus: [['path', { d: 'M12 5v14M5 12h14' }]],
  pencil: [
    ['path', { d: 'M4 20l1-4L16 5l3 3L8 19z' }],
    ['path', { d: 'M14 7l3 3' }],
  ],
  trash: [['path', { d: 'M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13' }]],
  close: [['path', { d: 'M6 6l12 12M18 6L6 18' }]],
  table: [
    ['rect', { x: 3, y: 4, width: 18, height: 16, rx: 2 }],
    ['path', { d: 'M3 10h18M9 4v16' }],
  ],
  card: [
    ['rect', { x: 4, y: 4, width: 16, height: 16, rx: 2 }],
    ['path', { d: 'M8 9h8M8 13h8M8 17h4' }],
  ],
  cardlist: [
    ['rect', { x: 4, y: 3, width: 16, height: 8, rx: 1.5 }],
    ['rect', { x: 4, y: 13, width: 16, height: 8, rx: 1.5 }],
  ],
  chart: [
    ['path', { d: 'M4 4v16h16' }],
    ['path', { d: 'M8 20v-6M12 20V8M16 20v-9' }],
  ],
  form: [
    ['rect', { x: 5, y: 3, width: 14, height: 18, rx: 2 }],
    ['path', { d: 'M9 8h6M9 12h6' }],
    ['rect', { x: 9, y: 15.5, width: 6, height: 2.5, rx: 1 }],
  ],
  custom: [['path', { d: 'M9 8l-4 4 4 4M15 8l4 4-4 4M13 6l-2 12' }]],
  calendar: [
    ['rect', { x: 4, y: 5, width: 16, height: 16, rx: 2 }],
    ['path', { d: 'M4 10h16M8 3v4M16 3v4' }],
  ],
  page: [
    ['path', { d: 'M6 3h9l4 4v14H6z' }],
    ['path', { d: 'M15 3v4h4' }],
  ],
  database: [
    ['ellipse', { cx: 12, cy: 6, rx: 7, ry: 3 }],
    ['path', { d: 'M5 6v12c0 1.7 3.1 3 7 3s7-1.3 7-3V6' }],
    ['path', { d: 'M5 12c0 1.7 3.1 3 7 3s7-1.3 7-3' }],
  ],
  shield: [
    ['path', { d: 'M12 3l7 3v6c0 4.5-3 8-7 9-4-1-7-4.5-7-9V6z' }],
    ['path', { d: 'M9 12l2 2 4-4' }],
  ],
  lock: [
    ['rect', { x: 5, y: 11, width: 14, height: 9, rx: 2 }],
    ['path', { d: 'M8 11V8a4 4 0 018 0v3' }],
  ],
  undo: [
    ['path', { d: 'M9 14L4 9l5-5' }],
    ['path', { d: 'M4 9h10a6 6 0 010 12h-3' }],
  ],
  redo: [
    ['path', { d: 'M15 14l5-5-5-5' }],
    ['path', { d: 'M20 9H10a6 6 0 000 12h3' }],
  ],
  restore: [
    ['path', { d: 'M3 12a9 9 0 109-9 9 9 0 00-6.7 3L3 8' }],
    ['path', { d: 'M3 3v5h5' }],
  ],
  people: [
    ['circle', { cx: 9, cy: 8, r: 3.2 }],
    ['path', { d: 'M3 20c0-3.5 2.8-6 6-6s6 2.5 6 6' }],
    ['circle', { cx: 17, cy: 9, r: 2.4 }],
    ['path', { d: 'M16.5 14c2.6 0 4.5 2 4.5 5' }],
  ],
  chevron: [['path', { d: 'M6 15l6-6 6 6' }]],
  down: [['path', { d: 'M6 9l6 6 6-6' }]],
  columns: [
    ['rect', { x: 3, y: 4, width: 18, height: 16, rx: 2 }],
    ['path', { d: 'M9 4v16M15 4v16' }],
  ],
  check: [['path', { d: 'M5 12l5 5 9-10' }]],
  alert: [
    ['path', { d: 'M12 4l9 16H3z' }],
    ['path', { d: 'M12 10v4M12 17v.01' }],
  ],
  copy: [
    ['rect', { x: 9, y: 9, width: 11, height: 11, rx: 2 }],
    ['path', { d: 'M5 15V6a2 2 0 012-2h9' }],
  ],
  grid: [
    ['rect', { x: 3, y: 3, width: 18, height: 18, rx: 2 }],
    ['path', { d: 'M3 9h18M3 15h18M9 3v18M15 3v18' }],
  ],
  note: [['path', { d: 'M4 5h16v11H9l-5 4z' }]],
  sidebar: [
    ['rect', { x: 3, y: 5, width: 18, height: 14, rx: 2 }],
    ['path', { d: 'M9 5v14' }],
  ],
  left: [['path', { d: 'M19 12H5M11 6l-6 6 6 6' }]],
  right: [['path', { d: 'M5 12h14M13 6l6 6-6 6' }]],
  link: [['path', { d: 'M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1 1M14 10a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7l1-1' }]],
  filter: [['path', { d: 'M4 5h16l-6 8v6l-4 2v-8z' }]],
  archive: [['path', { d: 'M4 6h16v4H4zM6 10v9h12v-9M10 14h4' }]],
  sliders: [
    ['path', { d: 'M4 6h8M18 6h2M4 12h2M12 12h8M4 18h10M20 18h0' }],
    ['circle', { cx: 15, cy: 6, r: 2 }],
    ['circle', { cx: 9, cy: 12, r: 2 }],
    ['circle', { cx: 17, cy: 18, r: 2 }],
  ],
};

// icon('eye', { slash: true }) : le droit barré d'un trait, pour dire « empêcher » ; icon('eye', { tick: true }) : le droit marqué d'une coche, pour dire « rien sauf ça » (garder ce droit ici).
export function icon(name, { slash = false, tick = false, size = 16 } = {}) {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('class', 'ico');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  const parts = [...(GLYPHS[name] || [])];
  if (slash) parts.push(['path', { d: 'M4 4l16 16', class: 'slash' }]);
  if (tick) parts.push(['path', { d: 'M13 18l3 3 5-6', class: 'tick' }]);
  for (const [tag, attrs] of parts) {
    const node = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
    svg.append(node);
  }
  return svg;
}
