// Le clavier dans le tableau du faux Grist : une seule case à la fois est dans l'ordre de tabulation (la première de chaque tableau), les flèches vont de case en case,
// Début et Fin vont aux bouts de la ligne, Entrée ou Espace choisit la case (comme un clic : « les lignes qui ressemblent à celle-ci »).

const cellsOf = row => [...row.querySelectorAll('td.cell')];
const rowsOf = row => [...row.parentElement.querySelectorAll('tr.row')].filter(r => r.querySelector('td.cell'));

// La case qu'atteint la touche depuis `cell`, ou null.
export function neighbour(cell, key) {
  const row = cell.parentElement;
  const cells = cellsOf(row);
  const at = cells.indexOf(cell);
  if (key === 'ArrowRight') return cells[at + 1] || null;
  if (key === 'ArrowLeft') return cells[at - 1] || null;
  if (key === 'Home') return cells[0];
  if (key === 'End') return cells[cells.length - 1];
  if (key !== 'ArrowDown' && key !== 'ArrowUp') return null;
  const rows = rowsOf(row);
  const target = rows[rows.indexOf(row) + (key === 'ArrowDown' ? 1 : -1)];
  return target ? cellsOf(target)[at] || null : null;
}

export function installGridKeys(root) {
  root.addEventListener('keydown', e => {
    const cell = e.target.closest ? e.target.closest('td.cell[tabindex]') : null;
    if (!cell || e.target !== cell) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      cell.click();
      return;
    }
    const next = neighbour(cell, e.key);
    if (!next) return;
    e.preventDefault();
    cell.tabIndex = -1;
    next.tabIndex = 0;
    next.focus();
  });
}
