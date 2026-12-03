// Ce qui doit survivre au rechargement du widget (Grist recharge le document après un changement de règles) : le brouillon, les
// choix de l'aperçu, et la vérification en attente. Tout reste dans `sessionStorage` (propre à l'onglet, effacé à sa fermeture) : le brouillon
// porte des adresses e-mail et des valeurs de cellules, qui ne doivent pas rester dans le navigateur ni être lisibles par un autre widget du
// même domaine. Le widget marche sans (stockage refusé).
const PREFIX = 'pp.';
const PER_DOC = new Set(['draft', 'view']);
let scope = 'doc';

// Le nom du document : deux documents ne partagent pas leur brouillon.
export function setScope(name) {
  scope = String(name || 'doc').slice(0, 200);
}

const where = () => window.sessionStorage;
const nameOf = key => `${PREFIX}${PER_DOC.has(key) ? `${scope}.` : ''}${key}`;

export function keep(key, value) {
  try {
    if (value === null || value === undefined) where().removeItem(nameOf(key));
    else where().setItem(nameOf(key), JSON.stringify(value));
  } catch (e) {
    /* stockage refusé : le widget marche sans */
  }
}

export function recall(key) {
  try {
    const text = where().getItem(nameOf(key));
    return text ? JSON.parse(text) : null;
  } catch (e) {
    return null;
  }
}
