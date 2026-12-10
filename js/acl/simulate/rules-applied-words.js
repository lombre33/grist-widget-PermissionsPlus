// Les phrases des pastilles de ce qui est caché ou limité (voir rules-applied.js) : « Colonne Salaire cachée », « Ligne n° 2 non modifiable », « Lignes où Statut = « Secret » cachées ».
// Aucun DOM : de simples phrases à partir d'un élément { scope, effect, colId, rowId, condition… }.
const EFFECT_WORD = { hide: 'cachées', noupdate: 'non modifiables', nodelete: 'non supprimables', nocreate: 'sans ajout' };
const EFFECT_ONE = { hide: 'cachée', noupdate: 'non modifiable', nodelete: 'non supprimable', nocreate: 'sans ajout' };

const ONLY_WORD = { onlyread: 'Visible seulement', onlyupdate: 'Modifiable seulement', onlydelete: 'Supprimable seulement' };

// Ce qui limite une colonne à certaines lignes : les lignes où la règle s'applique quand on sait les dire, sinon « sur certaines lignes ».
const partialText = item =>
  item.conditionText ? ` (sur les lignes où ${item.conditionText})` : item.partial ? ' (sur certaines lignes)' : '';

// La phrase d'une pastille : « Colonne Salaire cachée », « Ligne n° 2 non modifiable », « Lignes où Statut = « Secret » cachées » ; « Modifiable seulement : colonne Note » pour un « rien sauf ça ».
export function itemText(item) {
  if (ONLY_WORD[item.effect]) {
    const where =
      item.scope === 'column'
        ? `colonne ${item.colId}${partialText(item)}`
        : item.rowId
          ? `ligne n° ${item.rowId}`
          : `lignes où ${item.conditionText || item.condition}`;
    return `${ONLY_WORD[item.effect]} : ${where}`;
  }
  if (item.scope === 'column') return `Colonne ${item.colId} ${EFFECT_ONE[item.effect]}${partialText(item)}`;
  if (item.rowId) return `Ligne n° ${item.rowId} ${EFFECT_ONE[item.effect]}`;
  return `Lignes où ${item.conditionText || item.condition} ${EFFECT_WORD[item.effect]}`;
}
export { EFFECT_ONE, EFFECT_WORD };
