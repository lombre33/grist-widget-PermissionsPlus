// Un calendrier tel que Grist le dessine dans la page (le widget Calendrier) : une barre (précédent, Today, suivant, le titre, Day / Week / Month), puis le mois en six semaines, ou la
// semaine ou le jour avec sa bande « All Day ». Les événements sont des barres grises (une barre verte à gauche quand l'événement commence là) tirées des lignes que la personne regardée
// lit (une colonne associée cachée ou absente ne cache pas le calendrier : sans début, il n'a aucun événement, comme dans Grist). Les mots du calendrier restent en anglais, comme dans Grist.
import { h } from '../../../kit/js/dom.js';
import { barsOf, calendarModel, dayNumber, MODES, moveDay, todayNumber, weekdayName } from '../../app/views/calendar-model.js';
import { cellView } from '../stage/cell.js';
import { icon } from '../parts/icons.js';

const LABELS = { day: 'Day', week: 'Week', month: 'Month' };

const textOf = settings => (column, row) => {
  const shown = cellView(column, row, settings);
  return shown.kind === 'chips' ? shown.chips.join(', ') : shown.text || '';
};

// La barre du haut : précédent, Today, suivant à gauche ; le titre au milieu ; la perspective à droite.
function toolbar(store, widget, model) {
  const go = patch => () => store.calendarGo(widget.id, patch);
  const step = (name, label, delta) =>
    h(
      'button',
      {
        type: 'button',
        class: 'cal-btn cal-arrow',
        'aria-label': label,
        title: label,
        on: { click: go({ mode: model.mode, day: moveDay(model.mode, model.day, delta) }) },
      },
      icon(name, { size: 16 }),
    );
  return h(
    'div',
    { class: 'cal-tools' },
    h(
      'div',
      { class: 'cal-nav' },
      step('left', 'Previous', -1),
      h('button', { type: 'button', class: 'cal-btn', on: { click: go({ mode: model.mode, day: model.today }) } }, 'Today'),
      step('right', 'Next', 1),
    ),
    h('div', { class: 'cal-title', 'aria-live': 'polite' }, model.title),
    h(
      'div',
      { class: 'cal-seg', role: 'group', 'aria-label': 'View' },
      MODES.map(mode =>
        h(
          'button',
          {
            type: 'button',
            class: `cal-btn${mode === model.mode ? ' is-on' : ''}`,
            'aria-pressed': String(mode === model.mode),
            on: { click: go({ mode }) },
          },
          LABELS[mode],
        ),
      ),
    ),
  );
}

// Les barres d'une rangée de jours : chaque événement est posé dans la grille de la rangée (colonne de départ, largeur en jours, couloir).
function barsRow(model, first, count) {
  return h(
    'div',
    { class: 'cal-bars', vars: { '--days': count } },
    barsOf(model.events, first, count).map(b =>
      h(
        'div',
        {
          class: `cal-bar${b.starts ? ' is-start' : ''}${b.ends ? ' is-end' : ''}`,
          title: b.event.title,
          dataset: { event: b.event.id },
          vars: { '--col': b.col + 1, '--span': b.span, '--lane': b.lane + 1 },
        },
        b.event.title,
      ),
    ),
  );
}

// Le mois : les noms des jours, puis six semaines de sept cases (le numéro du jour, un rond plein pour aujourd'hui) avec leurs barres.
function monthView(model) {
  const weeks = [0, 1, 2, 3, 4, 5].map(i => model.days.slice(i * 7, i * 7 + 7));
  return [
    h(
      'div',
      { class: 'cal-head' },
      model.days.slice(0, 7).map(d => h('span', {}, weekdayName(d))),
    ),
    h(
      'div',
      { class: 'cal-weeks' },
      weeks.map(days =>
        h(
          'div',
          { class: 'cal-week' },
          h(
            'div',
            { class: 'cal-cells' },
            days.map(d =>
              h(
                'div',
                { class: 'cal-day', dataset: { day: d } },
                h('span', { class: `cal-num${d === model.today ? ' is-today' : ''}` }, String(dayNumber(d))),
              ),
            ),
          ),
          barsRow(model, days[0], 7),
        ),
      ),
    ),
  ];
}

// La semaine ou le jour : une rangée de jours (le numéro en grand, le nom à côté ; les jours passés en gris, sauf le dimanche) et la bande « All Day » qui prend le reste de la hauteur.
function daysView(model) {
  const vars = { '--days': model.days.length };
  const head = h(
    'div',
    { class: 'cal-wh', vars },
    h('span'),
    model.days.map(d =>
      h(
        'span',
        { class: `cal-wd${d < model.today && weekdayName(d) !== 'Sun' ? ' is-past' : ''}`, dataset: { day: d } },
        h('b', {}, String(dayNumber(d))),
        h('small', {}, weekdayName(d)),
      ),
    ),
  );
  const body = h(
    'div',
    { class: 'cal-allday', vars },
    h('span', { class: 'cal-label' }, 'All Day'),
    h(
      'div',
      { class: 'cal-lane' },
      h(
        'div',
        { class: 'cal-cells' },
        model.days.map(d => h('div', { class: 'cal-day', dataset: { day: d } })),
      ),
      barsRow(model, model.days[0], model.days.length),
    ),
  );
  return [head, body];
}

export function renderCalendar(store, sim, widget, table, view, { showData }) {
  const loaded = showData && store.state.rows.has(table.tableId);
  const input = { rows: loaded ? store.rowsOf(table.tableId) : [], loaded, text: textOf(store.state.docSettings), today: todayNumber() };
  const model = calendarModel(widget, table, view, input, store.state.calendarAt.get(widget.id) || {});
  return h(
    'div',
    { class: 'cal-pane', dataset: { calendar: model.mode } },
    toolbar(store, widget, model),
    model.mode === 'month' ? monthView(model) : daysView(model),
  );
}
