// « Rien sauf ça » : le miroir des icônes qui retirent un droit. Sur une colonne ou des lignes, au lieu de retirer un droit à cet endroit, on le retire partout
// ailleurs sur la table pour le type d'utilisateur regardé : « Voir » (seul cet endroit reste visible), « Modifier », « Supprimer ».
// Aucun DOM, aucune règle ici : de simples tables et de petites fonctions, essayables sans navigateur (test/seulement.test.mjs).
//
// Deux façons d'écrire la même idée en règles Grist, mesurées dans un vrai Grist 1.7.22 (test/reel/seulement.test.mjs) :
//  - des lignes : une seule règle de refus, sur le contraire de la condition (`who and not (condition)`). Rien n'est accordé : une règle du document qui refuse déjà ces lignes
//    garde la main, et une ligne ajoutée plus tard qui ne correspond pas est refusée aussi (le plus sûr : ce qu'on n'a pas nommé reste fermé) ;
//  - une colonne : un droit accordé à la colonne (règle de colonne, au-dessous de celles qui y sont déjà) et, sur la table entière, le refus de ce droit pour tout le reste.
//    Une colonne ajoutée plus tard tombe sur ce refus : elle reste fermée.

// Pour chaque effet : la lettre du droit gardé à l'endroit choisi, et ce que le choix refuse ailleurs selon ce qu'il vise (comme les droits retirés par `hide`,
// `noupdate` et `nodelete` dans draft.js : voir = lecture, ajout, modification, suppression pour des lignes ; lecture et modification pour une colonne).
export const ONLY = {
  onlyread: { letter: 'R', rows: '-CRUD', column: '-RU', mirror: 'hide' },
  onlyupdate: { letter: 'U', rows: '-U', column: '-U', mirror: 'noupdate' },
  onlydelete: { letter: 'D', rows: '-D', mirror: 'nodelete' },
};

export const isOnly = effect => Object.hasOwn(ONLY, effect);

// Un choix « rien sauf ça » sait-il s'écrire ? (une colonne n'a ni ajout ni suppression : seules les lignes se suppriment)
export const isOnlyChoice = choice =>
  isOnly(choice.effect) && (choice.scope === 'rows' || choice.scope === 'column') && Boolean(ONLY[choice.effect][choice.scope]);

// L'effet de refus qui lui répond (« Voir » ↔ « Cacher »…), et l'inverse.
export const OPPOSITE = {
  onlyread: 'hide',
  onlyupdate: 'noupdate',
  onlydelete: 'nodelete',
  hide: 'onlyread',
  noupdate: 'onlyupdate',
  nodelete: 'onlydelete',
};
export const ONLY_OF_DENIAL = { hide: 'onlyread', noupdate: 'onlyupdate', nodelete: 'onlydelete' };

// Les droits (lettres C R U D) refusés par un texte de droits comme « -CRUD ».
const lettersOf = text => [...String(text).replace(/^-/, '')];

// Ce que le reste de la table refuse, pour les choix « rien sauf ça » de colonnes d'un même public : l'union de ce que chacun refuse, dans l'ordre de Grist, comme « -RU ».
// null quand il n'y a rien à refuser.
export function baselinePermissions(columnChoices) {
  const letters = new Set(columnChoices.flatMap(choice => lettersOf(ONLY[choice.effect].column)));
  const text = [...'CRUD'].filter(l => letters.has(l)).join('');
  return text ? `-${text}` : null;
}

// Le contraire d'une condition de ligne, ou de plusieurs (« A ou B » : on garde les lignes qui répondent à l'une ou l'autre) : `not (A)` ou `not ((A) or (B))`.
export function complementOf(conditions) {
  const list = conditions.map(c => String(c).trim()).filter(Boolean);
  if (!list.length) return null;
  return list.length === 1 ? `not (${list[0]})` : `not (${list.map(c => `(${c})`).join(' or ')})`;
}

// Le texte entre parenthèses d'un `not (…)` quand la parenthèse ouverte après « not » se ferme tout à la fin (pas `not (a) or (b)`) ; null sinon.
export function unwrapNot(condition) {
  const text = String(condition || '').trim();
  const open = /^not \(/.exec(text);
  if (!open || !text.endsWith(')')) return null;
  let depth = 1;
  let quote = '';
  for (let i = open[0].length; i < text.length; i++) {
    const ch = text[i];
    if (quote) {
      if (ch === '\\') i++;
      else if (ch === quote) quote = '';
    } else if (ch === '"' || ch === "'") quote = ch;
    else if (ch === '(') depth++;
    else if (ch === ')' && --depth === 0) return i === text.length - 1 ? text.slice(open[0].length, -1) : null;
  }
  return null;
}
