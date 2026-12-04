// Ce qui change pour une table entre deux instantanés (avant, après) d'un type d'utilisateur, dit en phrases : la table, les lignes, les colonnes, les droits d'écriture. Aucun DOM.
// Chaque phrase est { kind: 'opens' | 'closes', text } : « opens » quand l'accès s'élargit (à relire avant d'appliquer), « closes » quand il se réduit. L'impact (impact.js) les assemble par sujet.
import { WRITES } from './access-snapshot.js';
import { columnsPhrase, listed, plural, quoted } from '../words/wording.js';

const RANK = { deny: 0, mixed: 1, mixedColumns: 1, allow: 2 };
export const rank = value => (Object.hasOwn(RANK, value) ? RANK[value] : 1);

export const opens = text => ({ kind: 'opens', text });
export const closes = text => ({ kind: 'closes', text });
const without = (list, other) => list.filter(c => !other.includes(c));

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

// Comment les règles qui décident des lignes ont changé entre deux instantanés : 'wider' (une règle qui en cachait est partie, ou une qui en montre est venue), 'narrower' (l'inverse),
// 'other' (les deux à la fois, ou seulement l'ordre), null (les mêmes règles). `was`, `now` : [{ key, deny }] (Ruler.rowRules).
function conditionMove(was, now) {
  const nowKeys = new Set(now.map(r => r.key));
  const wasKeys = new Set(was.map(r => r.key));
  const gone = was.filter(r => !nowKeys.has(r.key));
  const added = now.filter(r => !wasKeys.has(r.key));
  const wider = gone.some(r => r.deny) || added.some(r => !r.deny);
  const narrower = gone.some(r => !r.deny) || added.some(r => r.deny);
  if (wider && narrower) return 'other';
  if (wider || narrower) return wider ? 'wider' : 'narrower';
  return was.length === now.length && was.some((r, i) => r.key !== now[i].key) ? 'other' : null;
}

const MOVE_KIND = { wider: opens, narrower: closes, other: opens }; // « on ne sait pas dire si ça élargit » se relit comme un élargissement

// Les lignes que la personne voit en plus ou en moins entre deux instantanés dont les lignes sont chargées : { gained, lost } (nombres de lignes), ou null si on ne les a pas.
function rowsMoved(before, after) {
  if (!before.visibleIds || !after.visibleIds) return null;
  const was = new Set(before.visibleIds);
  const now = new Set(after.visibleIds);
  return { gained: after.visibleIds.filter(id => !was.has(id)).length, lost: before.visibleIds.filter(id => !now.has(id)).length };
}

// Les lignes : combien de plus ou de moins quand on les compte (des lignes qui entrent et d'autres qui sortent se disent toutes les deux), sinon seulement « toutes » ou « certaines »
// (une condition apparaît ou disparaît) ; quand la table reste « selon les lignes » avant et après, les règles qui décident des lignes ne sont-elles plus les mêmes ?
// `implied` : le changement de rang de la lecture, que les phrases d'écriture ne répètent pas.
function rowLines(before, after) {
  const bothMixed = before.read === 'mixed' && after.read === 'mixed';
  const conditionMoved = (before.read === 'mixed') !== (after.read === 'mixed');
  const readRank = snap => (snap.read === 'mixed' ? 1 : 2);
  const moved = rowsMoved(before, after);
  const countChanged = moved && (moved.gained || moved.lost);
  const implied = countChanged || conditionMoved ? `${readRank(before)}>${readRank(after)}` : null;
  if (countChanged) {
    const more = n => plural(n, 'ligne', 'lignes');
    const { gained, lost } = moved;
    if (gained && lost) return { lines: [opens(`voit ${more(gained)} de plus`), closes(`ne voit plus ${more(lost)}`)], implied };
    const text = `voit ${more(gained || lost)} de ${gained ? 'plus' : 'moins'}`;
    return { lines: [gained ? opens(text) : closes(text)], implied };
  }
  if (bothMixed && !moved) {
    const move = conditionMove(before.rowRules.read, after.rowRules.read);
    const text = { wider: 'peut voir plus de lignes', narrower: 'peut voir moins de lignes', other: 'ne voit plus les mêmes lignes' }[move];
    return { lines: move ? [MOVE_KIND[move](`${text} (la condition change)`)] : [], implied };
  }
  if (!conditionMoved) return { lines: [], implied };
  const lines =
    after.read === 'mixed' ? [closes('ne voit plus que certaines lignes (selon une condition)')] : [opens('voit toutes les lignes')];
  return { lines, implied };
}

// Une condition sur l'ajout, la modification ou la suppression qui change alors que le droit reste « sous condition » avant et après : dite comme pour la lecture,
// sauf quand les lignes lues changent déjà (ce qu'on ne voit plus ne s'écrit plus non plus).
function conditionLines(before, after) {
  const groups = new Map(); // le sens -> les verbes qui bougent de la même façon
  for (const { key, verb } of WRITES) {
    if (before[key] !== 'mixed' || after[key] !== 'mixed') continue;
    const move = conditionMove(before.rowRules[key], after.rowRules[key]);
    if (!move) continue;
    if (!groups.has(move)) groups.set(move, []);
    groups.get(move).push(verb);
  }
  const text = {
    wider: v => `peut ${v} plus de lignes`,
    narrower: v => `peut ${v} moins de lignes`,
    other: v => `ne peut plus ${v} les mêmes lignes`,
  };
  return [...groups].map(([move, verbs]) =>
    MOVE_KIND[move](`${text[move](listed(move === 'other' ? verbs : verbs))} (la condition change)`),
  );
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

export function tableLines(before, after) {
  if (before.hidden && after.hidden) return [];
  if (before.hidden !== after.hidden) return visibilityLines(after);
  const rows = rowLines(before, after);
  return [
    ...rows.lines,
    ...columnLines(before.hiddenColumns, after.hiddenColumns, ['ne voit plus', 'voit']),
    ...writeLines(before, after, rows.implied),
    ...(rows.lines.length ? [] : conditionLines(before, after)),
    ...columnLines(before.lockedColumns, after.lockedColumns, ['ne peut plus modifier', 'peut modifier']),
  ];
}
