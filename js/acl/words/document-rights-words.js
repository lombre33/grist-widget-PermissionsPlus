// Les mots de « tout donner / tout retirer » : le texte du mémo des règles (que Grist montre lors d'un refus) et ce que le geste dit à la personne, au brouillon.
// Aucun DOM : des phrases à partir du plan (document-rights.js) et de ce que la vérification a trouvé.
import { DOC_RIGHTS } from '../rules/document-rights.js';
import { ruleSentence } from './phrase.js';
import { audienceLabel, listed, plural, quote } from './wording.js';

export const rightOf = key => DOC_RIGHTS.find(r => r.key === key);
const lower = text => text.charAt(0).toLowerCase() + text.slice(1);

// Le mémo : « Tout retirer « Lire » sur toutes les tables pour le groupe « Stagiaires » ».
export function gestureLabel(right, goal, audience, people) {
  const head = goal === 'give' ? 'Tout donner' : goal === 'take' ? 'Tout retirer' : 'Comme avant';
  return `${head} ${quote(rightOf(right).word)} sur toutes les tables pour ${audienceLabel(audience, people)}`;
}

// Une règle retirée ou changée, dite en une phrase : « Le groupe « Stagiaires » ne voit pas la table « Projets » (règle retirée). »
function touchedLine({ tableId, colIds, rule, after, whole }, people) {
  const said = ruleSentence(rule, { tableId, colIds }, { people }).text.replace(/\.$/, '');
  return `${said} (${whole ? 'règle retirée' : `droits changés : ${after}`})`;
}

// Ce qui reste hors d'atteinte : par table, les colonnes ou la table elle-même.
function unmetText(items) {
  const byTable = new Map();
  for (const { tableId, colId } of items) {
    if (!byTable.has(tableId)) byTable.set(tableId, new Set());
    if (colId) byTable.get(tableId).add(colId);
  }
  const names = [...byTable].map(([tableId, cols]) => (cols.size ? `« ${tableId} » (${[...cols].map(quote).join(', ')})` : quote(tableId)));
  return names.length > 6 ? `${names.slice(0, 6).join(', ')} et ${names.length - 6} autres` : listed(names);
}

// Le message du geste : { kind: 'good' | 'warn', text, lines } (`lines` : le détail, une phrase par règle retirée ou changée et par table où une règle est posée en tête).
export function gestureNotice({ right, goal, audience, people, plan, reach, unmet, capped }) {
  const word = quote(rightOf(right).word);
  const who = audienceLabel(audience, people);
  const tables = [...new Set(reach.map(r => r.tableId))];
  const lines = [
    ...plan.touched.map(t => touchedLine(t, people)),
    ...tables.map(id => `Règle posée en tête de ${quote(id)} : une règle plus précise y décidait avant la règle du document entier.`),
  ];
  const head =
    goal === 'clear'
      ? `« ${rightOf(right).word} » n'est plus réglé pour tout le document (${who})`
      : `${goal === 'give' ? 'Tout donner' : 'Tout retirer'} ${word} pour ${who}`;
  const parts = [];
  if (plan.touched.length)
    parts.push(plural(plan.touched.length, 'règle du groupe retirée ou changée', 'règles du groupe retirées ou changées'));
  if (goal !== 'clear' && !plan.kept) parts.push('1 règle sur tout le document');
  if (tables.length)
    parts.push(
      `${plural(reach.length, 'règle', 'règles')} en tête de ${listed(tables.slice(0, 4).map(quote))}${tables.length > 4 ? ` et ${tables.length - 4} autres` : ''}`,
    );
  const warnings = [];
  if (capped.length)
    warnings.push(
      `un lecteur n'ajoute, ne modifie et ne supprime jamais : ${listed(capped.map(k => lower(rightOf(k).word)))} ne change rien pour lui`,
    );
  if (unmet.length)
    warnings.push(
      `pas partout : ${unmetText(unmet)} ${unmet.length > 1 ? 'ne suivent' : 'ne suit'} pas, une règle plus précise l'emporte (voir « Règles d'accès »)`,
    );
  const text = `${head}${parts.length ? ` : ${parts.join(' · ')}` : ''}. Rien n'est appliqué avant « Valider ».${warnings.length ? ` Attention : ${warnings.join(' ; ')}.` : ''}`;
  return { kind: warnings.length ? 'warn' : 'good', text, lines };
}

export const alreadyText = (right, goal, audience, people) =>
  `« ${rightOf(right).word} » est déjà ${goal === 'give' ? 'donné' : 'retiré'} à ${audienceLabel(audience, people)} sur tout le document : rien à changer.`;
