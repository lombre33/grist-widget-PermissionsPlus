// Dire les droits d'une règle d'accès (« ne voit pas… », « ne peut pas modifier… », « a tous les droits sur… ») et ce qu'elle vise (le document, une table, des colonnes, des lignes).
// Les phrases entières sont assemblées par phrase.js.
import { columnsPhrase, listed, quote } from './wording.js';

// ---- Les droits ----------------------------------------------------------------------------------------------------------------------------------------------------

export const SPECIAL = {
  SeeAccessRules: "voir les règles d'accès",
  FullCopies: 'copier le document en entier',
  AccessRules: "changer les règles d'accès",
};

// Ce que la règle vise : { object, table, onDoc?, onRows?, onColumns? } ; `table` : comment nommer la table pour « ajouter à… » et « supprimer dans… ».
export function objectOf({ tableId, colIds }, condition) {
  if (tableId === '*') return { object: 'les tables du document', table: 'toutes les tables du document', onDoc: true };
  if (tableId === '*SPECIAL') return { object: 'une fonction spéciale', table: 'une fonction spéciale', special: true };
  if (colIds !== '*')
    return {
      object: `${columnsPhrase(colIds)} de ${quote(tableId)}${condition ? ` (quand ${condition})` : ''}`,
      onColumns: true,
      table: quote(tableId),
    };
  if (condition) return { object: `les lignes de ${quote(tableId)} où ${condition}`, onRows: true, table: quote(tableId) };
  return { object: `la table ${quote(tableId)}`, table: quote(tableId) };
}

// Les verbes qui s'accordent avec le sujet (« les éditeurs ne peuvent pas… », « la personne ne peut pas… »).
const AGREEMENT = {
  plural: { noSee: 'ne voient pas', cannot: 'ne peuvent pas', can: 'peuvent', have: 'ont', none: "n'ont", onlySee: 'ne peuvent que' },
  singular: { noSee: 'ne voit pas', cannot: 'ne peut pas', can: 'peut', have: 'a', none: "n'a", onlySee: 'ne peut que' },
};
const CRUD = ['read', 'create', 'update', 'delete'];

// La structure du document, dite à part (« peut changer la structure du document (tables, colonnes, pages) »), ou ''.
const structureText = (set, w) =>
  set.schemaEdit ? `${set.schemaEdit === 'deny' ? w.cannot : w.can} changer la structure du document (tables, colonnes, pages)` : '';

// Les droits sur tout le document : rien de dit (seule la structure), ou tous accordés ou tous refusés, structure comprise ; undefined quand ce n'est pas aussi net.
function documentRights(set, w, structure) {
  const crud = CRUD.map(k => set[k]);
  if (!crud.some(Boolean)) return structure || null;
  if (crud.every(v => v === 'allow') && set.schemaEdit === 'allow') return `${w.have} tous les droits sur le document, structure comprise`;
  if (crud.every(v => v === 'deny') && set.schemaEdit === 'deny') return `${w.none} aucun droit sur le document, structure comprise`;
  return undefined;
}

// Les droits sans nuance : tous accordés, tous refusés, ou la lecture refusée ; undefined quand les droits se partagent.
function sweepingRights(set, target, w, structure) {
  const crud = CRUD.map(k => set[k]);
  const tail = structure ? `, et ${structure}` : '';
  if (crud.every(v => v === 'allow')) return `${w.have} tous les droits sur ${target.object}${tail}`;
  if (crud.every(v => v === 'deny')) return `${w.none} aucun droit sur ${target.object}${tail}`;
  if (set.read === 'deny') return `${w.noSee} ${target.object}${tail}`;
  return undefined;
}

// Ce qui est refusé alors que le reste est permis : « ne peut que voir… » ou « ne peut pas modifier… ni ajouter des lignes à… » ; '' si rien.
function deniedRights(set, target, w) {
  if (set.update === 'deny' && set.create === 'deny' && set.delete === 'deny') return `${w.onlySee} voir ${target.object}`;
  const rowsToo = !target.onColumns; // une règle sur des colonnes ne parle pas d'ajouter ni de supprimer des lignes
  const deny = [];
  if (set.update === 'deny') deny.push(`modifier ${target.object}`);
  if (set.create === 'deny' && rowsToo) deny.push(`ajouter des lignes à ${target.table}`);
  if (set.delete === 'deny' && rowsToo) deny.push(`supprimer des lignes de ${target.table}`);
  return deny.length ? `${w.cannot} ${listed(deny, 'ni')}` : '';
}

// Ce qui est permis : « peut voir … et modifier … » ; `denied` : la règle retire déjà autre chose, « peut voir » va alors de soi.
function allowedRights(set, target, w, denied) {
  const verbs = [
    ['read', 'voir', target.object],
    ['update', 'modifier', target.object],
    ['create', 'ajouter des lignes à', target.table],
    ['delete', 'supprimer des lignes de', target.table],
  ];
  const allow = verbs.filter(
    ([k]) => set[k] === 'allow' && !(denied && k === 'read') && !(target.onColumns && (k === 'create' || k === 'delete')),
  );
  return allow.length
    ? `${w.can} ${listed(
        allow.map(([, verb, what]) => `${verb} ${what}`),
        'et',
      )}`
    : '';
}

// Les droits dits à la forme « ne voit pas… », « ne peut pas modifier… », « a tous les droits sur… » : `set` les droits, `target` ce que vise la règle, `plural` l'accord.
export function rightsPhrase(set, target, plural) {
  const w = plural ? AGREEMENT.plural : AGREEMENT.singular;
  const structure = structureText(set, w);
  const whole = target.onDoc ? documentRights(set, w, structure) : undefined;
  if (whole !== undefined) return whole;
  const sweeping = sweepingRights(set, target, w, structure);
  if (sweeping !== undefined) return sweeping;
  const denied = deniedRights(set, target, w);
  const said = [denied, allowedRights(set, target, w, Boolean(denied))].filter(Boolean).join(' ; mais ');
  return said ? `${said}${structure ? `, et ${structure}` : ''}` : structure || null;
}

export const impersonal = (set, target) => {
  const deny = [
    ['read', 'voir'],
    ['update', 'modifier'],
    ['create', 'ajouter à'],
    ['delete', 'supprimer dans'],
  ]
    .filter(([k]) => set[k] === 'deny')
    .map(([, v]) => v);
  const allow = [
    ['read', 'voir'],
    ['update', 'modifier'],
    ['create', 'ajouter à'],
    ['delete', 'supprimer dans'],
  ]
    .filter(([k]) => set[k] === 'allow')
    .map(([, v]) => v);
  const out = [];
  if (deny.length) out.push(`refuse de ${deny.join(', ')} ${target.object}`);
  if (allow.length) out.push(`autorise à ${allow.join(', ')} ${target.object}`);
  return out.join(' et ');
};
