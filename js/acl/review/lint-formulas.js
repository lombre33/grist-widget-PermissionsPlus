// La relecture des colonnes calculées : celles qui montrent à une personne ce qu'elles sont allées chercher dans une table, une colonne ou des lignes qui lui sont fermées (voir
// formula-leaks.js). Un point par table et par groupe de personnes touchées ; la colonne en cause, ce qu'elle lit et la règle qui ferme la source sont dits en une ligne chacun.
// Fait mesuré dans Grist 1.7.23 (test/reel/formules.test.mjs) : une formule se calcule avec tous les droits et sa valeur reste dans la colonne.
import { causeOf, point } from './lint-context.js';
import { leaksOf } from './formula-leaks.js';
import { lookAs, subjectsOf, whoBrief, whoParts, whoText } from '../simulate/shadow.js';
import { listed, plural, quote } from '../words/wording.js';
import { nameOf, rootOf, sourceGroups, sourcesOfItems } from './formula-words.js';

const MAX_PEOPLE = 40; // les types et les groupes couvrent le reste
const LEVELS = ['danger', 'warn'];
const codeOf = kind => (kind === 'display' ? 'ref-display' : 'formula-leak');
const ADVICE = "Cachez-les à ces personnes, ou ouvrez la source si c'est voulu.";
const WHY_FORMULA =
  "Grist calcule les formules avec tous les droits et garde le résultat dans la colonne : qui lit la colonne lit aussi ce qu'elle est allée chercher.";
const WHY_DISPLAY = "Grist garde le texte qu'une référence affiche dans la colonne même : il se lit sans lire la table visée.";

const cap = text => text.charAt(0).toUpperCase() + text.slice(1);
const MAX_CAUSES = 4;
const MAX_SOURCES = 3;

// Ce que sont les éléments concernés, au pluriel et au singulier : des références, des éléments calculés (mise en forme), sinon des colonnes.
function nounOf(items) {
  if (items.every(i => i.kind === 'display')) return ['référence', 'références'];
  return items.some(i => i.kind === 'style') ? ['élément calculé', 'éléments calculés'] : ['colonne', 'colonnes'];
}

// Les cinq façons de dire un point : `head` (la phrase de l'écran : qui lit quoi, où), `lead` (d'où ça vient, en une ligne), `short` (le titre de la liste), `meta` (sa deuxième ligne) et `title`
// (la phrase complète, pour les lecteurs d'écran et l'info-bulle).
function wordingOf(items, tableId, { level, brief, groups }) {
  const who = cap(listed(brief));
  const display = items.every(i => i.kind === 'display');
  const [one, many] = nounOf(items);
  const sources = groups.filter(g => g.kind !== 'via').map(g => g.source);
  const from = sources.length
    ? `Ces données viennent de ${listed(sources.slice(0, MAX_SOURCES))}${sources.length > MAX_SOURCES ? ` et ${plural(sources.length - MAX_SOURCES, 'autre', 'autres')}` : ''}`
    : 'Ces données viennent de colonnes qui montrent déjà ce qui est fermé';
  const count = plural(items.length, one, many);
  const subject = items.length === 1 ? `${nameOf(items[0])} de ${quote(tableId)}` : quote(tableId);
  let verb;
  if (display) verb = level === 'danger' ? 'recopie des noms de lignes fermées' : 'montre peut-être des noms de lignes cachées';
  else verb = level === 'danger' ? 'recopie des données fermées' : 'recopie peut-être des données cachées';
  const read = level === 'danger' ? 'lisent' : 'peuvent lire';
  const what = display
    ? "des noms tirés d'une table qui leur est fermée"
    : level === 'danger'
      ? 'des données qui leur sont fermées'
      : 'des données que les règles leur cachent en partie';
  return {
    head: `${who} ${read}, dans ${quote(tableId)}, ${what}`,
    lead: `${from} : ${count} de ${quote(tableId)} ${display ? (items.length > 1 ? 'en affichent' : 'en affiche') : items.length > 1 ? 'les recopient' : 'la recopie'}${display ? ' le texte' : ' avec une formule'}.`,
    short: `${subject} ${verb}`,
    meta: `${count} · ${brief.map(part => part.replace(/^les /, '')).join(', ')}`,
  };
}

function detailOf(code, items, who) {
  const lines = items.map(item => `${nameOf(item)} lit ${sourcesOfItems([item])}`);
  return `Pour ${who} : ${lines.join(' ; ')}. ${code === 'ref-display' ? WHY_DISPLAY : WHY_FORMULA} ${ADVICE}`;
}

// Les règles qui ferment les sources de ces colonnes (pour la première personne touchée), sans doublon : « Voir la règle » y mène.
function contextOf(items, { ruler, subject, people, words, groups }) {
  const seen = new Set();
  const causes = [];
  for (const group of groups.filter(g => g.tableId)) {
    for (const denial of ruler.readDenials(group.tableId, { user: subject.user })) {
      const cause = causeOf(denial, { people, words });
      const key = `${cause.ref.rule}|${cause.sentence}`;
      if (!seen.has(key)) causes.push(cause);
      seen.add(key);
    }
  }
  const names = items.map(i => (i.kind === 'style' ? 'mise en forme conditionnelle' : i.label));
  return {
    tableId: rootOf(items[0]).tableId, // « Voir les règles » mène à la source
    causes: causes.slice(0, MAX_CAUSES),
    more: Math.max(0, causes.length - MAX_CAUSES),
    hides: [
      {
        kind: 'formulas',
        label: items.every(i => i.kind === 'display') ? 'Références' : 'Colonnes',
        text: listed(names.map(quote)),
        groups,
      },
    ],
  };
}

// Le correctif : cacher les colonnes à ceux que le point nomme, quand ils forment des rôles entiers (les éditeurs, les lecteurs, les visiteurs sans compte) ; sinon aucun
// (un groupe seul ne se vise pas par un rôle : les règles du panneau le disent mieux). Une table dont toutes les colonnes sont concernées se cache en entier.
function fixOf(items, affected, subjects, { who, schema }) {
  const ids = new Set(affected.map(s => s.id));
  const audiences = [];
  for (const role of ['editors', 'viewers']) {
    const mine = subjects.filter(s => s.role === role && s.kind !== 'anon');
    if (mine.every(s => ids.has(s.id))) audiences.push({ kind: 'role', value: role });
    else if (mine.some(s => ids.has(s.id))) return null;
  }
  if (ids.has('anon')) audiences.push({ kind: 'anon' });
  const columns = items.filter(i => i.colId !== null);
  if (!audiences.length || affected.some(s => s.role === 'owners') || !columns.length || columns.length < items.length) return null;
  const table = schema.tables.get(items[0].tableId);
  const whole = table && table.columns.every(c => columns.some(i => i.colId === c.colId));
  const choices = whole
    ? audiences.map(audience => ({ effect: 'hide', scope: 'table', tableId: table.tableId, audience }))
    : columns.flatMap(item =>
        audiences.map(audience => ({ effect: 'hide', scope: 'column', tableId: item.tableId, colId: item.colId, audience })),
      );
  const what = whole ? 'cette table' : columns.length > 1 ? 'ces colonnes' : 'cette colonne';
  return { label: `Cacher ${what} pour ${who}`, choice: choices[0], choices };
}

// Les colonnes concernées, chacune avec les personnes qu'elle touche : { item (la première trouvée), subjects }.
function gather(ruler, schema, subjects, skipTables) {
  const found = new Map();
  for (const subject of subjects) {
    for (const item of leaksOf({ schema, ruler, user: subject.user, skipTables })) {
      const key = `${item.kind}|${item.tableId}|${item.colId}`;
      if (!found.has(key)) found.set(key, { item, subjects: [] });
      found.get(key).subjects.push(subject);
    }
  }
  return [...found.values()];
}

// `ctx` : { userOf(persona), people, publicAccess, storageTable, words }. Rend les points de la relecture (lint.js les trie).
export function formulaChecks(ruler, schema, ctx) {
  const { userOf, people, publicAccess, storageTable, words } = ctx;
  const all = subjectsOf({ people, publicAccess, maxPeople: MAX_PEOPLE }).map(s => ({ ...s, user: userOf(s.persona) }));
  const groups = new Map();
  for (const entry of gather(ruler, schema, all, [storageTable])) {
    const key = `${codeOf(entry.item.kind)}|${entry.item.tableId}|${entry.subjects.map(s => s.id).join(',')}`;
    if (!groups.has(key))
      groups.set(key, { code: codeOf(entry.item.kind), tableId: entry.item.tableId, subjects: entry.subjects, items: [] });
    groups.get(key).items.push(entry.item);
  }
  return [...groups.values()].map(({ code, tableId, subjects, items }) => {
    const who = whoText(subjects, all, people);
    const level = LEVELS.find(l => items.some(i => i.level === l));
    const fix = fixOf(items, subjects, all, { who, schema });
    const sources = sourceGroups(items);
    const wording = wordingOf(items, tableId, { level, brief: whoBrief(subjects, all), groups: sources });
    const look = lookAs(subjects[0]);
    return point({
      code,
      level,
      target: `${tableId}:${who}:${items.map(i => i.colId).join(',')}`,
      ...wording,
      title: wording.head,
      who: whoParts(subjects, all, people),
      why: code === 'ref-display' ? WHY_DISPLAY : WHY_FORMULA,
      advice: ADVICE,
      detail: detailOf(code, items, who),
      tableId,
      context: contextOf(items, { ruler, subject: subjects[0], people, words, groups: sources }),
      ...(look ? { look } : {}),
      ...(fix ? { fix } : {}),
    });
  });
}
