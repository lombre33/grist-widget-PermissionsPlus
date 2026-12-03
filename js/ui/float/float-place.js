// Où la barre flottante des droits se pose, et ce qu'elle cerne : la table, la colonne, la ligne ou les lignes qu'elle règle.

export const MARKS = ['is-cur', 'cur-col', 'cur-row', 'cur-q', 'cur-t'];

// Cerne ce que la barre règle. `el` : l'élément qui porte la barre ; `built` : { ids? } (les lignes qu'une condition retient, pour une case).
export function markTarget(root, key, el, built) {
  root.querySelectorAll(MARKS.map(c => `.${c}`).join(',')).forEach(node => node.classList.remove(...MARKS));
  const [kind, tableId, a] = key.split('|');
  if (el) el.classList.add('is-cur');
  if (kind === 't') markTable(root, tableId);
  if (kind === 'r' && el) {
    const row = el.closest('tr, .cv-card'); // une ligne du tableau, ou une fiche
    if (row) row.classList.add('cur-row');
  }
  if (kind === 'c')
    root.querySelectorAll('[data-cc]').forEach(cell => {
      if (cell.dataset.cc === `${tableId}|${a}`) cell.classList.add('cur-col');
    });
  if (kind === 'q' && built && built.ids) markRows(root, tableId, new Set(built.ids.map(String)));
}

// La table réglée est cernée partout où elle apparaît : ses sections au centre, ses pastilles sous les pages du volet de gauche.
function markTable(root, tableId) {
  const stage = root.querySelector('.stage');
  if (stage)
    stage.querySelectorAll('.wg').forEach(w => {
      if (w.dataset.table === tableId) w.classList.add('cur-t');
    });
  root.querySelectorAll('.tchip').forEach(c => {
    if (c.dataset.table === tableId) c.classList.add('cur-t');
  });
}

// Les lignes de la table qu'une condition retient.
function markRows(root, tableId, ids) {
  root.querySelectorAll('tr[data-row], .cv-card[data-row]').forEach(row => {
    const section = row.closest('.wg');
    if (section && section.dataset.table === tableId && ids.has(row.dataset.row)) row.classList.add('cur-row');
  });
}

// Où se pose la barre (haut-gauche) : à la souris après un clic droit (`atMouse`), à droite d'une pastille du volet de gauche (`side`), dans la ligne d'un nom de table,
// au-dessus d'un en-tête de colonne, sous une case. `rect` : l'objet visé ; `box` : la zone visible ; `w` et `hgt` : la taille de la barre ; `pointer` : où est la souris.
export function floatPosition({ kind, atMouse, side, rect, box, w, hgt, pointer = null }) {
  const middle = rect.top + (rect.height - hgt) / 2;
  if (atMouse) return { x: atMouse.x, y: atMouse.y + 2 + hgt > innerHeight - 8 ? atMouse.y - hgt - 2 : atMouse.y + 2 };
  if (side) return { x: rect.right - 6, y: middle };
  if (kind === 't') {
    // Dans la ligne du nom de la table, à droite ; sous la ligne si la souris est justement là (la barre ne se pose jamais sous le pointeur).
    const x = rect.right - w - 10;
    const covered = pointer && pointer.x >= x - 6 && pointer.x <= x + w + 6 && pointer.y >= middle - 6 && pointer.y <= middle + hgt + 6;
    return { x, y: covered ? rect.bottom + 2 : middle };
  }
  if (kind === 'c') {
    const above = rect.top - hgt + 3;
    return { x: rect.left, y: above < box.top ? rect.bottom - 3 : above };
  }
  if (kind === 'q') {
    const under = rect.bottom + 4;
    return { x: rect.left, y: under + hgt > innerHeight - 8 ? rect.top - hgt - 4 : under };
  }
  return { x: rect.right - 6, y: middle };
}
