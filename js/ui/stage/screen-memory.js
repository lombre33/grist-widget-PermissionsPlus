// Ce qui garde la place de la personne quand tout est redessiné (à chaque clic) : les défilements, les « Détails » dépliés et l'élément qui avait le focus.
const SCROLLERS = ['.gnav', '.stage', '.rp', '.up', '.spanel', '.ls-list', '.ls-scroll', '.mx-wrap', '.mx-pick']; // le volet de gauche, le centre, les panneaux, la relecture (sa liste et son point), la grille « Qui voit quoi » et son menu « Colonnes »
const FOCUS_KEYS = ['key', 'fk', 'persona', 'restore', 'cell', 'mx', 'fold']; // les attributs `data-*` qui reconnaissent un bouton après le redessin

// Comment retrouver l'élément qui a le focus : son identifiant, ou son premier attribut `data-*` connu ; null s'il n'y en a pas.
function focusSelector() {
  const el = document.activeElement;
  if (!el || el === document.body || !el.dataset) return null;
  if (el.id) return `#${CSS.escape(el.id)}`;
  const key = FOCUS_KEYS.find(k => el.dataset[k]);
  return key ? `${el.tagName.toLowerCase()}[data-${key}="${CSS.escape(el.dataset[key])}"]` : null;
}

// Le défilement d'un élément et, s'il en porte une, la clé de ce qu'il montre (`data-scroll-key`) : un autre contenu (un autre point de la relecture) repart du haut.
const scrollOf = el => (el ? [el.scrollTop, el.scrollLeft, el.dataset.scrollKey || ''] : null);
function scrollTo(el, position) {
  if (!el || !position || (el.dataset.scrollKey || '') !== position[2]) return;
  [el.scrollTop, el.scrollLeft] = position;
}

// Les « Détails » d'un message (basics.js, detailsBlock) se reconnaissent à leur texte : le même message reste déplié.
const DETAILS = 'details.long';

export function createScreenMemory(root) {
  return {
    // À appeler juste avant de redessiner.
    save() {
      const field = document.activeElement;
      return {
        focus: focusSelector(),
        selection: field && typeof field.selectionStart === 'number' ? [field.selectionStart, field.selectionEnd] : null,
        scrolls: SCROLLERS.map(selector => scrollOf(root.querySelector(selector))),
        grids: [...root.querySelectorAll('.gridwrap')].map(scrollOf),
        opened: [...root.querySelectorAll(`${DETAILS}[open]`)].map(el => el.textContent),
      };
    },
    // À appeler juste après : les défilements d'abord, puis le focus (sans que la page défile pour le montrer).
    restore({ focus, selection, scrolls, grids, opened }) {
      if (opened.length) for (const el of root.querySelectorAll(DETAILS)) el.open = opened.includes(el.textContent);
      SCROLLERS.forEach((selector, i) => scrollTo(root.querySelector(selector), scrolls[i]));
      root.querySelectorAll('.gridwrap').forEach((el, i) => scrollTo(el, grids[i]));
      const el = focus && root.querySelector(focus);
      if (el) el.focus({ preventScroll: true });
      if (el && selection && typeof el.setSelectionRange === 'function') el.setSelectionRange(selection[0], selection[1]); // le point d'insertion d'un champ ne saute pas à la fin
    },
  };
}
