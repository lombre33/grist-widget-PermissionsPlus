// Le rôle de la personne dans le document, lu sans rien écrire : seul un propriétaire peut poser des règles d'accès, et Grist ne rend pas les règles à un éditeur
// (il les voit comme absentes, sans erreur). Le widget le sait donc à l'ouverture, au lieu de le découvrir à « Valider ». La sonde elle-même : grist/role-probe.js.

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
        "Grist ne montre pas les règles d'accès à un éditeur : l'aperçu ne prend pas en compte celles qui existent déjà dans le document, et « Valider » est désactivé. Demandez à un propriétaire de régler les permissions, ou de vous donner ce rôle.",
    };
  if (role === 'viewer')
    return {
      text: 'Vous êtes en lecture seule sur ce document : vous pouvez essayer, pas appliquer.',
      detail: "Seul un propriétaire peut poser des règles d'accès. Les règles existantes sont lues ; « Valider » est désactivé.",
    };
  return null;
}

// Pourquoi « Valider » est éteint, quand il y a un brouillon : une personne qui a posé un changement doit toujours savoir ce qui l'empêche et comment le lever (une règle cassée à réparer,
// des règles à annuler, un rôle qui ne peut pas appliquer). Un bouton éteint sans un mot ne dit pas à quelqu'un qu'il y a quelque chose à faire. Les obstacles viennent de
// checkBeforeApply (js/app/actions/apply.js) ; ici s'ajoutent le rôle et l'application en cours.
const ROLE = {
  code: 'role',
  text: 'Seul un propriétaire peut appliquer des règles. Demandez à un propriétaire du document de valider, ou de vous donner ce rôle (menu « Partager » de Grist).',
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

// Ce que Grist répond quand il refuse, dit en français avec le geste à faire.
export function friendlyGristError(message) {
  const text = String(message || '')
    .replace(/\s+/g, ' ')
    .trim();
  if (/Only owners can modify access rules/i.test(text))
    return "Seul un propriétaire du document peut changer les règles d'accès. Demandez à un propriétaire de valider, ou de vous donner ce rôle (menu « Partager » de Grist).";
  if (/No write access/i.test(text)) return "Vous n'avez qu'un accès en lecture seule à ce document : rien ne peut y être écrit.";
  if (/Access not granted|Current access level/i.test(text))
    return "Le widget n'a pas l'accès complet au document. Dans le panneau de droite de Grist, sous « Widget personnalisé », réglez le niveau d'accès sur « Accès complet au document ».";
  const stale = /Invalid tables in rules: ?([^"]*)/i.exec(text);
  if (stale)
    return `Une règle du document vise une table qui n'existe plus (${stale[1].trim() || 'inconnue'}) : Grist refuse alors tout changement de règles. Ouvrez « Règles d'accès », cliquez sur « Réparer les règles cassées », puis « Valider ».`;
  const link = /Invalid columns in User Attribute rules: ?([^"]*)/i.exec(text);
  if (link)
    return `Le lien vers la table des personnes vise une table ou une colonne qui n'existe plus (${link[1].trim() || 'inconnue'}) : Grist refuse alors tout changement de règles. Ouvrez « Règles d'accès », cliquez sur « Réparer les règles cassées », puis « Valider » ; reliez ensuite la bonne table dans « Types d'utilisateurs ».`;
  const order = /ACLRule (\d+) invalid because listed after default rule/i.exec(text);
  if (order)
    return `Grist refuse l'ordre des règles : la règle n° ${order[1]} se trouve après la règle « Tous les autres » de sa liste, qui doit rester la dernière (une règle sans condition répond à tout le monde, ce qui la suit ne servirait jamais). Rien n'a été modifié. Ouvrez « Règles d'accès », remontez cette règle au-dessus de « Tous les autres » (ou retirez-la), puis refaites votre changement.`;
  if (/Blocked by (full )?structure access rules/i.test(text))
    return 'Une règle du document réserve la structure (tables, colonnes, pages) aux propriétaires : seul un propriétaire peut le faire.';
  return text.slice(0, 400);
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
