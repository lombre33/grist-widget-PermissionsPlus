// Les lignes de l'impact avant validation : ce qui s'ouvre ou se ferme pour qui (une entrée par cible), le rappel de ceux que rien ne touche et les trois chiffres du haut.
import { h } from '../../../kit/js/dom.js';
import { toneChip } from '../parts/basics.js';
import { isDerived, targetText } from '../../acl/simulate/impact.js';

function chip(side) {
  return h('span', { class: 'imp-side' }, toneChip(side.tone, side.label), side.sub ? h('small', {}, side.sub) : null);
}

function entryRow(e) {
  const who = e.who.names.length > 1 ? `${e.who.label} : ${e.who.names.join(', ')}` : e.who.label;
  const detail = `${who} · ${targetText(e.target)} : ${e.lines.map(l => l.text).join(' ; ')}.`;
  const tag = e.kind === 'opens' ? (e.public ? 'Ouvre · public' : 'Ouvre') : 'Ferme';
  const derived = isDerived(e);
  return h(
    'li',
    {
      class: `imp-row ${e.kind}${e.public ? ' public' : ''}${derived ? ' derived' : ''}`,
      dataset: { kind: e.kind, who: e.who.names.join('|'), target: e.target.kind },
      title: detail,
    },
    h('div', { class: 'who' }, h('b', {}, e.who.label), h('span', { class: 'where' }, targetText(e.target))),
    h('div', { class: 'flow' }, chip(e.before), h('span', { class: 'arrow', 'aria-label': 'devient' }, '→'), chip(e.after)),
    derived ? null : h('span', { class: 'tag' }, tag),
    h(
      'ul',
      { class: 'lines' },
      e.lines.map(l => h('li', { class: l.kind }, l.text)),
    ),
    e.who.names.length > 1 ? h('p', { class: 'names' }, e.who.names.join(', ')) : null,
  );
}

export function impactGroup(title, kind, entries) {
  return entries.length
    ? h(
        'section',
        { class: `imp-group ${kind}`, dataset: { group: kind } },
        h('h4', {}, `${title} (${entries.filter(e => !isDerived(e)).length})`),
        h('ul', { class: 'imp-list' }, entries.map(entryRow)),
      )
    : null;
}

export function untouchedNote(impact) {
  const names = [...impact.types.untouched.filter(n => n !== 'Propriétaires'), ...impact.people.untouched];
  if (!names.length) return null;
  const shown = names.slice(0, 3).join(', ') + (names.length > 3 ? ` et ${names.length - 3} autre${names.length > 4 ? 's' : ''}` : '');
  return h('p', { class: 'fnote muted', id: 'pp-impact-untouched', title: names.join(', ') }, `Rien ne change pour : ${shown}.`);
}

export function impactStrip(impact, count) {
  const people = impact.people.total ? impact.people : null;
  const touched = people || impact.types;
  const tile = (value, label, cls = '') => h('div', { class: `imp-tile ${cls}`.trim() }, h('b', {}, value), h('span', {}, label));
  return h(
    'div',
    { class: 'imp-strip', role: 'group', 'aria-label': 'En chiffres' },
    tile(String(count), count > 1 ? 'changements' : 'changement'),
    tile(`${touched.touched.length} sur ${touched.total}`, people ? 'personnes touchées' : 'types touchés'),
    tile(String(impact.opens), impact.opens > 1 ? 'accès élargis' : 'accès élargi', impact.opens ? 'warn' : ''),
  );
}
