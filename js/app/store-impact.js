// L'impact des règles vu par l'état du widget : qui est comparé (les types d'utilisateurs du document, puis les personnes de la table des personnes), et le « j'ai relu » qui
// précède l'application d'un accès élargi. Le calcul est dans js/acl/impact.js (pur) ; ici on le branche sur les règles du document (avant), le brouillon (après) et les lignes chargées.
import { impactOf, opensKey } from '../acl/impact.js';
import { matrixOf } from '../acl/matrix.js';

// Les types d'utilisateurs comparés, avec ce qui les couvre : un groupe est un éditeur (ou un lecteur) de plus, ce que « les éditeurs » dit déjà.
export function impactSubjects({ people, publicAccess, groupRole = 'editors' }) {
  const role = groupRole === 'viewers' ? 'viewers' : 'editors';
  const list = [
    { id: 'owner', label: 'Propriétaires', group: 'type', persona: { kind: 'owner', role: 'owners' } },
    { id: 'editors', label: 'Éditeurs', group: 'type', persona: { kind: 'role', value: 'editors', role: 'editors' } },
    { id: 'viewers', label: 'Lecteurs', group: 'type', persona: { kind: 'role', value: 'viewers', role: 'viewers' } },
  ];
  if (publicAccess === 'viewers' || publicAccess === 'editors')
    list.push({ id: 'anon', label: 'Visiteurs sans compte', group: 'type', public: true, persona: { kind: 'anon', role: publicAccess } });
  if (people) {
    list.push({ id: 'outsider', label: 'Autres connectés', group: 'type', coveredBy: [role], persona: { kind: 'outsider', role } });
    for (const g of people.groups)
      list.push({
        id: `group:${g.value}`,
        label: `Groupe « ${g.label} »`,
        group: 'type',
        coveredBy: [role],
        persona: { kind: 'group', value: g.value, role },
      });
    for (const r of people.rows)
      list.push({
        id: `person:${r.id}`,
        label: String(r.values[people.lookupColId] || `#${r.id}`),
        group: 'person',
        persona: { kind: 'person', personId: r.id, role },
      });
  }
  return list;
}

// La grille montre les types d'utilisateurs, et les personnes (les premières) si on le demande : au-delà, la grille deviendrait trop large pour se lire.
export const MATRIX_PEOPLE = 30;
export function matrixSubjects(list, { withPeople = false, max = MATRIX_PEOPLE } = {}) {
  const types = list.filter(s => s.group !== 'person');
  const people = list.filter(s => s.group === 'person');
  return {
    subjects: withPeople ? [...types, ...people.slice(0, max)] : types,
    peopleTotal: people.length,
    peopleShown: withPeople ? Math.min(people.length, max) : 0,
  };
}

export function createImpact({ state, people, userOf, effectiveModel, rowsOf, loadAllRows, emit }) {
  // Ce que « Valider » change pour chacun : les règles du document (avant) contre celles qu'on va appliquer (après).
  // Les lignes ne comptent que si celles de toutes les tables sont chargées : un compte pour une table et pas pour l'autre ferait lire deux fois la même chose de deux façons.
  const rowsLoaded = () => [...state.schema.tables.values()].filter(t => !t.summary).every(t => state.rows.has(t.tableId));
  // Le volet se redessine à chaque geste, et le calcul prend de l'ordre de la seconde sur un gros document : on le garde tant que rien de ce dont il dépend ne change
  // (le brouillon, les règles et le schéma lus, le partage public, le rôle des groupes, les lignes chargées).
  let memo = { key: null, model: null, schema: null, rows: null, result: null };
  const keyOf = () =>
    JSON.stringify([
      state.draft.choices,
      state.draft.removed,
      state.draft.edits,
      state.draft.link,
      state.draft.structure,
      state.draft.restore && state.draft.restore.name,
      state.publicAccess,
      state.groupRole,
      state.rows.size,
    ]);
  function impact() {
    const key = keyOf();
    if (memo.result && memo.key === key && memo.model === state.model && memo.schema === state.schema && memo.rows === state.rows)
      return memo.result;
    const result = compute();
    memo = { key, model: state.model, schema: state.schema, rows: state.rows, result };
    return result;
  }
  // Un calcul qui échoue ne casse pas l'interface : le résultat est alors vide, avec `failed` (la raison), et la personne garde la liste des changements.
  function compute() {
    try {
      const subjects = impactSubjects({ people: people(), publicAccess: state.publicAccess, groupRole: state.groupRole }).map(s => ({
        ...s,
        user: userOf(s.persona),
      }));
      return impactOf({
        before: state.model,
        after: effectiveModel(),
        schema: state.schema,
        subjects,
        rowsOf: rowsLoaded() ? rowsOf : () => [],
        pages: state.schema.pages,
      });
    } catch (e) {
      const none = { total: 0, touched: [], untouched: [] };
      return {
        entries: [],
        opens: 0,
        closes: 0,
        types: none,
        people: { ...none, capped: false },
        failed: String((e && e.message) || e).slice(0, 160),
      };
    }
  }
  // L'accès élargi doit être relu avant d'appliquer ; la relecture ne vaut que pour ce qui s'ouvre à ce moment-là.
  const impactAcknowledged = result => result.opens === 0 || state.impactAck === opensKey(result);
  const acknowledgeImpact = (result, yes) => {
    state.impactAck = yes ? opensKey(result) : null;
    emit();
  };
  // La grille « qui voit quoi » : un seul jeu de règles (celles du document avec le brouillon), tous les types d'utilisateurs d'un coup. Mise en mémoire comme l'impact.
  let gridMemo = { key: null, model: null, schema: null, rows: null, result: null };
  function matrix() {
    const key = `${keyOf()}|${state.matrixPeople}`;
    if (
      gridMemo.result &&
      gridMemo.key === key &&
      gridMemo.model === state.model &&
      gridMemo.schema === state.schema &&
      gridMemo.rows === state.rows
    )
      return gridMemo.result;
    let result;
    try {
      const list = impactSubjects({ people: people(), publicAccess: state.publicAccess, groupRole: state.groupRole });
      const { subjects, peopleTotal, peopleShown } = matrixSubjects(list, { withPeople: state.matrixPeople });
      result = {
        ...matrixOf({
          model: effectiveModel(),
          schema: state.schema,
          subjects: subjects.map(s => ({ ...s, user: userOf(s.persona) })),
          rowsOf: rowsLoaded() ? rowsOf : () => [],
          pages: state.schema.pages,
        }),
        peopleTotal,
        peopleShown,
        rowsCounted: rowsLoaded(),
      };
    } catch (e) {
      result = {
        subjects: [],
        tables: [],
        pages: [],
        structure: [],
        peopleTotal: 0,
        peopleShown: 0,
        rowsCounted: false,
        failed: String((e && e.message) || e).slice(0, 160),
      };
    }
    gridMemo = { key, model: state.model, schema: state.schema, rows: state.rows, result };
    return result;
  }
  // « Compter les lignes » : charge les lignes de toutes les tables (ce que « Données » fait pour les tables montrées), pour dire combien de lignes chacun voit en plus ou en moins.
  async function countRows() {
    state.loading = true;
    emit();
    try {
      await loadAllRows();
    } finally {
      state.loading = false;
      emit();
    }
  }
  return { impact, matrix, impactAcknowledged, acknowledgeImpact, countRows, rowsCounted: rowsLoaded };
}
