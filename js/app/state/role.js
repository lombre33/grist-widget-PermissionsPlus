// Le rôle de la personne dans le document, lu sans rien écrire : seul un propriétaire peut poser des règles d'accès, et Grist ne rend pas les règles à un éditeur
// (il les voit comme absentes, sans erreur). Le widget le sait donc à l'ouverture, au lieu de le découvrir à « Valider ». La sonde elle-même : grist/role-probe.js.

import { detailed } from '../../acl/words/details.js';

// Seul un propriétaire applique des règles ; « unknown » (réponse qu'on ne sait pas lire) ne bloque pas : Grist tranchera à « Valider ».
export const canApplyRules = role => role === 'owner' || role === 'unknown' || !role;
// Un éditeur ne lit pas les règles du document (les tables _grist_ACL* lui sont rendues vides) : ce qu'il voit n'est pas le document.
export const canReadRules = role => role !== 'editor';

// Le bandeau, en une phrase ; le détail va dans l'infobulle.
export function roleBanner(role) {
  if (role === 'editor')
    return {
      text: 'Seul un propriétaire peut régler les permissions de ce document. Vous pouvez essayer, pas appliquer.',
      detail:
        "Grist ne montre pas les règles d'accès à un éditeur : l'aperçu ignore celles du document, et « Valider » est éteint. Demandez à un propriétaire de régler les permissions, ou de vous donner ce rôle.",
    };
  if (role === 'viewer')
    return {
      text: 'Vous êtes en lecture seule sur ce document : vous pouvez essayer, pas appliquer.',
      detail: "Seul un propriétaire peut poser des règles d'accès. Les règles existantes sont lues ; « Valider » est éteint.",
    };
  return null;
}

// Pourquoi « Valider » est éteint, quand il y a un brouillon : une personne qui a posé un changement doit toujours savoir ce qui l'empêche et comment le lever (une règle cassée à réparer,
// des règles à annuler, un rôle qui ne peut pas appliquer). Un bouton éteint sans un mot ne dit pas à quelqu'un qu'il y a quelque chose à faire. Les obstacles viennent de
// checkBeforeApply (js/app/actions/apply.js) ; ici s'ajoutent le rôle et l'application en cours.
const ROLE = {
  code: 'role',
  text: 'Seul un propriétaire peut appliquer des règles. Demandez-lui de valider, ou de vous donner ce rôle (menu « Partager » de Grist).',
  short: 'seul un propriétaire peut appliquer des règles',
  fix: null,
};
const BUSY = {
  code: 'busy',
  text: 'Une application est en cours : attendez le message « Appliqué ». Si rien ne bouge depuis une minute, rechargez la page.',
  short: 'une application est en cours',
  fix: null,
};

// Le premier obstacle à « Valider » (`{ code, text, short, fix, more }`), ou null s'il n'y en a pas ou s'il n'y a rien à valider (le bouton est alors éteint sans que ce soit un problème).
// `more` : combien d'autres obstacles suivent.
export function blockedBy(store, check) {
  if (!store.isDirty()) return null;
  if (!store.canApply()) return { ...ROLE, more: 0 };
  if (store.state.busy) return { ...BUSY, more: 0 };
  const [first, ...rest] = check.issues;
  return first ? { ...first, more: rest.length } : null;
}

// La courte version, pour la barre du bas : « … (et 1 autre) ».
export const shortReason = why => `${why.short}${why.more ? ` (et ${why.more} autre${why.more > 1 ? 's' : ''})` : ''}`;

// Chaque refus que Grist peut opposer à un changement de règles (lu dans grist-core : ACLRuleCollection, ACLRulesReader, GranularAccess, predicate_formula.py ; mesuré dans Grist 1.7.23
// pour les formules), dit en français avec le geste à faire. Le widget pose ses règles pour que ces refus n'arrivent pas, et dit d'avance (checkBeforeApply) ceux qu'il peut prévoir ;
// ceux-ci sont le filet : « Valider » ne montre jamais le texte anglais de Grist tout seul. `N` : le numéro d'une ligne de règle ou de liste dans le document.
// Chacun dit d'abord le fait et le geste ; le reste est dans ses « Détails » (words/details.js).
const NOTHING_CHANGED = "Rien n'a été modifié.";
const RELOAD = 'Rechargez la page du widget (vos changements en cours sont gardés), puis refaites « Valider ».';
const REPAIR = "Ouvrez « Règles d'accès » et cliquez sur « Réparer les règles cassées ».";
const REFUSALS = [
  [
    /Only owners can modify access rules/i,
    () =>
      "Seul un propriétaire du document peut changer les règles d'accès. Demandez à un propriétaire de valider, ou de vous donner ce rôle (menu « Partager » de Grist).",
  ],
  [/No write access/i, () => "Vous n'avez qu'un accès en lecture seule à ce document : rien ne peut y être écrit."],
  [
    /Access not granted|Current access level/i,
    () =>
      "Le widget n'a pas l'accès complet au document. Dans le panneau de droite de Grist, sous « Widget personnalisé », réglez le niveau d'accès sur « Accès complet au document ».",
  ],
  [
    /Access rules cannot be changed with this credential/i,
    () =>
      "Ce document est ouvert avec un lien ou une clé qui ne permet pas de changer les règles d'accès. Ouvrez-le avec votre compte de propriétaire. " +
      NOTHING_CHANGED,
  ],
  [
    /Invalid tables in rules: ?([^"]*)/i,
    m =>
      detailed(
        `Une règle du document vise une table qui n'existe plus : Grist refuse tout changement de règles. ${REPAIR}`,
        `Table disparue : ${m[1].trim() || 'inconnue'}. Une fois les règles réparées, refaites « Valider ».`,
      ),
  ],
  [
    /Invalid columns in User Attribute rules: ?([^"]*)/i,
    m =>
      detailed(
        `Le lien vers la table des personnes vise une table ou une colonne qui n'existe plus : Grist refuse tout changement de règles. ${REPAIR}`,
        `Disparue : ${m[1].trim() || 'inconnue'}. Une fois les règles réparées, refaites « Valider », puis reliez la bonne table dans « Types d'utilisateurs ».`,
      ),
  ],
  [
    /Invalid columns in rules for table ([^:]+): ?([^"]*)/i,
    m =>
      detailed(
        `Une règle du document vise des colonnes qui n'existent plus dans la table « ${m[1].trim()} » : Grist refuse tout changement de règles. ${REPAIR}`,
        `Colonnes disparues : ${m[2].trim() || 'inconnues'}. ${NOTHING_CHANGED} Une fois les règles réparées, refaites « Valider ».`,
      ),
  ],
  [
    /ACLRule (\d+) invalid because listed after default rule/i,
    m =>
      detailed(
        `Grist refuse l'ordre des règles. ${NOTHING_CHANGED} Dans « Règles d'accès », remontez la règle n° ${m[1]} au-dessus de « Tous les autres », ou retirez-la, puis refaites votre changement.`,
        '« Tous les autres » doit rester la dernière règle de sa liste : une règle sans condition répond à tout le monde, ce qui la suit ne servirait jamais.',
      ),
  ],
  [
    /ACLRule (\d+) refers to an invalid ACLResource/i,
    m =>
      detailed(
        `Les règles du document ne sont plus celles que le widget a lues. ${NOTHING_CHANGED} ${RELOAD}`,
        `La règle n° ${m[1]} renvoie vers une liste qui n'existe plus : elle a été modifiée ailleurs, ou dans la page « Règles d'accès » de Grist.`,
      ),
  ],
  [
    /Duplicate ACLResource (\d+)/i,
    m =>
      detailed(
        `Grist refuse deux listes de règles pour la même table et les mêmes colonnes. ${NOTHING_CHANGED} ${RELOAD}`,
        `Liste n° ${m[1]}. Si vous venez de valider ou de changer les règles ailleurs, le widget travaille sur des règles périmées : recharger suffit. Sinon, ouvrez « Règles d'accès » et regroupez ces règles dans une seule liste.`,
      ),
  ],
  [
    /Invalid duplicate default rule for ([^"]*)/i,
    m =>
      `Une liste de règles de « ${m[1].trim()} » aurait deux règles « Tous les autres » : Grist n'en accepte qu'une. ${NOTHING_CHANGED} Retirez l'une des deux dans « Règles d'accès ».`,
  ],
  [
    /Invalid rule for tableId \*, colIds ([^"]*)/i,
    m =>
      detailed(
        `Grist refuse une règle « toutes les tables » limitée à des colonnes. ${NOTHING_CHANGED} Ouvrez « Règles d'accès » pour la corriger ou la retirer.`,
        `Colonnes visées : ${m[1].trim()}. Les colonnes se règlent table par table.`,
      ),
  ],
  [
    /ACLRule (\d+) invalid; user attributes must be on the default resource/i,
    m =>
      detailed(
        `Le lien vers la table des personnes n'est pas au bon endroit dans les règles. ${NOTHING_CHANGED} Reliez de nouveau la table dans « Types d'utilisateurs ».`,
        `Ce lien (règle n° ${m[1]}) doit se trouver dans la liste « toutes les tables » : Grist le refuse ailleurs. Il se lit dans « Règles d'accès », section « Propriétés de l'utilisateur ».`,
      ),
  ],
  [
    /User attribute rule (\d+) is invalid/i,
    m =>
      `Le lien vers la table des personnes (règle n° ${m[1]}) est incomplet : il lui manque un nom, une table ou une colonne. ${NOTHING_CHANGED} Reliez de nouveau la table dans « Types d'utilisateurs ».`,
  ],
  [
    /ACLRule (\d+) invalid because missing its parsed formula/i,
    m =>
      `Grist n'a pas pu lire la formule de la règle n° ${m[1]}. ${NOTHING_CHANGED} Ouvrez « Règles d'accès » : la formule de cette règle est à corriger ou à retirer.`,
  ],
  [
    /Invalid permissions specification \\?"?([^"\\]*)/i,
    m =>
      detailed(
        `Grist ne comprend pas les droits « ${m[1].trim()} ». ${NOTHING_CHANGED} Corrigez cette règle dans « Règles d'accès ».`,
        "Les droits s'écrivent avec + ou - suivi des lettres C, R, U, D, S (par exemple « -U » ou « +R-CUD »).",
      ),
  ],
  [
    /Unknown variable '([^']*)'/i,
    m =>
      detailed(
        `Grist ne connaît pas « ${m[1]} » dans la formule d'une règle. ${NOTHING_CHANGED} Annulez le dernier changement, ou corrigez la condition.`,
        'Une condition ne parle que de la ligne (« $Colonne » ou « rec.Colonne »), de la personne (« user… ») et de OWNER, EDITOR, VIEWER.',
      ),
  ],
  [
    /SyntaxError|Unsupported syntax|Can't use chained comparisons/i,
    m =>
      detailed(
        `Grist ne sait pas lire la formule d'une règle. ${NOTHING_CHANGED} Annulez le dernier changement, ou corrigez la condition dans « Règles d'accès ».`,
        `Réponse de Grist : ${m.input.replace(/^.*?(SyntaxError)/i, '$1').slice(0, 160)}. Un nombre négatif s'écrit « 0 - 3 » (pas « -3 »), une colonne dont le nom commence par un accent « rec.État » (pas « $État »), et les comparaisons ne se chaînent pas.`,
      ),
  ],
  [
    /Blocked by (full )?structure access rules/i,
    () =>
      detailed(
        `Le widget ne peut pas créer la table des sauvegardes. ${NOTHING_CHANGED} Appliquez sans sauvegarde (« Autres options… »), ou changez la règle « Structure » dans « Règles d'accès ».`,
        "Une règle du document réserve la structure (tables, colonnes, pages) à certaines personnes, et vous n'en faites pas partie.",
      ),
  ],
];

// La traduction d'un refus connu de Grist, ou null.
export function knownRefusal(message) {
  const text = String(message || '')
    .replace(/\s+/g, ' ')
    .trim();
  for (const [pattern, say] of REFUSALS) {
    const found = pattern.exec(text);
    if (found) return say(found);
  }
  return null;
}

// Ce que Grist répond quand il refuse, dit en français avec le geste à faire (le texte lui-même quand on ne le connaît pas).
export function friendlyGristError(message) {
  const text = String(message || '')
    .replace(/\s+/g, ' ')
    .trim();
  return knownRefusal(text) || text.slice(0, 400);
}

// Un refus qu'on ne connaît pas : jamais le texte anglais de Grist tout seul, mais ce qu'on sait (rien n'a été modifié) et quoi faire.
export function unknownRefusal(message) {
  const text = String(message || '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 300);
  return `Grist a refusé ces changements (« ${text} »). ${NOTHING_CHANGED} Rechargez la page et recommencez ; si le refus se répète, notez ce message pour le signaler.`;
}

// Le message quand le document ne se lit pas du tout : presque toujours un accès insuffisant du widget, dont le réglage est dans le panneau de droite de Grist.
export function loadErrorText(message) {
  const text = String(message || '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 200);
  const said = friendlyGristError(text);
  if (said !== text) return said;
  return `Impossible de lire le document (${text}). Vérifiez que le widget a l'accès complet : panneau de droite de Grist, « Widget personnalisé », niveau d'accès « Accès complet au document ».`;
}
