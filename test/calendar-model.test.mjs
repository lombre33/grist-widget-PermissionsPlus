// Le calendrier comme le widget de Grist le calcule : six semaines de dimanche à samedi, titres, navigation, événements à fin comprise rangés en couloirs, colonnes associées.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  barsOf,
  calendarModel,
  dayNumber,
  eventsOf,
  mappedColumns,
  moveDay,
  titleOf,
  todayNumber,
  visibleDays,
  weekdayName,
} from '../js/app/views/calendar-model.js';

const DAY = 86400;
const day = (y, m, d) => todayNumber(new Date(y, m - 1, d));
const column = (id, colId, type = 'Text') => ({ id, colId, label: colId, type, widgetOptions: '' });
const table = { tableId: 'T', columns: [column(1, 'Nom'), column(2, 'Debut', 'Date'), column(3, 'Fin', 'Date')] };
const widget = (mapping, perspective = 'month') => ({ calendar: { perspective, mapping } });
const full = { startDate: 2, endDate: 3, title: 1 };
const view = (extra = {}) => ({
  hiddenColumns: [],
  table: { update: 'allow' },
  rowAccess: {},
  censored: {},
  readOnlyCells: {},
  colState: {},
  removedRows: [],
  ...extra,
});
const rows = [
  { id: 1, Nom: 'Refonte', Debut: day(2026, 12, 1) * DAY, Fin: day(2026, 12, 4) * DAY },
  { id: 2, Nom: 'Migration', Debut: day(2026, 12, 5) * DAY, Fin: day(2026, 12, 9) * DAY },
];
const text = (c, r) => String(r[c.colId]);

test('un mois fait six semaines de dimanche à samedi (décembre 2026 : du 29 novembre au 9 janvier)', () => {
  const days = visibleDays('month', day(2026, 12, 3));
  assert.equal(days.length, 42);
  assert.deepEqual([weekdayName(days[0]), dayNumber(days[0]), dayNumber(days[41])], ['Sun', 29, 9]);
  assert.equal(visibleDays('week', day(2026, 12, 3)).length, 7);
  assert.deepEqual(visibleDays('day', day(2026, 12, 3)), [day(2026, 12, 3)]);
});

test('les titres sont ceux de la barre du widget', () => {
  assert.equal(titleOf('month', day(2026, 12, 3)), 'December 2026');
  assert.equal(titleOf('week', day(2026, 12, 3)), 'Nov 29 - Dec 5, 2026');
  assert.equal(titleOf('day', day(2026, 12, 1)), 'Tue, Dec 1, 2026');
});

test('précédent et suivant : un mois (ramené au dernier jour du mois plus court), sept jours ou un jour', () => {
  assert.equal(moveDay('month', day(2026, 1, 31), 1), day(2026, 2, 28));
  assert.equal(moveDay('month', day(2026, 12, 3), -1), day(2026, 11, 3));
  assert.equal(moveDay('week', day(2026, 12, 3), 1), day(2026, 12, 10));
  assert.equal(moveDay('day', day(2026, 12, 3), -1), day(2026, 12, 2));
});

test('les événements durent de leur début à leur fin comprise, rangés en couloirs, et continuent d’une rangée à l’autre', () => {
  const events = eventsOf({ startDate: table.columns[1], endDate: table.columns[2], title: table.columns[0] }, rows, view(), text);
  assert.deepEqual(
    events.map(e => [e.title, e.end - e.start + 1]),
    [
      ['Refonte', 4],
      ['Migration', 5],
    ],
  );
  const first = day(2026, 11, 29);
  const week1 = barsOf(events, first, 7);
  assert.deepEqual(
    week1.map(b => [b.event.title, b.col, b.span, b.starts, b.ends]),
    [
      ['Refonte', 2, 4, true, true],
      ['Migration', 6, 1, true, false],
    ],
  );
  const week2 = barsOf(events, first + 7, 7);
  assert.deepEqual(
    week2.map(b => [b.event.title, b.col, b.span, b.starts, b.ends]),
    [['Migration', 0, 4, false, true]],
  );
  const crossing = barsOf(
    [
      { id: 1, title: 'a', start: first, end: first + 2 },
      { id: 2, title: 'b', start: first + 1, end: first + 1 },
    ],
    first,
    7,
  );
  assert.deepEqual(
    crossing.map(b => b.lane),
    [0, 1],
  );
});

test('les colonnes associées : une colonne cachée à cette personne ou pas associée est absente', () => {
  assert.deepEqual(Object.keys(mappedColumns(full, table, view())), ['startDate', 'endDate', 'title']);
  assert.deepEqual(Object.keys(mappedColumns(full, table, view({ hiddenColumns: ['Fin'] }))), ['startDate', 'title']);
  assert.deepEqual(Object.keys(mappedColumns({ startDate: 2 }, table, view())), ['startDate']);
});

test('comme dans Grist, le calendrier se dessine quand même : sans début aucun événement, sans titre des barres vides', () => {
  const today = day(2026, 12, 3);
  const input = { rows, loaded: true, text, today };
  const noStart = calendarModel(widget(full), table, view({ hiddenColumns: ['Debut'] }), input, {});
  assert.deepEqual([noStart.events.length, noStart.day], [0, today]);
  const noTitle = calendarModel(widget({ startDate: 2, endDate: 3 }), table, view(), input, {});
  assert.deepEqual(
    noTitle.events.map(e => e.title),
    ['', ''],
  );
  const noEnd = calendarModel(widget({ startDate: 2, title: 1 }), table, view(), input, {});
  assert.deepEqual(
    noEnd.events.map(e => e.end - e.start),
    [0, 0],
  );
});

test('une case de début cachée, une ligne cachée ou une date absente : pas d’événement', () => {
  const columns = { startDate: table.columns[1], endDate: table.columns[2], title: table.columns[0] };
  assert.equal(eventsOf(columns, rows, view({ censored: { 1: ['Debut'] } }), text).length, 1);
  assert.equal(eventsOf(columns, rows, view({ removedRows: [2] }), text).length, 1);
  assert.equal(eventsOf(columns, [{ id: 3, Nom: 'x', Debut: null, Fin: null }], view(), text).length, 0);
});

test('au départ le calendrier s’ouvre sur la perspective du widget et le début du premier événement', () => {
  const today = day(2026, 12, 3);
  const m = calendarModel(widget(full, 'week'), table, view(), { rows, loaded: true, text, today }, {});
  assert.deepEqual([m.mode, m.day, m.events.length], ['week', day(2026, 12, 1), 2]);
  const moved = calendarModel(widget(full, 'week'), table, view(), { rows, loaded: true, text, today }, { mode: 'month', day: today });
  assert.deepEqual([moved.mode, moved.title], ['month', 'December 2026']);
  assert.equal(calendarModel(widget(full), table, view(), { rows, loaded: false, text, today }, {}).events.length, 0);
});
