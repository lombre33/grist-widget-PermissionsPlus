// Les sauvegardes de règles et les modèles, gardés dans une table du document (`PermissionsPlus`), jamais
// ailleurs. La table est réservée aux propriétaires par une règle d'accès posée dans le même lot que sa
// création : ni lecteur ni éditeur n'y lit rien. Elle n'est créée qu'avec l'accord de la personne.
import { cloneModel, ensureResource } from '../../acl/rules/model.js';
import { diffActions } from '../../acl/rules/diff.js';

export const STORAGE_TABLE = 'PermissionsPlus';
export const STORAGE_MEMO = 'Permissions+ : sauvegardes et modèles réservés aux propriétaires';
const COLUMNS = [
  { id: 'Type', type: 'Text' },
  { id: 'Nom', type: 'Text' },
  { id: 'Date', type: 'Text' },
  { id: 'Contenu', type: 'Text' },
];

// La table des sauvegardes a été supprimée du document mais sa règle de protection est restée : Grist refuserait alors tout changement de règles (« Invalid tables in rules »).
// Ce n'est une règle orpheline que si la table n'existe vraiment plus : quand une règle ferme des tables aux propriétaires, leur nom est vide pour eux (schema.tables.has('')),
// et la table des sauvegardes est peut-être seulement fermée, pas supprimée ; dans ce cas on n'y touche pas.
export const storageOrphaned = state =>
  !state.schema.tables.has(STORAGE_TABLE) &&
  !state.schema.tables.has('') &&
  state.model.resources.some(r => r.tableId === STORAGE_TABLE && r.rules.length > 0);

// Le modèle sans les règles de la table des sauvegardes supprimée : le widget les retire seul avec le premier changement posé (c'est sa propre règle, elle ne protège plus rien).
export function dropOrphanedProtection(model, state) {
  if (!storageOrphaned(state)) return model;
  for (const res of model.resources) if (res.tableId === STORAGE_TABLE) res.rules = [];
  return model;
}

// Ce modèle réserve-t-il la table des sauvegardes aux propriétaires ?
const hasProtection = model => model.resources.some(r => r.tableId === STORAGE_TABLE && r.rules.some(x => x.memo === STORAGE_MEMO));

export function createStorage(port, state) {
  const api = { items: [], unreadable: 0, exists: false, isProtected: false };

  api.refresh = async () => {
    api.exists = state.schema.tables.has(STORAGE_TABLE);
    api.isProtected = hasProtection(state.model);
    api.items = [];
    api.unreadable = 0;
    if (!api.exists) return;
    const rows = await port.fetchRows(STORAGE_TABLE);
    api.items = rows
      .map(r => ({ id: r.id, type: r.Type, name: r.Nom, date: r.Date, content: safeParse(r.Contenu) }))
      .filter(r => r.content);
    // Une ligne dont le contenu est abîmé (modifié à la main dans Grist) ne se lit pas : elle n'est pas montrée, mais elle est comptée, pour que la liste ne dise pas « aucune » à tort.
    api.unreadable = rows.length - api.items.length;
  };

  // Les actions qui créent la table (si besoin) et la protègent (si besoin), à joindre à un lot de règles.
  api.setupActions = extraModel => {
    const actions = [];
    if (!api.exists) actions.push(['AddTable', STORAGE_TABLE, COLUMNS]);
    return { create: actions, needsRule: !api.isProtected, extraModel };
  };

  // Le modèle de règles avec la protection de la table des sauvegardes (il l'a peut-être déjà).
  api.withProtection = model => {
    if (hasProtection(model)) return model;
    const out = cloneModel(model);
    ensureResource(out, STORAGE_TABLE, '*').rules.unshift({
      id: null,
      aclFormula: 'user.Access != OWNER',
      permissionsText: '-CRUDS',
      memo: STORAGE_MEMO,
      origin: 'draft',
      tree: ['Not', ['Eq', ['Attr', ['Name', 'user'], 'Access'], ['Name', 'OWNER']]],
    });
    return out;
  };

  // Les règles d'une sauvegarde remises dans le brouillon : une sauvegarde faite avant que la table existe n'a pas sa réserve, et la rétablir ne doit pas rouvrir la table aux éditeurs
  // (l'application la repose de toute façon : l'impact avant validation ne doit pas annoncer une ouverture qui n'aura pas lieu).
  api.protectRestored = model => (api.exists ? api.withProtection(model) : model);

  api.protectionActions = model => diffActions(state.rules, api.withProtection(model));

  api.add = async ({ type, name, content }) => {
    const row = { Type: type, Nom: name, Date: new Date().toISOString(), Contenu: JSON.stringify(content) };
    await port.apply([['AddRecord', STORAGE_TABLE, null, row]]);
  };

  api.remove = async id => {
    await port.apply([['RemoveRecord', STORAGE_TABLE, id]]);
  };
  return api;
}

function safeParse(text) {
  try {
    return JSON.parse(text);
  } catch (e) {
    return null;
  }
}
