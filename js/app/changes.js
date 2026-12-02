// Ce que « Valider » fera, en une liste de phrases : l'unique source du compteur (« 2 changements »), du récapitulatif de la fenêtre de validation et du message
// qui suit l'application. Chaque ligne est un changement que la personne reconnaît (« Masquer la colonne « Budget » de « Projets » pour le groupe « Stagiaires » »),
// pas une ligne de la table des règles de Grist.
import { choiceLabel } from '../acl/describe.js';
import { STRUCTURE_MEMO } from '../acl/structure.js';

const plural = (n, one, many) => `${n} ${n > 1 ? many : one}`;
export const changesText = n => (n ? plural(n, 'changement', 'changements') : 'Aucun changement');

// `view` : store.rulesView() (déjà calculée par l'appelant, qui s'en sert aussi pour ses compteurs).
// Rend [{ kind: 'new' | 'mod' | 'del' | 'link' | 'restore', text }] dans l'ordre : retour à une sauvegarde, lien aux personnes, puis les règles.
export function changeList(store, view = store.rulesView()) {
  const { state } = store;
  const people = store.people();
  const choices = new Map(state.draft.choices.map(c => [c.id, c]));
  const out = [];
  if (state.draft.restore) out.push({ kind: 'restore', text: `Revenir aux règles de la sauvegarde « ${state.draft.restore.name} »` });
  if (state.draft.link)
    out.push({
      kind: 'link',
      text: `Relier la table « ${state.draft.link.tableId} » (colonne ${state.draft.link.lookupColId}) pour reconnaître les personnes`,
    });
  for (const row of view.rows) {
    if (row.status === 'keep') continue;
    // Le refus du reste (« rien sauf ça » sur une colonne) va avec le choix qui l'a posé : le choix le dit déjà, ce n'est pas un changement de plus.
    if (row.baseline && row.status === 'new') continue;
    // Une règle qui rassemble plusieurs choix « rien sauf ça » de lignes : un changement par choix.
    const gathered = row.status === 'new' || row.status === 'mod' ? row.choiceIds.map(id => choices.get(id)).filter(Boolean) : [];
    if (gathered.length > 1) {
      out.push(...gathered.map(c => ({ kind: row.status, text: choiceLabel(c, people) })));
      continue;
    }
    // Une règle du document « rien sauf ça » à laquelle ce choix s'ajoute : on dit le choix, et qu'il s'ajoute à ce que la règle gardait déjà.
    if (row.status === 'mod' && gathered.length === 1) {
      out.push({ kind: 'mod', text: `${choiceLabel(gathered[0], people)} (en plus de ce que la règle du document gardait déjà)` });
      continue;
    }
    const said = row.sentence || row.why || (row.formula ? `selon « ${row.formula} »` : 'pour tout le monde');
    if (row.status === 'new') {
      const choice = row.choiceId && choices.get(row.choiceId);
      out.push({
        kind: 'new',
        text: choice
          ? choiceLabel(choice, people)
          : row.memo === STRUCTURE_MEMO
            ? 'Réserver la structure du document aux propriétaires'
            : `Ajouter une règle (${row.target}) : ${said}`,
      });
    } else if (row.status === 'mod') {
      out.push({ kind: 'mod', text: `Modifier une règle (${row.target}) : ${row.was || said}` });
    } else {
      out.push({
        kind: 'del',
        text: row.memo === STRUCTURE_MEMO ? 'Rouvrir la structure du document aux éditeurs' : `Retirer une règle (${row.target}) : ${said}`,
      });
    }
  }
  return out;
}

// Les phrases pour une fenêtre : les huit premières, puis « … et N autres ».
export function changeLines(list, max = 8) {
  const shown = list.slice(0, max).map(c => `• ${c.text}`);
  if (list.length > max) shown.push(`• … et ${list.length - max} autre${list.length - max > 1 ? 's' : ''}`);
  return shown.join('\n');
}
