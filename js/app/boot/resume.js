// Reprendre où la personne s'était arrêtée, et garder où elle en est : le brouillon (les choix dont la table ou la colonne a disparu sont écartés, et on le dit)
// et ses réglages de l'aperçu, dans l'onglet seulement (voir persist.js).
import { usableChoices } from '../actions/apply.js';
import { DEFAULT_PERSONA } from '../state/persona.js';
import { DEFAULT_TYPES } from '../state/persona-chips.js';
import { NAV_ZONES } from '../pages/pages-tree.js';
import { keep, recall } from './persist.js';

// Le brouillon gardé contient-il quelque chose (un choix, une règle retirée ou modifiée, un lien, la structure) ?
const hasDraftContent = saved =>
  Boolean(saved) &&
  (saved.choices || []).length +
    (saved.removed || []).length +
    Object.keys(saved.edits || {}).length +
    (saved.rules || []).length +
    (saved.link ? 1 : 0) +
    (saved.structure ? 1 : 0) >
    0;

// Les règles posées par un geste sur tout le document ou une copie, gardées dans l'onglet : seules celles qui ont la forme attendue sont reprises, en nombre borné.
const text = (value, max) => typeof value === 'string' && value.length <= max;
const usableRaw = rule =>
  Boolean(rule) &&
  text(rule.rawId, 40) &&
  text(rule.tableId, 200) &&
  text(rule.aclFormula, 2000) &&
  text(rule.permissionsText, 40) &&
  /^[+\-CRUDS]+$/.test(rule.permissionsText) &&
  (rule.colIds === '*' || (Array.isArray(rule.colIds) && rule.colIds.every(c => text(c, 200))));
const usableRules = list => (Array.isArray(list) ? list.filter(usableRaw).slice(0, 500) : []);

async function resumeDraft(store, saved) {
  const { keep: usable, skipped } = usableChoices(store.state, saved.choices || []);
  Object.assign(store.state.draft, {
    choices: usable,
    removed: saved.removed || [],
    edits: saved.edits || {},
    rules: usableRules(saved.rules),
    link: saved.link || null,
    structure: saved.structure === 'lock' ? 'lock' : null,
  });
  await store.setLink(store.state.draft.link);
  const dropped = skipped.length ? `, ${skipped.length} écarté(s) car leur table ou colonne n'existe plus` : '';
  store.state.notice = {
    kind: skipped.length ? 'warn' : 'good',
    text: `Brouillon retrouvé (gardé dans cet onglet)${dropped}.`,
  };
}

// Sans partage public, il n'y a pas de visiteur sans compte à regarder.
function restoredPersona(persona, publicAccess) {
  if (persona.kind !== 'anon') return persona;
  return publicAccess === 'none' ? { ...DEFAULT_PERSONA } : { kind: 'anon', role: publicAccess };
}

// Une liste d'identifiants de colonnes gardée dans l'onglet : seuls des textes courts sont repris, en nombre borné.
const idList = list => (Array.isArray(list) ? list.filter(x => typeof x === 'string' && x.length <= 200).slice(0, 500) : []);

// Ce que l'aperçu montre (« Colonnes », « Données ») n'est jamais repris : on rouvre toujours sur les tables et leurs colonnes
// (un ancien réglage « tables seules » gardé dans l'onglet est ignoré).
function resumeView(store, view) {
  const { persona, selected, types, groupRole, matrix } = view;
  const publicAccess = view.publicAccess === 'viewers' || view.publicAccess === 'editors' ? view.publicAccess : 'none';
  Object.assign(store.state, {
    publicAccess,
    persona: restoredPersona(persona, publicAccess),
    selected: selected && selected.kind ? selected : { kind: 'raw' },
    types: { ...DEFAULT_TYPES, ...(types || {}) },
    groupRole: groupRole === 'viewers' ? 'viewers' : 'editors',
    matrixOrder: idList(matrix && matrix.order),
    matrixOff: idList(matrix && matrix.off),
    matrixPeople: Boolean(matrix && matrix.people),
    zonesFolded: new Set((Array.isArray(view.zonesFolded) ? view.zonesFolded : []).filter(zone => NAV_ZONES.includes(zone))),
  });
}

export async function resume(store) {
  const saved = recall('draft');
  const view = recall('view');
  if (hasDraftContent(saved)) await resumeDraft(store, saved);
  if (view && view.persona && view.persona.kind) resumeView(store, view);
}

// Garde le brouillon et les réglages de l'aperçu à chaque dessin (« Données » n'est jamais retenue : à chaque ouverture, on repart sans charger les lignes,
// un gros document ralentirait).
export function persistWork({
  draft,
  persona,
  selected,
  types,
  groupRole,
  publicAccess,
  matrixOrder,
  matrixOff,
  matrixPeople,
  zonesFolded,
}) {
  const { choices, removed, edits, link, structure, rules } = draft;
  keep('draft', { choices, removed, edits, link, structure, rules });
  keep('view', {
    persona,
    selected,
    types,
    groupRole,
    publicAccess,
    matrix: { order: matrixOrder, off: matrixOff, people: matrixPeople },
    zonesFolded: [...zonesFolded],
  });
}
