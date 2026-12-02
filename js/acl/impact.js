// L'impact des règles : ce qui change, pour qui, entre les règles du document (avant) et celles qu'on s'apprête à appliquer (après).
// Aucun DOM : on rejoue le simulateur (ruler.js) pour chaque type d'utilisateur et chaque table, avant puis après, et on dit les différences en phrases.
// Une entrée dit ce qui change pour un type d'utilisateur (ou des personnes précises) sur une ou plusieurs tables, les pages ou la structure :
// { id, who: { label, names }, target: { kind: 'table' | 'pages' | 'structure', tableIds? }, before, after, lines: [{ kind: 'opens' | 'closes', text }], kind, public }.
// `kind` vaut 'opens' dès qu'une ligne élargit un accès (c'est ce qu'on relit avant d'appliquer), sinon 'closes'.
import { Ruler, viewOfTable } from './ruler.js';
import { RowView } from './formula-eval.js';

const RANK = { deny: 0, mixed: 1, mixedColumns: 1, allow: 2 };
const rank = value => (Object.hasOwn(RANK, value) ? RANK[value] : 1);
const ROWS_UNKNOWN = 'selon les lignes';
const MAX_PEOPLE = 300; // au-delà, la comparaison par personne s'arrête (le reste du document est comparé par type d'utilisateur)

const quoted = names => names.map(n => `« ${n} »`);
// « a, b et c » (ou « a, b ni c » pour une négation).
function listed(items, joiner = 'et') {
  if (items.length < 2) return items.join('');
  return `${items.slice(0, -1).join(', ')} ${joiner} ${items[items.length - 1]}`;
}
const plural = (n, one, many) => `${n} ${n > 1 ? many : one}`;

// ---- Ce que voit un type d'utilisateur d'une table : un instantané ----
const WRITES = [
  ['create', 'ajouter'],
  ['update', 'modifier'],
  ['delete', 'supprimer'],
];
// « mixedColumns » (le droit dépend de la colonne) n'est pas une condition sur les lignes : les colonnes concernées sont dites à part (masquées, en lecture seule).
const norm = value => (value === 'mixedColumns' ? 'allow' : value);

function snapshot(ruler, table, rows, user) {
  const columns = table.columns.map(c => c.colId);
  const view = viewOfTable(ruler, table.tableId, columns, rows, user);
  const access = view.table;
  const locked =
    norm(access.update) === 'deny' ? [] : columns.filter(c => !view.hiddenColumns.includes(c) && view.colState[c].update === 'deny');
  return {
    hidden: view.hidden,
    read: norm(access.read),
    create: norm(access.create),
    update: norm(access.update),
    delete: norm(access.delete),
    hiddenColumns: view.hiddenColumns,
    lockedColumns: view.hidden ? [] : locked,
    rows: rows.length ? { visible: view.visibleRows.length, total: rows.length } : null,
  };
}

// Le niveau d'un instantané (rien / lit / modifie) et ce qui le rend partiel, pour la pastille « Lit en partie » et sa ligne du dessous.
function sideOf(s) {
  if (s.hidden) return { tone: 'none', label: 'Rien', sub: '' };
  const writes = [s.create, s.update, s.delete];
  const edits = writes.some(v => v !== 'deny');
  const partial = s.read !== 'allow' || s.hiddenColumns.length > 0 || (edits && writes.some(v => v !== 'allow'));
  const label = edits ? (partial ? 'Modifie en partie' : 'Modifie') : partial ? 'Lit en partie' : 'Lit';
  const sub = [];
  if (s.rows)
    sub.push(
      s.rows.visible === s.rows.total
        ? plural(s.rows.visible, 'ligne', 'lignes')
        : `${plural(s.rows.visible, 'ligne', 'lignes')} sur ${s.rows.total}`,
    );
  else if (s.read === 'mixed') sub.push(ROWS_UNKNOWN);
  if (s.hiddenColumns.length) sub.push(plural(s.hiddenColumns.length, 'colonne masquée', 'colonnes masquées'));
  if (edits) {
    const no = WRITES.filter(([k]) => s[k] === 'deny').map(([, verb]) => verb);
    if (no.length)
      sub.push(
        `sans ${listed(
          no.map(v => ({ ajouter: 'ajout', modifier: 'modification', supprimer: 'suppression' })[v]),
          'ni',
        )}`,
      );
    else if (writes.some(v => v !== 'allow') && s.read !== 'mixed') sub.push('sous condition');
    if (s.lockedColumns.length) sub.push(plural(s.lockedColumns.length, 'colonne en lecture seule', 'colonnes en lecture seule'));
  }
  return { tone: edits ? 'edit' : 'read', label, sub: sub.join(' · ') };
}

// Les phrases d'un droit d'écriture qui change : ce que la personne peut, avant puis après.
// `implied` : un changement « selon les lignes » déjà dit par la lecture (les lignes qu'on ne voit pas ne s'écrivent pas non plus), à ne pas répéter.
function writeLines(before, after, implied = null) {
  const groups = new Map();
  for (const [key, verb] of WRITES) {
    const from = rank(before[key]);
    const to = rank(after[key]);
    const id = `${from}>${to}`;
    if (from === to || id === implied) continue;
    if (!groups.has(id)) groups.set(id, { from, to, verbs: [] });
    groups.get(id).verbs.push(verb);
  }
  return [...groups.values()].map(({ from, to, verbs }) => {
    const opens = to > from;
    let text;
    if (to === 0) text = `ne peut plus ${listed(verbs, 'ni')} de ligne`;
    else if (to === 1 && from === 2) text = `ne peut ${listed(verbs)} des lignes que sous condition`;
    else if (to === 2 && from === 1) text = `peut ${listed(verbs)} des lignes sans condition`;
    else text = `peut ${listed(verbs)} des lignes${to === 1 ? ' sous condition' : ''}`;
    return { kind: opens ? 'opens' : 'closes', text };
  });
}

const without = (list, other) => list.filter(c => !other.includes(c));

// Ce qui change pour une table entre deux instantanés, en phrases.
function tableLines(before, after) {
  if (before.hidden && after.hidden) return [];
  if (before.hidden !== after.hidden) {
    return after.hidden
      ? [{ kind: 'closes', text: 'ne voit plus la table' }]
      : [{ kind: 'opens', text: `voit la table${after.hiddenColumns.length ? ` (sauf ${listed(quoted(after.hiddenColumns))})` : ''}` }];
  }
  const lines = [];
  const rowsKnown = before.rows && after.rows;
  const rowsMoved = (before.read === 'mixed') !== (after.read === 'mixed');
  if (rowsKnown && before.rows.visible !== after.rows.visible) {
    const gap = after.rows.visible - before.rows.visible;
    lines.push({
      kind: gap > 0 ? 'opens' : 'closes',
      text: `voit ${plural(Math.abs(gap), 'ligne', 'lignes')} de ${gap > 0 ? 'plus' : 'moins'}`,
    });
  } else if (rowsMoved) {
    lines.push(
      after.read === 'mixed'
        ? { kind: 'closes', text: 'ne voit plus que certaines lignes (selon une condition)' }
        : { kind: 'opens', text: 'voit toutes les lignes' },
    );
  }
  const newlyHidden = without(after.hiddenColumns, before.hiddenColumns);
  const newlyShown = without(before.hiddenColumns, after.hiddenColumns);
  if (newlyHidden.length)
    lines.push({
      kind: 'closes',
      text: `ne voit plus ${newlyHidden.length > 1 ? 'les colonnes' : 'la colonne'} ${listed(quoted(newlyHidden))}`,
    });
  if (newlyShown.length)
    lines.push({ kind: 'opens', text: `voit ${newlyShown.length > 1 ? 'les colonnes' : 'la colonne'} ${listed(quoted(newlyShown))}` });
  lines.push(
    ...writeLines(
      before,
      after,
      rowsMoved || (rowsKnown && before.rows.visible !== after.rows.visible)
        ? `${before.read === 'mixed' ? 1 : 2}>${after.read === 'mixed' ? 1 : 2}`
        : null,
    ),
  );
  const newlyLocked = without(after.lockedColumns, before.lockedColumns);
  const newlyFree = without(before.lockedColumns, after.lockedColumns);
  if (newlyLocked.length)
    lines.push({
      kind: 'closes',
      text: `ne peut plus modifier ${newlyLocked.length > 1 ? 'les colonnes' : 'la colonne'} ${listed(quoted(newlyLocked))}`,
    });
  if (newlyFree.length)
    lines.push({
      kind: 'opens',
      text: `peut modifier ${newlyFree.length > 1 ? 'les colonnes' : 'la colonne'} ${listed(quoted(newlyFree))}`,
    });
  return lines;
}

const kindOf = lines => (lines.some(l => l.kind === 'opens') ? 'opens' : 'closes');

// Les pages d'un type d'utilisateur : une page disparaît dès qu'une table qu'elle montre lui est cachée (mesuré dans Grist 1.7.22).
const pageHidden = (page, hiddenTables) => page.widgets.some(w => hiddenTables.has(w.tableId));

function pagesEntry(pages, hiddenBefore, hiddenAfter) {
  const gone = [];
  const back = [];
  for (const page of pages) {
    const was = pageHidden(page, hiddenBefore);
    const now = pageHidden(page, hiddenAfter);
    if (was && !now) back.push(page);
    if (!was && now) gone.push(page);
  }
  if (!gone.length && !back.length) return null;
  const count = hidden => pages.filter(p => !pageHidden(p, hidden)).length;
  const name = page => `« ${page.name || 'Sans titre'} »`;
  const lines = [
    ...back.map(p => ({ kind: 'opens', text: `voit la page ${name(p)}` })),
    ...gone.map(p => ({ kind: 'closes', text: `ne voit plus la page ${name(p)}` })),
  ];
  const side = hidden => ({ tone: 'read', label: plural(count(hidden), 'page', 'pages'), sub: '' });
  return { target: { kind: 'pages' }, before: side(hiddenBefore), after: side(hiddenAfter), lines };
}

function structureEntry(rulerBefore, rulerAfter, user) {
  const was = rulerBefore.schemaAccess({ user });
  const now = rulerAfter.schemaAccess({ user });
  if (rank(was) === rank(now)) return null;
  const side = v => ({
    tone: v === 'deny' ? 'none' : 'edit',
    label: v === 'deny' ? 'Réservée' : v === 'allow' ? 'Ouverte' : 'En partie',
    sub: '',
  });
  const opens = rank(now) > rank(was);
  return {
    target: { kind: 'structure' },
    before: side(was),
    after: side(now),
    lines: [
      {
        kind: opens ? 'opens' : 'closes',
        text: opens ? 'peut modifier la structure du document (tables, colonnes, pages)' : 'ne peut plus modifier la structure du document',
      },
    ],
  };
}

// Les entrées d'un sujet (un type d'utilisateur ou une personne), table par table puis pages et structure.
function entriesOf({ subject, tables, rowsByTable, pages, before, after }) {
  const out = [];
  const hiddenBefore = new Set();
  const hiddenAfter = new Set();
  for (const table of tables) {
    const rows = rowsByTable.get(table.tableId);
    const was = snapshot(before, table, rows, subject.user);
    const now = snapshot(after, table, rows, subject.user);
    if (was.hidden) hiddenBefore.add(table.tableId);
    if (now.hidden) hiddenAfter.add(table.tableId);
    const lines = tableLines(was, now);
    if (lines.length) out.push({ target: { kind: 'table', tableIds: [table.tableId] }, before: sideOf(was), after: sideOf(now), lines });
  }
  const extra = [pagesEntry(pages, hiddenBefore, hiddenAfter), structureEntry(before, after, subject.user)].filter(Boolean);
  return [...out, ...extra].map(e => ({ ...e, kind: kindOf(e.lines) }));
}

// Plusieurs tables qui changent de la même façon pour le même sujet ne font qu'une entrée (« Projets, Budgets et 3 autres tables »).
function mergeTables(entries) {
  const merged = [];
  const bySignature = new Map();
  for (const e of entries) {
    if (e.target.kind !== 'table') {
      merged.push(e);
      continue;
    }
    const signature = JSON.stringify([e.before, e.after, e.lines]);
    const same = bySignature.get(signature);
    if (same) same.target.tableIds.push(...e.target.tableIds);
    else {
      const copy = { ...e, target: { ...e.target, tableIds: [...e.target.tableIds] } };
      bySignature.set(signature, copy);
      merged.push(copy);
    }
  }
  return merged;
}

// Les pages qui apparaissent ou disparaissent suivent les tables : elles se lisent sous l'entrée de la table, et ne comptent pas comme un accès de plus.
export const isDerived = entry => entry.target.kind === 'pages';
const signatureOf = e => JSON.stringify([e.target.kind, e.target.kind === 'table' ? e.target.tableIds : null, e.before, e.after, e.lines]);

// `before`, `after` : les modèles de règles (model.js) ; `schema.tables` : les tables du document ; `subjects` : [{ id, label, group: 'type' | 'person', user, public?, coveredBy? }] (les types
// d'utilisateurs, puis les personnes de la table des personnes) ; `rowsOf(tableId)` : les lignes déjà chargées (vide sinon : on ne compte alors pas les lignes) ; `pages` : les pages du schéma.
// `coveredBy` : les identifiants des sujets dont un sujet subit déjà ce que subissent ceux-là (un groupe d'éditeurs est couvert par « les éditeurs ») : ses entrées identiques ne sont pas répétées.
// Une personne est couverte par tous les types d'utilisateurs, sauf indication contraire.
// Rend { entries, rowsUnknown (vrai si un accès dépend des lignes qu'on n'a pas pour les compter), opens, closes (sans les entrées des pages, voir isDerived), types: { total, touched, untouched }, people: { total, touched, untouched, capped } }.
export function impactOf({ before, after, schema, subjects, rowsOf = () => [], pages = [] }) {
  const rulerBefore = new Ruler(before);
  const rulerAfter = new Ruler(after);
  const tables = [...schema.tables.values()].filter(t => !t.summary);
  const rowsByTable = new Map(tables.map(t => [t.tableId, rowsOf(t.tableId).map(r => ({ id: r.id, view: new RowView(r) }))]));
  const types = subjects.filter(s => s.group !== 'person');
  const allPeople = subjects.filter(s => s.group === 'person');
  const compared = [...types, ...allPeople.slice(0, MAX_PEOPLE)];

  // Ce qui change pour chaque sujet, avant de retirer ce qu'un autre sujet dit déjà.
  const found = new Map(
    compared.map(subject => [
      subject.id,
      mergeTables(entriesOf({ subject, tables, rowsByTable, pages, before: rulerBefore, after: rulerAfter })),
    ]),
  );
  const signaturesOf = ids => new Set(ids.flatMap(id => (found.get(id) || []).map(signatureOf)));
  const typeIds = types.map(s => s.id);

  const kept = [];
  const people = new Map(); // signature -> entrée (les personnes qui subissent la même chose ne font qu'une ligne)
  for (const subject of compared) {
    const covered = signaturesOf((subject.coveredBy || (subject.group === 'person' ? typeIds : [])).filter(id => id !== subject.id));
    for (const e of found.get(subject.id).filter(e => !covered.has(signatureOf(e)))) {
      if (subject.group !== 'person') {
        kept.push({ ...e, who: { label: subject.label, names: [subject.label] }, public: Boolean(subject.public) });
        continue;
      }
      const key = signatureOf(e);
      if (people.has(key)) people.get(key).who.names.push(subject.label);
      else {
        people.set(key, { ...e, who: { names: [subject.label] }, public: false });
        kept.push(people.get(key));
      }
    }
  }
  for (const e of people.values())
    e.who.label = e.who.names.length > 1 ? `${plural(e.who.names.length, 'personne', 'personnes')} précises` : e.who.names[0];
  const entries = kept.map((e, i) => ({ id: `e${i}`, ...e }));
  entries.sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'opens' ? -1 : 1));

  const touched = list => new Set(list.filter(s => found.get(s.id).length).map(s => s.id));
  const split = list => {
    const ids = touched(list);
    return {
      total: list.length,
      touched: list.filter(s => ids.has(s.id)).map(s => s.label),
      untouched: list.filter(s => !ids.has(s.id)).map(s => s.label),
    };
  };
  // « selon les lignes » : une table dont l'accès dépend des lignes, sans les lignes pour les compter.
  const rowsUnknown = entries.some(e => [e.before, e.after].some(side => side.sub.includes(ROWS_UNKNOWN)));
  return {
    entries,
    rowsUnknown,
    opens: entries.filter(e => e.kind === 'opens' && !isDerived(e)).length,
    closes: entries.filter(e => e.kind === 'closes' && !isDerived(e)).length,
    types: split(types),
    people: { ...split(compared.filter(s => s.group === 'person')), total: allPeople.length, capped: allPeople.length > MAX_PEOPLE },
  };
}

// Où une entrée s'applique, en quelques mots : « « Projets » », « « A », « B » et 3 autres tables », « les pages », « la structure ».
export function targetText(target) {
  if (target.kind === 'pages') return 'les pages';
  if (target.kind === 'structure') return 'la structure';
  const ids = target.tableIds;
  if (ids.length <= 3) return listed(quoted(ids));
  return `${quoted(ids.slice(0, 2)).join(', ')} et ${ids.length - 2} autres tables`;
}

// Une empreinte de ce qui s'ouvre : « J'ai relu l'accès élargi » ne vaut que pour ces entrées-là (si le brouillon change et que l'accès élargi n'est plus le même, il faut relire).
export const opensKey = result =>
  JSON.stringify(result.entries.filter(e => e.kind === 'opens').map(e => [e.who.names, e.target, e.lines.map(l => l.text)]));

// ---- La grille « qui voit quoi » : ce que chaque sujet obtient de chaque table, des pages et de la structure, avec un seul jeu de règles ----

// Ce qu'un instantané dit en phrases (le détail d'une case de la grille).
function detailLines(s) {
  if (s.hidden) return ['La table est cachée.'];
  const lines = [];
  if (s.rows)
    lines.push(
      s.rows.visible === s.rows.total
        ? `Toutes les lignes (${s.rows.total}).`
        : `${plural(s.rows.visible, 'ligne', 'lignes')} sur ${s.rows.total}.`,
    );
  else lines.push(s.read === 'mixed' ? "Les lignes visibles dépendent d'une condition." : 'Toutes les lignes.');
  if (s.hiddenColumns.length)
    lines.push(`${s.hiddenColumns.length > 1 ? 'Colonnes masquées' : 'Colonne masquée'} : ${s.hiddenColumns.join(', ')}.`);
  const verbs = state => WRITES.filter(([key]) => s[key] === state).map(([, verb]) => verb);
  const can = verbs('allow');
  const maybe = verbs('mixed');
  const no = verbs('deny');
  if (!can.length && !maybe.length) lines.push('Lecture seule.');
  else {
    if (can.length) lines.push(`Peut ${listed(can)}.`);
    if (maybe.length) lines.push(`Peut ${listed(maybe)} sous condition.`);
    if (no.length) lines.push(`Ne peut pas ${listed(no, 'ni')}.`);
  }
  if (s.lockedColumns.length)
    lines.push(`${s.lockedColumns.length > 1 ? 'Colonnes en lecture seule' : 'Colonne en lecture seule'} : ${s.lockedColumns.join(', ')}.`);
  return lines;
}

// `model` : les règles à lire (le brouillon compris) ; `subjects` : comme pour impactOf. Rend { subjects, tables: [{ tableId, cells }], pages: [{ viewId, name, cells }], structure: [case] } :
// une case de table est { tone, label, sub, hidden, detail: [phrase…] } ; une case de page { visible, because } (`because` : la première table cachée qui la fait disparaître) ;
// une case de structure { tone, label } (« Réservée », « Ouverte », « En partie »).
export function matrixOf({ model, schema, subjects, rowsOf = () => [], pages = [] }) {
  const ruler = new Ruler(model);
  const tables = [...schema.tables.values()].filter(t => !t.summary);
  const hiddenFor = subjects.map(() => new Set());
  const rows = tables.map(table => {
    const list = rowsOf(table.tableId).map(r => ({ id: r.id, view: new RowView(r) }));
    return {
      tableId: table.tableId,
      cells: subjects.map((subject, i) => {
        const snap = snapshot(ruler, table, list, subject.user);
        if (snap.hidden) hiddenFor[i].add(table.tableId);
        return { ...sideOf(snap), hidden: snap.hidden, detail: detailLines(snap) };
      }),
    };
  });
  const pageRows = pages.map(page => ({
    viewId: page.viewId,
    name: page.name || 'Sans titre',
    indentation: page.indentation || 0,
    cells: subjects.map((_, i) => {
      const because = page.widgets.map(w => w.tableId).find(id => hiddenFor[i].has(id));
      return because ? { visible: false, because } : { visible: true };
    }),
  }));
  const structure = subjects.map(subject => {
    const access = ruler.schemaAccess({ user: subject.user });
    return {
      tone: access === 'deny' ? 'none' : 'edit',
      label: access === 'deny' ? 'Réservée' : access === 'allow' ? 'Ouverte' : 'En partie',
    };
  });
  return {
    subjects: subjects.map(({ id, label, group, public: open, persona }) => ({ id, label, group, public: Boolean(open), persona })),
    tables: rows,
    pages: pageRows,
    structure,
  };
}
