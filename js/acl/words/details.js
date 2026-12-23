// Un message long se dit en deux temps : l'essentiel (ce qui se passe, ce qu'il faut faire), puis « Détails » (pourquoi, les numéros, la réponse de Grist).
// Il reste une seule chaîne, parce qu'il traverse des phrases qui l'entourent (« Rien n'a été appliqué : … », « Grist a refusé : … ») ; un séparateur de paragraphe marque la coupure.
// L'écran le coupe là (longText, dans js/ui/parts/basics.js) ; une info-bulle le montre d'un trait (wholeText).
const BREAK = '\u2029';

// `said` : ce qui se lit toujours ; `more` : ce qui se déplie.
export const detailed = (said, more) => `${said}${BREAK}${more}`;

// { said, more } ; `more` est vide quand le message n'a pas de détails.
export function splitDetails(text) {
  const [said, ...more] = String(text ?? '').split(BREAK);
  return { said, more: more.join(' ').trim() };
}

// Le message entier, d'un trait : une info-bulle ne se déplie pas.
export const wholeText = text => String(text ?? '').replaceAll(BREAK, ' ');

// Pour un message placé au milieu d'une phrase : l'essentiel seulement, sans le point final.
export const shortOf = text => splitDetails(text).said.replace(/\.$/, '');

// Plusieurs messages en un seul : les essentiels à la suite, puis leurs détails.
export function joinTexts(texts) {
  const parts = texts.map(splitDetails);
  const said = parts.map(p => p.said).join('\n');
  const more = parts.map(p => p.more).filter(Boolean);
  return more.length ? detailed(said, more.join(' ')) : said;
}

// Ajoute une phrase à l'essentiel, avant la coupure.
export function withSentence(text, sentence) {
  const { said, more } = splitDetails(text);
  return more ? detailed(`${said} ${sentence}`, more) : `${said} ${sentence}`;
}
