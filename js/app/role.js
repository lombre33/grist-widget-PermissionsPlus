// Le rôle de la personne dans le document, lu sans rien écrire : seul un propriétaire peut poser des règles d'accès, et Grist ne rend pas les règles à un éditeur
// (il les voit comme absentes, sans erreur). Le widget le sait donc à l'ouverture, au lieu de le découvrir à « Valider ».
//
// La sonde est une écriture refusée (mesuré dans un vrai Grist, test/reel/role.test.mjs) : une règle qui vise une ressource qui n'existe pas. Grist la juge avant de rien
// enregistrer, et ne répond pas la même chose selon la personne : un propriétaire « ACLRule … refers to an invalid ACLResource » (le lot est jeté), un éditeur « Only owners
// can modify access rules », un lecteur « No write access ». Rien n'est écrit dans aucun cas : le numéro d'action du document ne bouge pas.
export const PROBE_ACTION = [
  'BulkAddRecord',
  '_grist_ACLRules',
  [null],
  { resource: [2147483000], aclFormula: [''], permissionsText: ['+R'], rulePos: [1], memo: [''] },
];

// Le rôle que dit la réponse de Grist : 'owner', 'editor', 'viewer', 'none' (le widget n'a pas l'accès complet), sinon 'unknown'.
export function roleFromError(error) {
  const text = String((error && error.message) || error || '');
  if (/invalid ACLResource/i.test(text)) return 'owner';
  if (/Only owners can modify access rules/i.test(text)) return 'editor';
  if (/No write access/i.test(text)) return 'viewer';
  if (/Access not granted/i.test(text)) return 'none';
  return 'unknown';
}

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
