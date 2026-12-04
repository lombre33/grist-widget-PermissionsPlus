// L'impact des règles : ce qui change, pour qui, entre les règles du document (avant) et celles qu'on s'apprête à appliquer (après).
// Aucun DOM : on rejoue le simulateur (ruler.js) pour chaque type d'utilisateur et chaque table, avant puis après, et on dit les différences en phrases.
// Une entrée dit ce qui change pour un type d'utilisateur (ou des personnes précises) sur une ou plusieurs tables, les pages ou la structure :
// { id, who: { label, names, includes? }, target: { kind: 'table' | 'pages' | 'structure', tableIds? }, before, after, lines: [{ kind: 'opens' | 'closes', text }], causes: [{ kind: 'removed' | 'added', text }], kind, public }.
// `causes` : les règles qui changent entre le document et le brouillon et qui visent ce sujet sur cette table, dites en phrase (« Tout le monde ne voit pas les lignes… ») ;
// `who.includes` : les groupes et « autres connectés » qui subissent la même chose que ce type (leur entrée n'est pas répétée).
// `kind` vaut 'opens' dès qu'une ligne élargit un accès (c'est ce qu'on relit avant d'appliquer), sinon 'closes'.
import { Ruler } from './ruler.js';
import { rowViews } from '../formula/formula-eval.js';
import { ruleSentence } from '../words/phrase.js';
import { ROWS_UNKNOWN, detailLines, sideOf, snapshot, structureSide } from './access-snapshot.js';
import { closes, opens, rank, tableLines } from './impact-lines.js';
import { causesOf, partialTables, ruleChanges, ruleKey } from './impact-causes.js';
import { listed, plural, quoted } from '../words/wording.js';

const MAX_PEOPLE = 300; // au-delà, la comparaison par personne s'arrête (le reste du document est comparé par type d'utilisateur)
const MAX_NAMED_TABLES = 3; // au-delà, une entrée nomme deux tables puis dit « et N autres tables »

// ---- Les pages et la structure ----

const kindOf = lines => (lines.some(l => l.kind === 'opens') ? 'opens' : 'closes');

// Les pages d'un type d'utilisateur : une page disparaît dès qu'une table qu'elle montre lui est cachée (mesuré dans Grist 1.7.22).
const pageHidden = (page, hiddenTables) => page.widgets.some(w => hiddenTables.has(w.tableId));

function pagesEntry(pages, hiddenBefore, hiddenAfter) {
  const back = pages.filter(p => pageHidden(p, hiddenBefore) && !pageHidden(p, hiddenAfter));
  const gone = pages.filter(p => !pageHidden(p, hiddenBefore) && pageHidden(p, hiddenAfter));
  if (!gone.length && !back.length) return null;
  const name = page => `« ${page.name || 'Sans titre'} »`;
  const side = hidden => ({ tone: 'read', label: plural(pages.filter(p => !pageHidden(p, hidden)).length, 'page', 'pages'), sub: '' });
  return {
    target: { kind: 'pages' },
    before: side(hiddenBefore),
    after: side(hiddenAfter),
    lines: [...back.map(p => opens(`voit la page ${name(p)}`)), ...gone.map(p => closes(`ne voit plus la page ${name(p)}`))],
  };
}

function structureEntry(rulerBefore, rulerAfter, user) {
  const was = rulerBefore.schemaAccess({ user });
  const now = rulerAfter.schemaAccess({ user });
  if (rank(was) === rank(now)) return null;
  const side = access => ({ ...structureSide(access), sub: '' });
  const line =
    rank(now) > rank(was)
      ? opens('peut modifier la structure du document (tables, colonnes, pages)')
      : closes('ne peut plus modifier la structure du document');
  return { target: { kind: 'structure' }, before: side(was), after: side(now), lines: [line] };
}

// ---- Les entrées d'un sujet, puis de tous ----

// Les entrées d'un sujet (un type d'utilisateur ou une personne), table par table puis pages et structure.
function entriesOf({ subject, tables, rowsByTable, pages, before, after, causes }) {
  const entries = [];
  const hiddenBefore = new Set();
  const hiddenAfter = new Set();
  for (const table of tables) {
    const rows = rowsByTable.get(table.tableId);
    const was = snapshot(before, table, rows, subject.user);
    const now = snapshot(after, table, rows, subject.user);
    if (was.hidden) hiddenBefore.add(table.tableId);
    if (now.hidden) hiddenAfter.add(table.tableId);
    const lines = tableLines(was, now);
    if (lines.length)
      entries.push({
        target: { kind: 'table', tableIds: [table.tableId] },
        before: sideOf(was),
        after: sideOf(now),
        lines,
        causes: causes(table.tableId, subject.user),
      });
  }
  entries.push(pagesEntry(pages, hiddenBefore, hiddenAfter), structureEntry(before, after, subject.user));
  return entries.filter(Boolean).map(e => ({ causes: [], ...e, kind: kindOf(e.lines) }));
}

// Plusieurs tables qui changent de la même façon pour le même sujet ne font qu'une entrée (« Projets, Budgets et 3 autres tables »).
function mergeTables(entries) {
  const merged = [];
  const bySignature = new Map();
  for (const entry of entries) {
    if (entry.target.kind !== 'table') {
      merged.push(entry);
      continue;
    }
    const signature = JSON.stringify([entry.before, entry.after, entry.lines]);
    const same = bySignature.get(signature);
    if (same) {
      same.target.tableIds.push(...entry.target.tableIds);
      for (const cause of entry.causes) if (!same.causes.some(c => c.kind === cause.kind && c.text === cause.text)) same.causes.push(cause);
    } else {
      const copy = { ...entry, target: { ...entry.target, tableIds: [...entry.target.tableIds] }, causes: [...entry.causes] };
      bySignature.set(signature, copy);
      merged.push(copy);
    }
  }
  return merged;
}

// Les pages qui apparaissent ou disparaissent suivent les tables : elles se lisent sous l'entrée de la table, et ne comptent pas comme un accès de plus.
export const isDerived = entry => entry.target.kind === 'pages';
const signatureOf = e => JSON.stringify([e.target.kind, e.target.kind === 'table' ? e.target.tableIds : null, e.before, e.after, e.lines]);

// Les entrées de tous les sujets, sans ce qu'un autre sujet dit déjà : un type d'utilisateur garde les siennes ; une personne n'en garde que
// ce que les types qui la couvrent ne disent pas, et les personnes qui subissent la même chose ne font qu'une ligne.
function distinctEntries({ compared, found, typeIds }) {
  const signaturesOf = ids => new Set(ids.flatMap(id => (found.get(id) || []).map(signatureOf)));
  const kept = [];
  const people = new Map(); // signature -> entrée
  const typeEntries = new Map(); // « identifiant du type|signature » -> l'entrée gardée de ce type
  for (const subject of compared) {
    const isPerson = subject.group === 'person';
    const coveredBy = (subject.coveredBy || (isPerson ? typeIds : [])).filter(id => id !== subject.id);
    const covered = signaturesOf(coveredBy);
    for (const entry of found.get(subject.id)) {
      const signature = signatureOf(entry);
      if (covered.has(signature)) {
        // Un groupe (ou « autres connectés ») qui subit ce que subit son type : l'entrée du type le dit, pas besoin de la répéter.
        const owner = !isPerson && coveredBy.map(id => typeEntries.get(`${id}|${signature}`)).find(Boolean);
        if (owner) owner.who.includes.push(subject.label);
        continue;
      }
      if (!isPerson) {
        const own = { ...entry, who: { label: subject.label, names: [subject.label], includes: [] }, public: Boolean(subject.public) };
        typeEntries.set(`${subject.id}|${signature}`, own);
        kept.push(own);
        continue;
      }
      if (!people.has(signature)) {
        people.set(signature, { ...entry, who: { names: [] }, public: false });
        kept.push(people.get(signature));
      }
      people.get(signature).who.names.push(subject.label);
    }
  }
  for (const { who } of people.values())
    who.label = who.names.length > 1 ? `${plural(who.names.length, 'personne', 'personnes')} précises` : who.names[0];
  return kept.map((entry, i) => ({ id: `e${i}`, ...entry })).sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'opens' ? -1 : 1));
}

// `before`, `after` : les modèles de règles (model.js) ; `schema.tables` : les tables du document ; `subjects` : [{ id, label, group: 'type' | 'person', user, public?, coveredBy? }]
// (les types d'utilisateurs, puis les personnes de la table des personnes) ; `rowsOf(tableId)` : les lignes déjà chargées (vide sinon : on ne compte alors pas les lignes) ;
// `pages` : les pages du schéma ; `wording` : { people, words, ignoreMemos } pour dire les règles en cause (les groupes et les colonnes par leur nom ; les règles techniques du widget ne sont pas dites). `coveredBy` : les identifiants des sujets dont un sujet subit déjà ce que subissent ceux-là (un groupe d'éditeurs est couvert par
// « les éditeurs ») : ses entrées identiques ne sont pas répétées. Une personne est couverte par tous les types d'utilisateurs, sauf indication contraire.
// Rend { entries, rowsUnknown (vrai si un accès dépend des lignes qu'on n'a pas pour les compter), uncounted (les tables dont les lignes lues ne sont qu'une partie : non comptées), opens, closes (sans les entrées des pages, voir isDerived),
// types: { total, touched, untouched }, people: { total, touched, untouched, capped } }.
export function impactOf({ before, after, schema, subjects, rowsOf = () => [], pages = [], wording = {} }) {
  const rulerBefore = new Ruler(before);
  const rulerAfter = new Ruler(after);
  const tables = [...schema.tables.values()].filter(t => !t.summary);
  const partial = partialTables(rulerBefore, tables, subjects);
  const uncounted = tables.filter(t => partial.has(t.tableId) && rowsOf(t.tableId).length).map(t => t.tableId);
  const rowsByTable = new Map(tables.map(t => [t.tableId, rowViews(partial.has(t.tableId) ? [] : rowsOf(t.tableId))]));
  const types = subjects.filter(s => s.group !== 'person');
  const allPeople = subjects.filter(s => s.group === 'person');
  const people = allPeople.slice(0, MAX_PEOPLE);
  const compared = [...types, ...people];
  const changes = ruleChanges(before, after, wording.ignoreMemos || []);
  const said = new Map();
  const sentences = ({ res, rule }) => {
    const key = ruleKey(res, rule);
    if (!said.has(key)) said.set(key, ruleSentence(rule, res, { people: wording.people || null, words: wording.words || null }).text);
    return said.get(key);
  };

  const found = new Map(
    compared.map(subject => {
      const causes = (tableId, user) => causesOf({ changes, sentences, tableId, user });
      return [subject.id, mergeTables(entriesOf({ subject, tables, rowsByTable, pages, before: rulerBefore, after: rulerAfter, causes }))];
    }),
  );
  const entries = distinctEntries({ compared, found, typeIds: types.map(s => s.id) });

  const split = list => {
    const isTouched = s => found.get(s.id).length > 0;
    return {
      total: list.length,
      touched: list.filter(isTouched).map(s => s.label),
      untouched: list.filter(s => !isTouched(s)).map(s => s.label),
    };
  };
  const count = kind => entries.filter(e => e.kind === kind && !isDerived(e)).length;
  return {
    entries,
    // « selon les lignes » : une table dont l'accès dépend des lignes, sans les lignes pour les compter (« Compter les lignes » n'y change rien pour les tables de `uncounted`).
    rowsUnknown: entries.some(
      e =>
        e.target.kind === 'table' &&
        e.target.tableIds.some(id => !partial.has(id)) &&
        [e.before, e.after].some(side => side.sub.includes(ROWS_UNKNOWN)),
    ),
    uncounted,
    opens: count('opens'),
    closes: count('closes'),
    types: split(types),
    people: { ...split(people), total: allPeople.length, capped: allPeople.length > MAX_PEOPLE },
  };
}

// Où une entrée s'applique, en quelques mots : « « Projets » », « « A », « B » et 3 autres tables », « les pages », « la structure ».
export function targetText(target) {
  if (target.kind === 'pages') return 'les pages';
  if (target.kind === 'structure') return 'la structure';
  const ids = target.tableIds;
  if (ids.length <= MAX_NAMED_TABLES) return listed(quoted(ids));
  return `${quoted(ids.slice(0, 2)).join(', ')} et ${ids.length - 2} autres tables`;
}

// Une empreinte de ce qui s'ouvre : « J'ai relu l'accès élargi » ne vaut que pour ces entrées-là (si le brouillon change et que l'accès élargi n'est plus le même, il faut relire).
export const opensKey = result =>
  JSON.stringify(result.entries.filter(e => e.kind === 'opens').map(e => [e.who.names, e.target, e.lines.map(l => l.text)]));

// La grille « qui voit quoi » : ce que chaque sujet (un type d'utilisateur ou une personne) obtient de chaque table, des pages et de la structure,
// avec un seul jeu de règles. Aucun DOM.
// `model` : les règles à lire (le brouillon compris) ; `subjects` : comme pour impactOf (impact.js). Rend { subjects, tables: [{ tableId, cells }], pages: [{ viewId, name, cells }], structure: [case] } :
// une case de table est { tone, label, sub, hidden, detail: [phrase…] } ; une case de page { visible, because } (`because` : la première table cachée qui la fait disparaître) ;
// une case de structure { tone, label } (« Réservée », « Ouverte », « En partie »).
export function matrixOf({ model, schema, subjects, rowsOf = () => [], pages = [] }) {
  const ruler = new Ruler(model);
  const hiddenFor = subjects.map(() => new Set()); // par sujet, les tables qui lui sont cachées
  const tables = [...schema.tables.values()]
    .filter(t => !t.summary)
    .map(table => {
      const rows = rowViews(rowsOf(table.tableId));
      const cells = subjects.map((subject, i) => {
        const snap = snapshot(ruler, table, rows, subject.user);
        if (snap.hidden) hiddenFor[i].add(table.tableId);
        return { ...sideOf(snap), hidden: snap.hidden, detail: detailLines(snap) };
      });
      return { tableId: table.tableId, cells };
    });
  return {
    subjects: subjects.map(({ id, label, group, public: open, persona }) => ({ id, label, group, public: Boolean(open), persona })),
    tables,
    pages: pages.map(page => pageRow(page, hiddenFor)),
    structure: subjects.map(subject => structureSide(ruler.schemaAccess({ user: subject.user }))),
  };
}

// Une page disparaît pour un sujet dès qu'une table qu'elle montre lui est cachée.
function pageRow(page, hiddenFor) {
  const cells = hiddenFor.map(hidden => {
    const because = page.widgets.map(w => w.tableId).find(id => hidden.has(id));
    return because ? { visible: false, because } : { visible: true };
  });
  return { viewId: page.viewId, name: page.name || 'Sans titre', indentation: page.indentation || 0, cells };
}
