// Les lignes qui répondent à une condition (« les lignes où Statut = Secret »), pour les montrer avant de poser la règle. Aucun DOM.
import { RowView, compileFormula } from '../formula/formula-eval.js';
import { parseFormula } from '../formula/formula-parse.js';

// Les identifiants des lignes qui répondent à une condition (« les lignes où Statut = Secret »), pour les montrer avant de poser la règle.
// `rows` : lignes telles que fetchRows les rend. Rend null si la condition ne se lit pas ou a besoin d'autre chose que de la ligne.
export function matchingRows(condition, rows, user) {
  let test;
  try {
    test = compileFormula(parseFormula(condition));
  } catch (e) {
    return null;
  }
  const ids = [];
  for (const row of rows) {
    try {
      if (test({ user, rec: new RowView(row), newRec: new RowView(row) })) ids.push(row.id);
    } catch (e) {
      return null;
    }
  }
  return ids;
}
