// L'impact des règles : ce qui change, pour qui, entre les règles du document (avant) et celles qu'on s'apprête à appliquer (après).
// Aucun DOM : on rejoue le simulateur (ruler.js) pour chaque type d'utilisateur et chaque table, avant puis après, et on dit les différences en phrases.
// Une entrée dit ce qui change pour un type d'utilisateur (ou des personnes précises) sur une ou plusieurs tables, les pages ou la structure :
// { id, who: { label, names }, target: { kind: 'table' | 'pages' | 'structure', tableIds? }, before, after, lines: [{ kind: 'opens' | 'closes', text }], kind, public }.
// `kind` vaut 'opens' dès qu'une ligne élargit un accès (c'est ce qu'on relit avant d'appliquer), sinon 'closes'.
import { Ruler } from './ruler.js';
import { rowViews } from '../formula/formula-eval.js';
import { ROWS_UNKNOWN, WRITES, detailLines, sideOf, snapshot, structureSide } from './access-snapshot.js';
import { columnsPhrase, listed, plural, quoted } from '../words/wording.js';

const RANK = { deny: 0, mixed: 1, mixedColumns: 1, allow: 2 };
const rank = value => (Object.hasOwn(RANK, value) ? RANK[value] : 1);
const MAX_PEOPLE = 300; // au-delà, la comparaison par personne s'arrête (le reste du document est comparé par type d'utilisateur)
const MAX_NAMED_TABLES = 3; // au-delà, une entrée nomme deux tables puis dit « et N autres tables »

const opens = text => ({ kind: 'opens', text });
const closes = text => ({ kind: 'closes', text });
const without = (list, other) => list.filter(c => !other.includes(c));

// ---- Ce qui change pour une table entre deux instantanés, en phrases ----

// Les phrases d'un droit d'écriture qui change : ce que la personne peut, avant puis après.
// `implied` : un changement « selon les lignes » déjà dit par la lecture (les lignes qu'on ne voit pas ne s'écrivent pas non plus), à ne pas répéter.
function writeLines(before, after, implied = null) {
  const groups = new Map(); // « avant>après » (les rangs) -> les verbes qui changent de la même façon
  for (const { key, verb } of WRITES) {
    const from = rank(before[key]);
    const to = rank(after[key]);
    const id = `${from}>${to}`;
    if (from === to || id === implied) continue;
    if (!groups.has(id)) groups.set(id, { from, to, verbs: [] });
    groups.get(id).verbs.push(verb);
  }
  return [...groups.values()].map(({ from, to, verbs }) => {
    const text = writeText(from, to, verbs);
    return to > from ? opens(text) : closes(text);
  });
}

function writeText(from, to, verbs) {
  if (to === 0) return `ne peut plus ${listed(verbs, 'ni')} de ligne`;
  if (to === 1 && from === 2) return `ne peut ${listed(verbs)} des lignes que sous condition`;
  if (to === 2 && from === 1) return `peut ${listed(verbs)} des lignes sans condition`;
  return `peut ${listed(verbs)} des lignes${to === 1 ? ' sous condition' : ''}`;
}

// La table apparaît ou disparaît pour cette personne.
function visibilityLines(after) {
  if (after.hidden) return [closes('ne voit plus la table')];
  const except = after.hiddenColumns.length ? ` (sauf ${listed(quoted(after.hiddenColumns))})` : '';
  return [opens(`voit la table${except}`)];
}

// Les lignes : combien de plus ou de moins quand on les compte, sinon seulement « toutes » ou « certaines » (une condition apparaît ou disparaît).
// `implied` : le changement de rang de la lecture, que les phrases d'écriture ne répètent pas.
function rowLines(before, after) {
  const countChanged = before.rows && after.rows && before.rows.visible !== after.rows.visible;
  const conditionMoved = (before.read === 'mixed') !== (after.read === 'mixed');
  const readRank = snap => (snap.read === 'mixed' ? 1 : 2);
  const implied = countChanged || conditionMoved ? `${readRank(before)}>${readRank(after)}` : null;
  if (countChanged) {
    const gap = after.rows.visible - before.rows.visible;
    const text = `voit ${plural(Math.abs(gap), 'ligne', 'lignes')} de ${gap > 0 ? 'plus' : 'moins'}`;
    return { lines: [gap > 0 ? opens(text) : closes(text)], implied };
  }
  if (!conditionMoved) return { lines: [], implied };
  const lines =
    after.read === 'mixed' ? [closes('ne voit plus que certaines lignes (selon une condition)')] : [opens('voit toutes les lignes')];
  return { lines, implied };
}

// Les colonnes qui entrent dans la liste (« masquées », « en lecture seule ») ferment un accès, celles qui en sortent l'ouvrent.
function columnLines(was, now, [whenAdded, whenRemoved]) {
  const added = without(now, was);
  const removed = without(was, now);
  return [
    ...(added.length ? [closes(`${whenAdded} ${columnsPhrase(added)}`)] : []),
    ...(removed.length ? [opens(`${whenRemoved} ${columnsPhrase(removed)}`)] : []),
  ];
}

function tableLines(before, after) {
  if (before.hidden && after.hidden) return [];
  if (before.hidden !== after.hidden) return visibilityLines(after);
  const rows = rowLines(before, after);
  return [
    ...rows.lines,
    ...columnLines(before.hiddenColumns, after.hiddenColumns, ['ne voit plus', 'voit']),
    ...writeLines(before, after, rows.implied),
    ...columnLines(before.lockedColumns, after.lockedColumns, ['ne peut plus modifier', 'peut modifier']),
  ];
}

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
function entriesOf({ subject, tables, rowsByTable, pages, before, after }) {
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
      entries.push({ target: { kind: 'table', tableIds: [table.tableId] }, before: sideOf(was), after: sideOf(now), lines });
  }
  entries.push(pagesEntry(pages, hiddenBefore, hiddenAfter), structureEntry(before, after, subject.user));
  return entries.filter(Boolean).map(e => ({ ...e, kind: kindOf(e.lines) }));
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
    if (same) same.target.tableIds.push(...entry.target.tableIds);
    else {
      const copy = { ...entry, target: { ...entry.target, tableIds: [...entry.target.tableIds] } };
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
  for (const subject of compared) {
    const isPerson = subject.group === 'person';
    const covered = signaturesOf((subject.coveredBy || (isPerson ? typeIds : [])).filter(id => id !== subject.id));
    for (const entry of found.get(subject.id).filter(e => !covered.has(signatureOf(e)))) {
      if (!isPerson) {
        kept.push({ ...entry, who: { label: subject.label, names: [subject.label] }, public: Boolean(subject.public) });
        continue;
      }
      const key = signatureOf(entry);
      if (!people.has(key)) {
        people.set(key, { ...entry, who: { names: [] }, public: false });
        kept.push(people.get(key));
      }
      people.get(key).who.names.push(subject.label);
    }
  }
  for (const { who } of people.values())
    who.label = who.names.length > 1 ? `${plural(who.names.length, 'personne', 'personnes')} précises` : who.names[0];
  return kept.map((entry, i) => ({ id: `e${i}`, ...entry })).sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'opens' ? -1 : 1));
}

// `before`, `after` : les modèles de règles (model.js) ; `schema.tables` : les tables du document ; `subjects` : [{ id, label, group: 'type' | 'person', user, public?, coveredBy? }]
// (les types d'utilisateurs, puis les personnes de la table des personnes) ; `rowsOf(tableId)` : les lignes déjà chargées (vide sinon : on ne compte alors pas les lignes) ;
// `pages` : les pages du schéma. `coveredBy` : les identifiants des sujets dont un sujet subit déjà ce que subissent ceux-là (un groupe d'éditeurs est couvert par
// « les éditeurs ») : ses entrées identiques ne sont pas répétées. Une personne est couverte par tous les types d'utilisateurs, sauf indication contraire.
// Rend { entries, rowsUnknown (vrai si un accès dépend des lignes qu'on n'a pas pour les compter), opens, closes (sans les entrées des pages, voir isDerived),
// types: { total, touched, untouched }, people: { total, touched, untouched, capped } }.
export function impactOf({ before, after, schema, subjects, rowsOf = () => [], pages = [] }) {
  const rulerBefore = new Ruler(before);
  const rulerAfter = new Ruler(after);
  const tables = [...schema.tables.values()].filter(t => !t.summary);
  const rowsByTable = new Map(tables.map(t => [t.tableId, rowViews(rowsOf(t.tableId))]));
  const types = subjects.filter(s => s.group !== 'person');
  const allPeople = subjects.filter(s => s.group === 'person');
  const people = allPeople.slice(0, MAX_PEOPLE);
  const compared = [...types, ...people];

  const found = new Map(
    compared.map(subject => [
      subject.id,
      mergeTables(entriesOf({ subject, tables, rowsByTable, pages, before: rulerBefore, after: rulerAfter })),
    ]),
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
    // « selon les lignes » : une table dont l'accès dépend des lignes, sans les lignes pour les compter.
    rowsUnknown: entries.some(e => [e.before, e.after].some(side => side.sub.includes(ROWS_UNKNOWN))),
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
