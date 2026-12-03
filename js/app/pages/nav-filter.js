// Le champ de recherche du volet de gauche : un seul champ filtre d'un coup les pages (et leurs tables), les tables sans page, les pages cachées et les tables cachées, et ne laisse que ce qui correspond.
// Un ou plusieurs mots, tous présents, sans tenir compte de la casse ni des accents. Sans DOM.

export const normalize = text =>
  String(text ?? '')
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();

// Rend un test « ce texte correspond-il ? » : vrai pour tout texte quand la recherche est vide.
export function matcher(query) {
  const words = normalize(query).split(/\s+/).filter(Boolean);
  return text => {
    const said = normalize(text);
    return words.every(word => said.includes(word));
  };
}

// Les lignes de l'arbre des pages qui correspondent : la page (son nom, ou une des tables qu'elle montre) ; ses pages parentes restent, pour que l'arbre se lise.
// `rows` : { page, depth, … } dans l'ordre de l'arbre, sans repli. Chaque ligne rendue est dépliée et dit si elle a encore des sous-pages parmi celles gardées.
export function filterPageRows(rows, matches) {
  const keep = rows.map(r => matches(r.page.name || 'Sans titre') || r.page.widgets.some(w => matches(w.tableId)));
  keep.forEach((kept, i) => {
    if (!kept) return;
    let depth = rows[i].depth;
    for (let j = i - 1; j >= 0 && depth > 0; j--)
      if (rows[j].depth < depth) {
        keep[j] = true;
        depth = rows[j].depth;
      }
  });
  const kept = rows.filter((_, i) => keep[i]);
  return kept.map((row, i) => ({ ...row, collapsed: false, hasChildren: Boolean(kept[i + 1] && kept[i + 1].depth > row.depth) }));
}

// Les pages cachées dont le nom ou une table cachée correspond.
export const filterHiddenPages = (list, matches) =>
  list.filter(h => matches(h.page.name || 'Sans titre') || (h.tables || []).some(matches));
