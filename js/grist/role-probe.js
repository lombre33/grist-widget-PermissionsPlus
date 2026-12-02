// La sonde du rôle : demander à Grist qui on est, sans rien écrire.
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
