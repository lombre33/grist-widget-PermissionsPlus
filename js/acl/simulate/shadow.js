// L'ordre des règles : dans une liste de règles (celle d'une table, d'une colonne ou du document), Grist les lit de haut en bas et, pour chaque droit (R U C D),
// la première règle qui vise la personne décide ; celles qui suivent ne comptent plus pour ce droit (mesuré dans Grist 1.7.22 : « éditeurs : pas de lecture » au-dessus
// de « groupe RH : lecture » refuse l'éditeur du groupe RH, l'ordre inverse le laisse lire ; test/reel/ordre.test.mjs).
// Ce module dit, sans rien changer, quelles règles sont masquées par celles du dessus et pour qui. Aucun DOM : de simples objets, essayables sans navigateur.
import { compileFormula } from '../formula/formula-eval.js';
import { PROPS, lenientPermissions } from '../rules/permissions.js';
import { listed, plural } from '../words/wording.js';

// Une règle prête à être évaluée : sa condition compilée et ses droits. Une formule illisible ne vise jamais personne (la simulation la rend prudente, ici on ne dit rien d'elle).
export function prepare(rule) {
  let match;
  try {
    match = compileFormula(rule.tree);
  } catch (e) {
    match = () => {
      throw e;
    };
  }
  return { rule, match, perms: lenientPermissions(rule.permissionsText) };
}

// Ce que la règle fait à cette personne : 'yes' (elle la vise, quelle que soit la ligne), 'row' (selon la ligne), 'no' (elle ne la vise pas), 'error' (formule illisible).
export function verdict(prepared, user) {
  try {
    return prepared.match({ user }) ? 'yes' : 'no';
  } catch (e) {
    return e && e.code === 'NEED_ROW_DATA' ? 'row' : 'error';
  }
}

// Ce que décident les règles du dessus, droit par droit : pour chaque droit, le sens ('allow' ou 'deny') de la première règle qui vise sûrement cette personne et le dit.
// Une règle qui dépend de la ligne ne décide pas pour toute la personne : elle ne compte pas ici.
export function decidedAbove(above, user) {
  const out = {};
  for (const prepared of above) {
    if (verdict(prepared, user) !== 'yes') continue;
    for (const bit of PROPS) if (prepared.perms[bit] && !out[bit]) out[bit] = prepared.perms[bit];
  }
  return out;
}

// ---- Qui on compare ----
const ROLES = [
  ['owners', 'propriétaires'],
  ['editors', 'éditeurs'],
  ['viewers', 'lecteurs'],
];
const MAX_PEOPLE = 200; // au-delà, seules les premières personnes servent d'exemples (les types et les groupes couvrent le reste)

// Les types d'utilisateurs à comparer, chacun avec son rôle : les rôles seuls (une personne absente de la table des personnes), les visiteurs d'un document public, chaque groupe
// dans chaque rôle, puis les premières personnes de la table des personnes dans chaque rôle (une personne dans deux groupes n'est vue que comme elle-même).
// Chaque sujet : { id, kind: 'role' | 'anon' | 'group' | 'person', role, label, persona }.
export function subjectsOf({ people = null, publicAccess = 'none', maxPeople = MAX_PEOPLE } = {}) {
  const out = ROLES.map(([role, word]) => ({
    id: role,
    kind: 'role',
    role,
    label: `les ${word}`,
    persona: role === 'owners' ? { kind: 'owner', role } : { kind: 'role', value: role, role },
  }));
  if (publicAccess === 'viewers' || publicAccess === 'editors')
    out.push({
      id: 'anon',
      kind: 'anon',
      role: publicAccess,
      label: 'les visiteurs sans compte',
      persona: { kind: 'anon', role: publicAccess },
    });
  if (!people) return out;
  for (const [role, word] of ROLES) {
    for (const g of people.groups || [])
      out.push({
        id: `${role}:group:${g.value}`,
        kind: 'group',
        role,
        group: String(g.label),
        label: `les ${word} du groupe « ${g.label} »`,
        persona: { kind: 'group', value: g.value, role },
      });
  }
  const rows = (people.rows || []).slice(0, maxPeople);
  for (const [role, word] of ROLES) {
    for (const row of rows) {
      const mail = String(row.values[people.lookupColId] || `#${row.id}`);
      out.push({
        id: `${role}:person:${row.id}`,
        kind: 'person',
        role,
        label: `${mail} (${word.replace(/s$/, '')})`,
        persona: { kind: 'person', personId: row.id, role },
      });
    }
  }
  return out;
}

// Un lecteur n'écrit jamais, quoi que disent les règles (mesuré) : pour lui, seul le droit de lire compte.
const counts = (subject, bit) => subject.role !== 'viewers' || bit === 'read';

// ---- Les règles masquées ----
// `subjects` : les sujets de subjectsOf avec `user` (la personne telle que les règles la voient). Rend, pour chaque règle dont un droit est décidé plus haut pour au moins une personne :
// { res, rule, perms, lost: [{ subject, bit, by }], never }, où `by` est la règle du dessus qui décide ce droit à sa place ({ rule, perms }), et `never` vaut vrai quand la règle ne décide
// plus rien pour aucune des personnes qu'elle vise. `skipTables` : tables dont on ne dit rien (celles que le widget gère lui-même).
export function shadowFindings(model, subjects, { skipTables = [] } = {}) {
  const findings = [];
  for (const res of model.resources) {
    if (res.tableId === '*SPECIAL' || skipTables.includes(res.tableId)) continue;
    const list = res.rules
      .filter(r => !r.disabled && (r.aclFormula || r.permissionsText))
      .map(prepare)
      .filter(p => PROPS.some(bit => p.perms[bit]));
    if (list.length < 2) continue;
    const verdicts = subjects.map(s => list.map(p => verdict(p, s.user)));
    list.forEach((x, i) => {
      if (!i) return;
      const lost = [];
      let applies = false;
      let decides = false;
      subjects.forEach((subject, at) => {
        if (verdicts[at][i] !== 'yes' && verdicts[at][i] !== 'row') return;
        const bits = PROPS.filter(bit => x.perms[bit] && counts(subject, bit));
        if (!bits.length) return;
        applies = true;
        for (const bit of bits) {
          const by = list.findIndex((p, k) => k < i && verdicts[at][k] === 'yes' && p.perms[bit]);
          if (by < 0) decides = true;
          else lost.push({ subject, bit, by: list[by] });
        }
      });
      if (lost.length) findings.push({ res, rule: x.rule, perms: x.perms, lost, never: applies && !decides });
    });
  }
  return findings;
}

// ---- Dire pour qui ----
const MAX_WHO = 3;

// Les personnes touchées d'un rôle, dites en morceaux. `mine` : les sujets de ce rôle (hors visiteurs) ; `hit` : les identifiants des sujets touchés.
function roleParts(word, mine, hit, people) {
  if (mine.every(s => hit.has(s.id))) return [`les ${word}`];
  const base = mine.find(s => s.kind === 'role');
  const baseHit = Boolean(base) && hit.has(base.id);
  const groups = mine.filter(s => s.kind === 'group' && hit.has(s.id));
  const parts = [];
  if (baseHit) parts.push(`les ${word} absents de la table « ${(people && people.tableId) || 'des personnes'} »`);
  if (groups.length === 1) parts.push(groups[0].label);
  else if (groups.length) parts.push(`les ${word} des groupes ${listed(groups.map(g => `« ${g.group} »`))}`);
  if (!groups.length && !baseHit) parts.push(...mine.filter(s => s.kind === 'person' && hit.has(s.id)).map(s => s.label));
  return parts;
}

// Les personnes touchées, en morceaux : « les éditeurs du groupe « RH » », « les lecteurs », « jean@x.fr (éditeur) »… `affected` : les sujets (de `subjects`) touchés.
// Un rôle dont tous les sujets sont touchés se dit seul (« les éditeurs ») ; sinon on nomme ses groupes ; une personne n'est nommée que si son rôle n'a ni groupe ni type touché.
export function whoParts(affected, subjects, people = null) {
  const hit = new Set(affected.map(s => s.id));
  const parts = ROLES.flatMap(([role, word]) => {
    const mine = subjects.filter(s => s.role === role && s.kind !== 'anon');
    return mine.some(s => hit.has(s.id)) ? roleParts(word, mine, hit, people) : [];
  });
  if (hit.has('anon')) parts.push('les visiteurs sans compte');
  return parts;
}

// Les personnes touchées, en très peu de mots, pour un titre : « les éditeurs », « certains lecteurs » (le rôle n'est touché qu'en partie : un groupe, une personne), « les visiteurs sans compte ».
// Le détail exact est dans whoParts, que l'écran montre à côté.
export function whoBrief(affected, subjects) {
  const hit = new Set(affected.map(s => s.id));
  const parts = ROLES.flatMap(([role, word]) => {
    const mine = subjects.filter(s => s.role === role && s.kind !== 'anon');
    if (!mine.some(s => hit.has(s.id))) return [];
    return [mine.every(s => hit.has(s.id)) ? `les ${word}` : `certains ${word}`];
  });
  if (hit.has('anon')) parts.push('les visiteurs sans compte');
  return parts;
}

// Un type d'utilisateur dit au singulier, pour « Voir « Structures » comme un éditeur » : { persona, label } pour le premier sujet touché (le faux Grist le regardera), ou null.
const ONE = { owners: 'un propriétaire', editors: 'un éditeur', viewers: 'un lecteur' };
export function lookAs(subject) {
  if (!subject || subject.kind === 'person') return null;
  if (subject.kind === 'anon') return { persona: { ...subject.persona }, label: 'un visiteur sans compte' };
  const one = ONE[subject.role];
  return { persona: { ...subject.persona }, label: subject.kind === 'group' ? `${one} du groupe « ${subject.group} »` : one };
}

// Les mêmes personnes en une phrase, les trois premiers morceaux seulement : « les éditeurs du groupe « RH », les lecteurs et 2 autres ».
export function whoText(affected, subjects, people = null) {
  const parts = whoParts(affected, subjects, people);
  return parts.length > MAX_WHO
    ? `${parts.slice(0, MAX_WHO).join(', ')} et ${plural(parts.length - MAX_WHO, 'autre', 'autres')}`
    : listed(parts);
}
