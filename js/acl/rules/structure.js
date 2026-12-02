// La structure du document (tables, colonnes, formules, pages) : qui peut la changer. C'est le droit « S » des règles d'accès de Grist, que seule la ressource du
// document entier (`*` / `*`) porte. Par défaut les éditeurs l'ont. Une règle `user.Access != OWNER` avec `-S` le réserve aux propriétaires ; c'est le choix que ce
// widget sait lire (l'état du document), poser et retirer, et dont il dit les conséquences aux gens.
//
// Mesuré dans un vrai Grist (test/reel/structure.test.mjs) : sans cette règle, un éditeur ajoute une colonne de formule `=$Salaire` et lit ainsi une colonne que les
// règles lui cachent ; avec elle, ajouter une colonne ou une formule, changer un type, renommer, ajouter ou supprimer une table, créer une page sont refusés
// (« Blocked by full structure access rules »), mais une colonne de formule déjà ajoutée reste lisible.
import { Ruler } from '../simulate/ruler.js';
import { parsePermissions } from './permissions.js';

export const STRUCTURE_MEMO = 'Permissions+ : structure réservée aux propriétaires';
export const LOCK_FORMULA = 'user.Access != OWNER';

// La règle que le widget pose : tout ce qui n'est pas propriétaire perd le droit de changer la structure.
export const lockRule = () => ({
  id: null,
  aclFormula: LOCK_FORMULA,
  permissionsText: '-S',
  memo: STRUCTURE_MEMO,
  origin: 'draft',
  tree: ['Not', ['Eq', ['Attr', ['Name', 'user'], 'Access'], ['Name', 'OWNER']]],
});

const sameFormula = (a, b) =>
  String(a || '')
    .replace(/\s+/g, ' ')
    .trim() === b;
const docResource = model => model.resources.find(r => r.tableId === '*' && r.colIds === '*');
const roleUser = access => ({
  Access: access,
  Email: 'role@exemple.invalid',
  Name: 'role',
  IsLoggedIn: true,
  UserID: 1,
  LinkKey: {},
  Origin: null,
});

// L'état de la structure dans un modèle de règles : le droit de chaque rôle, la règle standard du widget si elle y est, et les autres règles du document qui touchent à ce droit.
export function structureState(model) {
  const ruler = new Ruler(model);
  const of = access => ruler.schemaAccess({ user: roleUser(access) });
  const rules = (docResource(model) || { rules: [] }).rules.filter(r => !r.disabled);
  const touches = r => {
    try {
      return parsePermissions(r.permissionsText).schemaEdit !== '';
    } catch (e) {
      return false;
    }
  };
  const standard =
    rules.find(r => touches(r) && sameFormula(r.aclFormula, LOCK_FORMULA) && parsePermissions(r.permissionsText).schemaEdit === 'deny') ||
    null;
  // Les autres règles qui touchent à ce droit, hors celle qui le donne à tous les propriétaires (la règle de départ de Grist).
  const custom = rules.filter(r => touches(r) && r !== standard && !sameFormula(r.aclFormula, 'user.Access == OWNER'));
  const editors = of('editors');
  return { owners: of('owners'), editors, viewers: of('viewers'), standard, custom, locked: editors === 'deny' };
}

// Y a-t-il, dans le modèle, une règle qui retire la lecture à quelqu'un (hors la réserve de la table des sauvegardes) ? Alors la structure ouverte devient un contournement possible.
export function hasReadLimits(model, ignoreMemos = []) {
  return model.resources.some(
    res =>
      res.tableId !== '*SPECIAL' &&
      res.rules.some(r => {
        if (r.disabled || ignoreMemos.includes(r.memo)) return false;
        try {
          return parsePermissions(r.permissionsText).read === 'deny';
        } catch (e) {
          return false;
        }
      }),
  );
}

// Ce que l'état de la structure change pour les gens : [{ kind: 'good' | 'warn' | 'bad', text }].
// `readLimits` : des colonnes, lignes ou tables sont cachées à des non-propriétaires ; `storage` : la table des sauvegardes existe.
export function structureImpacts(state, { readLimits = false, storage = false } = {}) {
  const notes = [];
  if (state.editors === 'allow') {
    notes.push({
      kind: 'warn',
      text: 'Les éditeurs peuvent changer la structure : ajouter, renommer ou supprimer des tables et des colonnes, changer les types, créer ou modifier des pages.',
    });
    notes.push(
      readLimits
        ? {
            kind: 'bad',
            text: "Ils peuvent aussi écrire des formules, qui lisent toutes les données du document : une colonne de formule leur montre ce que vos règles leur cachent (colonnes, lignes, tables). Seules les règles sur l'ajout, la modification et la suppression tiennent.",
          }
        : {
            kind: 'warn',
            text: 'Ils peuvent aussi écrire des formules, qui lisent toutes les données du document : si vous cachez un jour des colonnes ou des lignes aux éditeurs, une formule les montrerait.',
          },
    );
    if (storage)
      notes.push({
        kind: 'warn',
        text: 'La table « PermissionsPlus » (sauvegardes et modèles) est réservée aux propriétaires, mais un éditeur peut la supprimer tant que la structure est ouverte.',
      });
  } else if (state.editors === 'deny') {
    notes.push({
      kind: 'good',
      text: 'Seuls les propriétaires changent la structure. Les éditeurs saisissent et modifient les données (selon vos règles) mais ne peuvent ni ajouter de colonne ou de formule, ni renommer ou supprimer une table, ni créer de page.',
    });
    if (readLimits)
      notes.push({
        kind: 'good',
        text: "Les colonnes, lignes et tables cachées aux éditeurs le restent : aucune formule d'éditeur ne peut les contourner.",
      });
    notes.push({
      kind: 'warn',
      text: "Les éditeurs ne peuvent plus adapter eux-mêmes leurs pages, et un widget à accès complet ouvert par un éditeur n'y change plus la structure non plus.",
    });
    notes.push({
      kind: 'warn',
      text: 'Cela ne retire pas ce qui existe déjà : une colonne de formule ajoutée par un éditeur avant ce verrou reste lisible. À vérifier dans les colonnes du document.',
    });
    if (storage) notes.push({ kind: 'good', text: 'La table « PermissionsPlus » ne peut plus être supprimée par un éditeur.' });
  } else {
    notes.push({
      kind: 'warn',
      text: "Le droit de changer la structure dépend d'une condition du document (voir « Règles d'accès ») : selon la personne, il est permis ou refusé.",
    });
  }
  if (state.custom.length)
    notes.push({
      kind: 'warn',
      text: `${state.custom.length} règle${state.custom.length > 1 ? 's' : ''} du document touche${state.custom.length > 1 ? 'nt' : ''} déjà à ce droit : ${state.custom.map(r => `« ${r.aclFormula || 'toujours'} » (${r.permissionsText})`).join(', ')}.`,
    });
  return notes;
}

// La phrase qui résume l'état, pour le haut du panneau : le reste (structureImpacts) est le détail, derrière « Pourquoi ? ».
export function structureHeadline(state, { readLimits = false } = {}) {
  if (state.editors === 'allow') {
    return readLimits
      ? { kind: 'bad', text: "Les éditeurs peuvent écrire une formule qui lit tout : ce que vos règles leur cachent ne l'est plus." }
      : { kind: 'warn', text: 'Les éditeurs peuvent changer les tables, les colonnes, les formules et les pages.' };
  }
  if (state.editors === 'deny')
    return {
      kind: 'good',
      text: readLimits
        ? 'Seuls les propriétaires changent la structure : ce que vos règles cachent reste caché.'
        : 'Seuls les propriétaires changent la structure.',
    };
  return {
    kind: 'warn',
    text: "Le droit de changer la structure dépend d'une condition du document : selon la personne, il est permis ou refusé.",
  };
}

// Le texte court de l'état, pour le bouton.
export const structureLabel = state =>
  state.editors === 'deny' ? 'réservée aux propriétaires' : state.editors === 'allow' ? 'ouverte aux éditeurs' : 'selon une condition';
