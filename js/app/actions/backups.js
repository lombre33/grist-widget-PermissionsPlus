// Ce qu'une sauvegarde garde, en plus des règles d'avant : la description que la personne a écrite (comme le message d'un commit) et les changements appliqués juste après,
// en phrases. Aucun DOM. Une sauvegarde faite avant que le widget les garde n'a ni l'un ni l'autre : on le sait en lisant son contenu (`recordedChanges`).

export const NOTE_MAX = 140;
export const NO_DESCRIPTION = 'Sans description';
const KEPT_MAX = 100; // une table de plus de cent changements n'est pas lisible dans une ligne de sauvegarde : on garde les premiers et on compte le reste
const TEXT_MAX = 300;
const KINDS = new Set(['new', 'mod', 'del', 'link', 'restore', 'more']);

// Ce que la personne a écrit, sur une seule ligne et sans caractère de commande, d'espacement invisible ni de sens d'écriture (un texte qui change le sens de lecture
// se lirait à l'envers). Il est affiché plus tard comme du texte, jamais comme du HTML ; on le nettoie quand même pour qu'il se lise comme il a été tapé.
const HIDDEN = [
  [0x00, 0x1f], // commandes
  [0x7f, 0x9f], // commandes
  [0x61c, 0x61c], // marque de lettre arabe
  [0x200b, 0x200f], // espaces de largeur nulle, marques de sens
  [0x2028, 0x202e], // séparateurs de ligne et de paragraphe, sens d'écriture
  [0x2060, 0x206f], // joints, formats invisibles
  [0xfeff, 0xfeff], // marque d'ordre des octets
];
const isHidden = char => HIDDEN.some(([from, to]) => char.codePointAt(0) >= from && char.codePointAt(0) <= to);
export const cleanNote = text =>
  Array.from(String(text ?? ''), char => (isHidden(char) ? ' ' : char))
    .join('')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, NOTE_MAX);

// Le nom d'une sauvegarde dans la table : la description, ou « Sans description ».
export const noteTitle = text => cleanNote(text) || NO_DESCRIPTION;

// Les changements à garder avec la sauvegarde : { kind, text } en texte court, les cent premiers, puis une ligne qui compte le reste.
export function keptChanges(list) {
  const items = Array.isArray(list) ? list : [];
  const kept = items.slice(0, KEPT_MAX).map(({ kind, text }) => ({ kind, text: String(text ?? '').slice(0, TEXT_MAX) }));
  if (items.length > KEPT_MAX) {
    const rest = items.length - KEPT_MAX;
    kept.push({ kind: 'more', text: `… et ${rest} autre${rest > 1 ? 's' : ''}` });
  }
  return kept;
}

// Le contenu enregistré : les lignes des deux tables de règles (`before`, voir snapshot), les changements appliqués ensuite et leur nombre (la liste gardée peut être plus courte).
export const backupContent = (before, list) => ({
  ...before,
  changes: keptChanges(list),
  changeCount: Array.isArray(list) ? list.length : 0,
});

// Les changements gardés avec une sauvegarde : [{ kind, text }], ou null pour une sauvegarde plus ancienne (le contenu vient du document : on ne se fie à rien).
export function recordedChanges(content) {
  if (!content || !Array.isArray(content.changes)) return null;
  return content.changes
    .filter(c => c && typeof c.text === 'string' && KINDS.has(c.kind))
    .map(({ kind, text }) => ({ kind, text: text.slice(0, TEXT_MAX) }));
}

// Combien de changements cette application a faits : null pour une sauvegarde plus ancienne.
export function recordedCount(content) {
  const kept = recordedChanges(content);
  if (!kept) return null;
  return Number.isInteger(content.changeCount) && content.changeCount >= 0 ? content.changeCount : kept.length;
}

// Les sauvegardes, la plus récente en premier ; les modèles sont ailleurs.
export const backupsOf = items => items.filter(i => i.type === 'sauvegarde').sort((a, b) => String(b.date).localeCompare(String(a.date)));
