// Ce qui doit survivre au rechargement du widget (Grist recharge le document après un changement de règles) : le brouillon, les
// choix de l'aperçu, et la vérification en attente. Le brouillon et les choix de l'aperçu sont gardés dans le navigateur, par document :
// on peut fermer l'onglet et revenir. La vérification en attente reste à l'onglet. Le widget marche sans (stockage refusé).
const PREFIX = 'pp.';
const DURABLE = new Set(['draft', 'view']);
let scope = 'doc';

// Le nom du document : deux documents ne partagent pas leur brouillon.
export function setScope(name) { scope = String(name || 'doc').slice(0, 200); }

const where = key => (DURABLE.has(key) ? window.localStorage : window.sessionStorage);
const nameOf = key => `${PREFIX}${DURABLE.has(key) ? `${scope}.` : ''}${key}`;

export function keep(key, value) {
  try {
    if (value === null || value === undefined) where(key).removeItem(nameOf(key));
    else where(key).setItem(nameOf(key), JSON.stringify(value));
  } catch (e) { /* stockage refusé : le widget marche sans */ }
}

export function recall(key) {
  try {
    const text = where(key).getItem(nameOf(key));
    return text ? JSON.parse(text) : null;
  } catch (e) {
    return null;
  }
}
