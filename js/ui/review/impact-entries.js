// Les lignes de l'impact avant validation : ce qui s'ouvre ou se ferme pour qui (une entrée par cible), le rappel de ceux que rien ne touche et les trois chiffres du haut.
import { h } from '../../../kit/js/dom.js';
import { toneChip } from '../parts/basics.js';
import { withTip } from '../parts/tips.js';
import { isDerived, targetText } from '../../acl/simulate/impact.js';

// Les deux sortes d'entrées : ce que les personnes obtiennent en plus (à relire avant d'appliquer) ou en moins.
export const KIND_WORDS = {
  opens: { title: 'Accès élargis', hint: "Ces personnes verront ou pourront faire plus qu'avant : à relire avant d'appliquer." },
  closes: { title: 'Accès réduits', hint: "Ces personnes verront ou pourront faire moins qu'avant." },
};
const MAX_CAUSES = 2; // au-delà, « et N autres règles »
const CAUSE_WORDS = { removed: 'Règle retirée', added: 'Règle ajoutée' };

function chip(side) {
  return h('span', { class: 'imp-side' }, toneChip(side.tone, side.label), side.sub ? h('small', {}, side.sub) : null);
}

// Les règles du brouillon qui expliquent l'entrée : « Règle retirée : Tout le monde ne voit pas les lignes de « Projets » où… ». Elles disent aussi pour qui la règle valait,
// ce qui répond à « pourquoi les propriétaires, alors que je regardais un groupe ».
function causesList(causes) {
  if (!causes.length) return null;
  const more = causes.length - MAX_CAUSES;
  return h(
    'ul',
    { class: 'imp-why' },
    causes.slice(0, MAX_CAUSES).map(c => h('li', { title: c.text }, h('b', {}, `${CAUSE_WORDS[c.kind]} : `), c.text)),
    more > 0 ? h('li', { class: 'more' }, `et ${more} autre${more > 1 ? 's' : ''} règle${more > 1 ? 's' : ''}`) : null,
  );
}

function entryRow(e) {
  const who = e.who.names.length > 1 ? `${e.who.label} : ${e.who.names.join(', ')}` : e.who.label;
  const includes = e.who.includes || [];
  const why = e.causes.map(c => `${CAUSE_WORDS[c.kind]} : ${c.text}`);
  const detail = [
    `${who}${includes.length ? ` (y compris ${includes.join(', ')})` : ''} · ${targetText(e.target)} : ${e.lines.map(l => l.text).join(' ; ')}.`,
    ...why,
  ].join(' ');
  const derived = isDerived(e);
  return h(
    'li',
    {
      class: `imp-row ${e.kind}${e.public ? ' public' : ''}${derived ? ' derived' : ''}`,
      dataset: { kind: e.kind, who: e.who.names.join('|'), target: e.target.kind },
      title: detail,
    },
    h(
      'div',
      { class: 'who' },
      h('b', {}, e.who.label),
      includes.length ? h('span', { class: 'incl' }, `y compris ${includes.join(', ')}`) : null,
      h('span', { class: 'where' }, targetText(e.target)),
    ),
    h('div', { class: 'flow' }, chip(e.before), h('span', { class: 'arrow', 'aria-label': 'devient' }, '→'), chip(e.after)),
    e.public && !derived ? h('span', { class: 'tag' }, 'Public') : null,
    h(
      'ul',
      { class: 'lines' },
      e.lines.map(l => h('li', { class: l.kind }, l.text)),
    ),
    derived ? null : causesList(e.causes),
    e.who.names.length > 1 ? h('p', { class: 'names' }, e.who.names.join(', ')) : null,
  );
}

export function impactGroup(kind, entries) {
  const { title, hint } = KIND_WORDS[kind];
  return entries.length
    ? h(
        'section',
        { class: `imp-group ${kind}`, dataset: { group: kind } },
        h('h4', {}, `${title} (${entries.filter(e => !isDerived(e)).length})`),
        h('p', { class: 'imp-hint' }, hint),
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

// Les chiffres du haut. « Types d'utilisateurs touchés » compte les propriétaires, les éditeurs, les lecteurs, les groupes… ; « personnes de « ACL » » compte les lignes de la table des
// personnes (une table liée à la page) : le 9 de « 6 sur 9 » est le nombre de personnes de cette table, dit avec son nom. `source` : { table, role } de la table des personnes, ou rien.
const namesText = names => (names.length ? names.join(', ') : 'personne');
const roleWord = role => (role === 'viewers' ? 'lecteur' : 'éditeur');

export function impactStrip(impact, count, source = null) {
  const tile = (value, label, { cls = '', tip = '' } = {}) =>
    h(
      'div',
      tip ? withTip({ class: `imp-tile ${cls}`.trim() }, tip) : { class: `imp-tile ${cls}`.trim() },
      h('b', {}, value),
      h('span', {}, label),
    );
  const { types, people } = impact;
  const tiles = [
    tile(String(count), count > 1 ? 'changements' : 'changement'),
    tile(`${types.touched.length} sur ${types.total}`, "types d'utilisateurs touchés", {
      tip: `Touchés : ${namesText(types.touched)}. Pas touchés : ${namesText(types.untouched)}. Les types sont les propriétaires, les éditeurs, les lecteurs, les autres connectés et les groupes de la table des personnes.`,
    }),
  ];
  if (people.total && source) {
    const shown = people.touched.slice(0, 10);
    const rest = people.touched.length - shown.length;
    tiles.push(
      tile(`${people.touched.length} sur ${people.total}`, `personnes de « ${source.table} » touchées`, {
        tip: `La table « ${source.table} » compte ${people.total} personne${people.total > 1 ? 's' : ''} : chacune est comparée avant et après, avec ses groupes, comme ${roleWord(source.role)}. Touchées : ${namesText(shown)}${rest > 0 ? ` et ${rest} autre${rest > 1 ? 's' : ''}` : ''}.`,
      }),
    );
  }
  tiles.push(tile(String(impact.opens), impact.opens > 1 ? 'accès élargis' : 'accès élargi', { cls: impact.opens ? 'warn' : '' }));
  return h('div', { class: 'imp-strip', role: 'group', 'aria-label': 'En chiffres' }, ...tiles);
}
