// Les mots de « Donner à B les mêmes droits que A » : le titre, le bilan de la fenêtre (ce qui se copie, ce qui ne se copie pas, ce que B a déjà) et le message du brouillon.
// Aucun DOM : des phrases à partir du plan (copy-rights.js) et de la comparaison des deux publics.
import { ruleSentence } from './phrase.js';
import { audienceLabel, listed, plural, quote } from './wording.js';

const nameOf = tableId => (tableId === '*' ? 'tout le document' : quote(tableId));

export const copyTitle = (from, to, people) => `Donner à ${audienceLabel(to, people)} les mêmes droits que ${audienceLabel(from, people)}`;

// Le mémo des règles copiées (Grist le montre lors d'un refus) : « Mêmes droits que le groupe « RH » pour le groupe « Stagiaires » ».
export const copyMemo = (from, to, people) => `Mêmes droits que ${audienceLabel(from, people)} pour ${audienceLabel(to, people)}`;

// « Projets (4), Budget (3), tout le document (1) » : combien de règles par table.
function byTable(items) {
  const counts = new Map();
  for (const { tableId } of items) counts.set(tableId, (counts.get(tableId) || 0) + 1);
  return [...counts].map(([tableId, n]) => `${nameOf(tableId)} (${n})`);
}

// Le bilan, en lignes pour la fenêtre : { summary, notCopied: [phrase], already, same }.
export function copyReport(plan, { from, to, people, differing = [] }) {
  const copied = plan.copies.length;
  const tables = new Set(plan.copies.map(c => c.tableId));
  const summary = copied
    ? `${plural(copied, 'règle copiée', 'règles copiées')} sur ${plural(tables.size, 'table', 'tables')} : ${listed(byTable(plan.copies))}.`
    : `Rien à copier : ${audienceLabel(from, people)} n'a aucune règle que ${audienceLabel(to, people)} n'ait pas déjà.`;
  const notCopied = plan.unread.map(({ tableId, colIds, source }) => {
    const said = ruleSentence(source, { tableId, colIds }, { people });
    const where = tableId === '*' ? 'document' : tableId;
    return said.understood
      ? `${quote(where)} : ${said.text.replace(/\.$/, '')} (formule que le widget ne sait pas réécrire)`
      : `${quote(where)} : formule écrite à la main (non lue par le widget)`;
  });
  const same = plan.same.length
    ? `${plural(plan.same.length, 'règle est déjà présente', 'règles sont déjà présentes')} chez ${audienceLabel(to, people)} : rien à ajouter pour elles.`
    : '';
  const touched = [...new Set(plan.copies.map(c => c.tableId))].filter(id => plan.own.get(id));
  const already = touched.length
    ? `${audienceLabel(to, people)} a déjà des règles sur ${listed(touched.map(nameOf))} : elles restent, les copies s'ajoutent à côté.`
    : '';
  const after = !copied
    ? ''
    : differing.length
      ? `Après la copie, ${audienceLabel(to, people)} et ${audienceLabel(from, people)} diffèrent encore sur ${listed(differing.slice(0, 6).map(nameOf))}${differing.length > 6 ? ` et ${differing.length - 6} autres` : ''} (règles que seul ${audienceLabel(to, people)} a, ou formules non copiées).`
      : `Après la copie, ${audienceLabel(to, people)} et ${audienceLabel(from, people)} ont les mêmes droits sur toutes les tables.`;
  return { summary, notCopied, same, already, after };
}

// Le message du brouillon, une fois la copie posée.
export function copiedNotice(plan, { from, to, people }) {
  const copied = plural(plan.copies.length, 'règle copiée', 'règles copiées');
  const left = plan.unread.length
    ? ` ${plural(plan.unread.length, 'règle ne se copie pas', 'règles ne se copient pas')} (formule écrite à la main).`
    : '';
  return {
    kind: plan.unread.length ? 'warn' : 'good',
    text: `${audienceLabel(to, people)} a maintenant les mêmes droits que ${audienceLabel(from, people)} : ${copied}.${left} Rien n'est appliqué avant « Valider ».`,
  };
}
