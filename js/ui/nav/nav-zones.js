// Une zone repliable du bas du volet de gauche (tables sans page, pages cachées, tables cachées) : un titre qui est un bouton à flèche, comme celle des pages de Grist, et le compte qui reste
// visible quand la zone est repliée. Pendant une recherche, toutes les zones qui ont un résultat restent ouvertes (la flèche est alors éteinte, et le dit) : replier cacherait ce qu'on cherche.
import { h } from '../../../kit/js/dom.js';
import { icon } from '../parts/icons.js';

const WHILE_SEARCHING = 'La recherche montre toutes les zones : videz le champ de recherche pour en replier une.';

// `zone` : l'une de NAV_ZONES ; `title` : son nom ; `count` : ce qu'elle contient (le compte se lit même repliée), ou null ; `tip` : ce que dit son titre en infobulle ;
// `list` : { label, items }, ce qu'on dessine quand la zone est ouverte ; `searching` : la recherche du volet est en cours. Rend le titre, suivi de la liste quand la zone est ouverte.
export function foldableZone(store, { zone, title, count, tip = '', list, searching = false }) {
  const open = searching || !store.state.zonesFolded.has(zone);
  const listId = `pp-zone-${zone}`;
  const hint = open ? 'Cliquer pour replier.' : 'Cliquer pour déplier.';
  const heading = h(
    'h2',
    { class: `gh ${open ? '' : 'is-folded'}`, dataset: { zone } },
    h(
      'button',
      {
        type: 'button',
        class: 'ghbtn',
        id: `pp-zone-btn-${zone}`, // le focus d'un clavier revient sur ce bouton après le redessin (screen-memory.js)
        'aria-expanded': String(open),
        'aria-controls': open ? listId : null,
        disabled: searching,
        title: searching ? WHILE_SEARCHING : [tip, hint].filter(Boolean).join(' '),
        on: { click: () => store.toggleZone(zone) },
      },
      h('span', { class: 'ghchev' }, icon('chevron', { size: 16 })),
      h('span', { class: 'ghname' }, title),
      count === null ? null : h('span', { class: 'cnt' }, String(count)),
    ),
  );
  return open ? [heading, h('ul', { class: 'navlist', id: listId, 'aria-label': list.label }, list.items)] : [heading];
}
