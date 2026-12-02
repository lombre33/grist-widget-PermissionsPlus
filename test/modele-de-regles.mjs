// Un modèle de règles pour les essais, depuis la liste telle qu'on la lit dans Grist : `rules` = [tableId, colIds, aclFormula, permissionsText] dans l'ordre du document.
// `link` : l'attribut utilisateur qui relie la personne à la table des personnes (posé en première règle, comme Grist), ou rien.
import { readModel } from '../js/acl/rules/model.js';

export function modelOfRules(rules, link = null) {
  const keys = [...new Set(rules.map(r => `${r[0]}|${r[1]}`))];
  const resources = keys.map((k, i) => ({ id: i + 1, tableId: k.split('|')[0], colIds: k.split('|')[1] }));
  const rows = rules.map(([tableId, colIds, aclFormula, permissionsText], i) => ({
    id: i + 1,
    resource: keys.indexOf(`${tableId}|${colIds}`) + 1,
    aclFormula,
    permissionsText,
    rulePos: i + 2,
  }));
  if (link) rows.push({ id: 99, rulePos: 1, userAttributes: JSON.stringify(link) });
  return readModel(resources, rows);
}
