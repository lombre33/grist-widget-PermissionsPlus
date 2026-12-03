// Ce qu'un calendrier montre, sans DOM, comme le calendrier de Grist : un mois (six semaines), une semaine ou un jour, les événements tirés des lignes que la personne regardée
// lit (début, fin comprise, titre : les colonnes que le widget a associées), rangés en couloirs quand ils se chevauchent. Les jours sont des numéros de jours depuis le 1er janvier 1970
// (UTC) : une date de Grist est un nombre de secondes, le jour est ce nombre divisé par 86 400. Les mots (Sun, Today, December…) sont ceux du calendrier, écrits en anglais quelle que soit la langue.
// Mesuré dans Grist 1.7 : une colonne cachée ou pas associée ne cache pas le calendrier, il se dessine quand même : sans début, aucun événement (et le jour d'aujourd'hui) ; sans titre, des barres vides.
import { decodeCell } from '../../acl/formula/formula-eval.js';
import { cellState, visibleCards } from './card-model.js';

const SECONDS = 86400;
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export const MODES = ['day', 'week', 'month'];
export const weekdayName = day => WEEKDAYS[(((day + 4) % 7) + 7) % 7];
const toDate = day => new Date(day * SECONDS * 1000);
export const dayNumber = day => toDate(day).getUTCDate();
const monthShort = day => MONTHS[toDate(day).getUTCMonth()].slice(0, 3);
const dayFromParts = (year, month, date) => Math.floor(Date.UTC(year, month, date) / (SECONDS * 1000));

// Le jour d'aujourd'hui (celui de l'horloge locale).
export function todayNumber(now = new Date()) {
  return dayFromParts(now.getFullYear(), now.getMonth(), now.getDate());
}

// Les jours affichés : six semaines (en commençant par le dimanche) pour un mois, sept jours pour une semaine, un seul pour un jour.
export function visibleDays(mode, day) {
  if (mode === 'day') return [day];
  const first = mode === 'month' ? dayFromParts(toDate(day).getUTCFullYear(), toDate(day).getUTCMonth(), 1) : day;
  const start = first - ((((first + 4) % 7) + 7) % 7);
  return Array.from({ length: mode === 'month' ? 42 : 7 }, (_, i) => start + i);
}

// Le titre de la barre : « December 2026 », « Nov 29 - Dec 5, 2026 », « Tue, Dec 1, 2026 ».
export function titleOf(mode, day) {
  const year = toDate(day).getUTCFullYear();
  if (mode === 'month') return `${MONTHS[toDate(day).getUTCMonth()]} ${year}`;
  if (mode === 'day') return `${weekdayName(day)}, ${monthShort(day)} ${dayNumber(day)}, ${year}`;
  const days = visibleDays('week', day);
  const [a, b] = [days[0], days[6]];
  return `${monthShort(a)} ${dayNumber(a)} - ${monthShort(b)} ${dayNumber(b)}, ${toDate(b).getUTCFullYear()}`;
}

// Le jour d'après (`step` +1) ou d'avant (−1) : un mois entier (même quantième, ramené au dernier jour si le mois est plus court), sept jours ou un jour.
export function moveDay(mode, day, step) {
  if (mode === 'day') return day + step;
  if (mode === 'week') return day + 7 * step;
  const d = toDate(day);
  const month = d.getUTCMonth() + step;
  const last = new Date(Date.UTC(d.getUTCFullYear(), month + 1, 0)).getUTCDate();
  return dayFromParts(d.getUTCFullYear(), month, Math.min(d.getUTCDate(), last));
}

// Les colonnes que le calendrier a associées et que cette personne lit : { startDate, endDate, title } (celles qui manquent, ou qui lui sont cachées, sont absentes).
export function mappedColumns(mapping, table, view) {
  const found = {};
  for (const [key, ref] of Object.entries(mapping || {})) {
    const column = table.columns.find(c => c.id === [].concat(ref)[0]);
    if (column && !(view.hiddenColumns || []).includes(column.colId)) found[key] = column;
  }
  return found;
}

// Les événements : une ligne lue par la personne, avec un début (la fin, à défaut le début ; le jour de fin est compris) ; { id, title, start, end } en numéros de jours.
// Sans colonne de début, aucun événement.
export function eventsOf(columns, rows, view, text) {
  if (!columns.startDate) return [];
  const dayOfCell = (column, row) => {
    const value = decodeCell(row[column.colId]);
    return typeof value === 'number' && Number.isFinite(value) && !cellState(view, column.colId, row.id).censored
      ? Math.floor(value / SECONDS)
      : null;
  };
  const events = [];
  for (const row of visibleCards(rows, view)) {
    const start = dayOfCell(columns.startDate, row);
    if (start === null) continue;
    const end = columns.endDate ? dayOfCell(columns.endDate, row) : null;
    const shown = columns.title && !cellState(view, columns.title.colId, row.id).censored;
    events.push({ id: row.id, title: shown ? text(columns.title, row) : '', start, end: end === null || end < start ? start : end });
  }
  return events;
}

// Les barres d'une rangée de jours (une semaine du mois, ou la semaine ou le jour affiché) : chaque événement qui la touche devient une barre
// { event, col, span, lane, starts, ends } rangée dans le premier couloir libre ; `starts`/`ends` disent si la barre commence/finit vraiment là (sinon elle continue d'une rangée à l'autre).
export function barsOf(events, first, count) {
  const last = first + count - 1;
  const touching = events
    .filter(e => e.end >= first && e.start <= last)
    .sort((a, b) => a.start - b.start || b.end - b.start - (a.end - a.start) || a.id - b.id);
  const laneEnds = [];
  return touching.map(event => {
    const from = Math.max(event.start, first);
    const to = Math.min(event.end, last);
    let lane = laneEnds.findIndex(end => end < from);
    if (lane < 0) lane = laneEnds.length;
    laneEnds[lane] = to;
    return { event, col: from - first, span: to - from + 1, lane, starts: event.start >= first, ends: event.end <= last };
  });
}

// Le calendrier d'une personne : les jours, le titre et les événements (aucun quand les lignes ne sont pas lues).
export function calendarModel(widget, table, view, { rows, loaded, text, today }, nav) {
  const events = loaded && !view.hidden ? eventsOf(mappedColumns(widget.calendar.mapping, table, view), rows, view, text) : [];
  const mode = MODES.includes(nav.mode) ? nav.mode : MODES.includes(widget.calendar.perspective) ? widget.calendar.perspective : 'week';
  const day = Number.isFinite(nav.day) ? nav.day : events.length ? events[0].start : today;
  return { mode, day, today, title: titleOf(mode, day), days: visibleDays(mode, day), events };
}
