// Ce que « Valider » fera, en une liste de phrases : l'unique source du compteur (« 2 changements »), du récapitulatif de la fenêtre de validation et du message
// qui suit l'application. Chaque ligne est un changement que la personne reconnaît (« Masquer la colonne « Budget » de « Projets » pour le groupe « Stagiaires » »),
// pas une ligne de la table des règles de Grist.
import { choiceLabel, plural } from '../../acl/words/wording.js';
import { STRUCTURE_MEMO } from '../../acl/rules/structure.js';

export const changesText = n => (n ? plural(n, 'changement', 'changements') : 'Aucun changement');

const saidOf = row => row.sentence || row.why || (row.formula ? `selon « ${row.formula} »` : 'pour tout le monde');
const isStructure = row => row.memo === STRUCTURE_MEMO;

function addedText(row, { choices, people }) {
  const choice = row.choiceId && choices.get(row.choiceId);
  if (choice) return choiceLabel(choice, people);
  return isStructure(row) ? 'Réserver la structure du document aux propriétaires' : `Ajouter une règle (${row.target}) : ${saidOf(row)}`;
}

const removedText = row =>
  isStructure(row) ? 'Rouvrir la structure du document aux éditeurs' : `Retirer une règle (${row.target}) : ${saidOf(row)}`;

// Les changements que dit une ligne de la vue des règles : aucun (règle gardée), un, ou un par choix quand une règle en rassemble plusieurs.
function rowChanges(row, context) {
  const { choices, people } = context;
  if (row.status === 'keep') return [];
  // Le refus du reste (« rien sauf ça » sur une colonne) va avec le choix qui l'a posé : le choix le dit déjà, ce n'est pas un changement de plus.
  if (row.baseline && row.status === 'new') return [];
  const gathered = row.status === 'new' || row.status === 'mod' ? row.choiceIds.map(id => choices.get(id)).filter(Boolean) : [];
  // Une règle qui rassemble plusieurs choix « rien sauf ça » de lignes : un changement par choix.
  if (gathered.length > 1) return gathered.map(choice => ({ kind: row.status, text: choiceLabel(choice, people) }));
  // Une règle du document « rien sauf ça » à laquelle ce choix s'ajoute : on dit le choix, et qu'il s'ajoute à ce que la règle gardait déjà.
  if (row.status === 'mod' && gathered.length === 1) {
    return [{ kind: 'mod', text: `${choiceLabel(gathered[0], people)} (en plus de ce que la règle du document gardait déjà)` }];
  }
  if (row.status === 'new') return [{ kind: 'new', text: addedText(row, context) }];
  if (row.status === 'mod') return [{ kind: 'mod', text: `Modifier une règle (${row.target}) : ${row.was || saidOf(row)}` }];
  return [{ kind: 'del', text: removedText(row) }];
}

// Les changements que dit une vue des règles (ruleRows) : un par ligne qui change, dans l'ordre de la vue.
export const changesOfView = (view, { choices = new Map(), people = null } = {}) =>
  view.rows.flatMap(row => rowChanges(row, { choices, people }));

// `view` : store.rulesView() (déjà calculée par l'appelant, qui s'en sert aussi pour ses compteurs).
// Rend [{ kind: 'new' | 'mod' | 'del' | 'link' | 'restore', text }] dans l'ordre : retour à une sauvegarde, lien aux personnes, puis les règles.
export function changeList(store, view = store.rulesView()) {
  const { draft } = store.state;
  const people = store.people();
  const choices = new Map(draft.choices.map(c => [c.id, c]));
  const out = [];
  if (draft.restore) out.push({ kind: 'restore', text: `Revenir aux règles de la sauvegarde « ${draft.restore.name} »` });
  if (draft.link) {
    out.push({
      kind: 'link',
      text: `Relier la table « ${draft.link.tableId} » (colonne ${draft.link.lookupColId}) pour reconnaître les personnes`,
    });
  }
  out.push(...changesOfView(view, { choices, people }));
  return out;
}

// Les phrases pour une fenêtre : les huit premières, puis « … et N autres ».
export function changeLines(list, max = 8) {
  const shown = list.slice(0, max).map(c => `• ${c.text}`);
  if (list.length > max) shown.push(`• … et ${list.length - max} autre${list.length - max > 1 ? 's' : ''}`);
  return shown.join('\n');
}
