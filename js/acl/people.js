// La personne telle que Grist la donne aux règles (`user`) : accès, adresse, connexion, et sa fiche dans la
// table des personnes quand une règle d'attribut la lie à son adresse (app/server/lib/GranularAccess.ts,
// getUser). Une personne absente de la table reçoit la fiche vide de Grist, dont toute colonne vaut None :
// c'est ce qui fait marcher « user.Personne.Email is None ».
import { EMPTY_ROW, RowView } from './formula-eval.js';

export const ACCESS = { owners: 'owners', editors: 'editors', viewers: 'viewers' };

// `link` : { attrName, tableId, lookupColId, charId } ; `rowsOf(tableId)` : lignes [{ id, values }].
// Grist donne à une personne non connectée le compte « Anonymous » (anon@getgrist.com) : ses règles peuvent donc lire
// user.Email et user.Name sans erreur, comme pour n'importe qui (vérifié dans un vrai Grist).
export const ANONYMOUS = { email: 'anon@getgrist.com', name: 'Anonymous' };

export function buildUser({ access, email = null, name = null, loggedIn = true }, link, rowsOf) {
  if (!loggedIn) {
    email = email || ANONYMOUS.email;
    name = name || ANONYMOUS.name;
  }
  if (name === null && email) name = String(email).split('@')[0]; // le nom du profil n'est pas connu : l'adresse en tient lieu
  const user = { Access: access, Email: email, Name: name, IsLoggedIn: loggedIn, UserID: loggedIn ? 1 : null, LinkKey: {}, Origin: null };
  if (!link) return user;
  const wanted = String(user[link.charId] ?? '');
  let found = null;
  if (wanted) {
    const noCase = link.charId === 'Email';
    const same = v => (noCase ? String(v ?? '').toLowerCase() === wanted.toLowerCase() : String(v ?? '') === wanted);
    found = rowsOf(link.tableId).find(r => same(r.values[link.lookupColId])) || null;
  }
  user[link.attrName] = found ? new RowView({ id: found.id, ...found.values }) : EMPTY_ROW;
  return user;
}

// Les trois profils particuliers que la personne veut pouvoir essayer, plus une personne de la table.
export const anonymousUser = (link, rowsOf) => buildUser({ access: null, loggedIn: false }, link, rowsOf);
export const outsiderUser = (link, rowsOf) =>
  buildUser({ access: 'editors', email: 'inconnu@exemple.invalid', name: 'Personne inconnue' }, link, rowsOf);
