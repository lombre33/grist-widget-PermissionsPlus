// Ce qui doit survivre au rechargement du widget (Grist recharge le document après un changement de règles) :
// le brouillon et la vérification en attente. Gardé dans le navigateur, pour cet onglet seulement ; le widget marche sans.
const PREFIX = 'pp.';

export function keep(key, value) {
  try {
    if (value === null || value === undefined) window.sessionStorage.removeItem(PREFIX + key);
    else window.sessionStorage.setItem(PREFIX + key, JSON.stringify(value));
  } catch (e) { /* stockage refusé : le widget marche sans */ }
}

export function recall(key) {
  try {
    const text = window.sessionStorage.getItem(PREFIX + key);
    return text ? JSON.parse(text) : null;
  } catch (e) {
    return null;
  }
}
