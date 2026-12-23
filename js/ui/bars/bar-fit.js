// Les deux barres tiennent chacune sur une rangée : à chaque dessin et à chaque changement de taille, on mesure ce qui tient et on replie le reste, dans un ordre fixe. Aucune largeur
// n'est écrite en dur : la même règle sert à toutes les tailles (le widget est un outil de bureau, sans version téléphone). Rien n'est peint entre la mesure et le repli.

const LOW_WINDOW = 700; // en dessous (portable), la hauteur est ce qui compte : une seule rangée en haut
const TWO_ROWS = 80;

// Les outils repliés reviennent sur la rangée, à leur place du dessin (`data-slot`).
function unfold(tools, pop) {
  if (!pop.children.length) return;
  const all = [...tools.children, ...pop.children].sort((a, b) => a.dataset.slot - b.dataset.slot);
  tools.append(...all);
}

// La barre du haut : pastilles « Voir en tant que » sur leur rangée quand la hauteur le permet et qu'elles tiennent sur deux lignes, sinon une liste déroulante (`data-compact`).
// Puis les outils : d'abord ce qui se lit aussi dans le panneau « Structure » (`data-short` : 1, sans « Réserver aux propriétaires » ; 2, « Structure » sans son état), puis un outil après
// l'autre dans « Plus ». Un cadre si étroit que même cela déborde (le widget dans une colonne de Grist) revient à la ligne plutôt que de sortir de l'écran (`data-wrap`).
export function fitTopbar(root) {
  const top = root.querySelector('header.top');
  if (!top) return;
  const tools = top.querySelector('.tools');
  const plus = top.querySelector('.plus');
  const pop = top.querySelector('.plus-pop');
  if (!pop.children.length) [...tools.children].forEach((el, i) => (el.dataset.slot = i));
  unfold(tools, pop);
  delete top.dataset.compact;
  delete top.dataset.short;
  delete top.dataset.wrap;
  plus.hidden = true;
  const cramped = top.querySelector('.who').getBoundingClientRect().height > TWO_ROWS || window.innerHeight < LOW_WINDOW;
  if (cramped) top.dataset.compact = 'true';
  const fits = () => tools.scrollWidth <= tools.clientWidth;
  for (const short of ['1', '2']) {
    if (fits()) return;
    top.dataset.short = short;
  }
  const foldable = [...tools.querySelectorAll('[data-fold]')].sort((a, b) => a.dataset.fold - b.dataset.fold);
  while (!fits() && foldable.length) {
    plus.hidden = false;
    pop.prepend(foldable.shift());
  }
  if (!fits()) top.dataset.wrap = 'true';
}

// La barre du bas, du plus bavard au plus court (`data-tight`) : 0, tout ; 1, des mots courts sur les boutons ; 2, la raison d'un « Valider » éteint et son geste derrière « Pourquoi « Valider »
// est éteint » ; 3, « Pourquoi ? » ; 4, sans la phrase qui compte les changements (le compte reste dans « Valider (n) ») ; 5, « Qui voit quoi » en icône ;
// 6, dans un cadre trop étroit pour tout cela, le retour à la ligne.
const TIGHTEST = 6;
export function fitBottomBar(root) {
  const bar = root.querySelector('footer.bot');
  if (!bar) return;
  const line = bar.querySelector('.pending');
  const fits = () => bar.scrollWidth <= bar.clientWidth && line.scrollWidth <= line.clientWidth;
  for (let tight = 0; tight <= TIGHTEST; tight++) {
    // Un mot par pas franchi (« t1 t2 t3 ») : le style de chaque pas ne se répète pas pour les suivants.
    bar.dataset.tight = Array.from({ length: tight }, (_, i) => `t${i + 1}`).join(' ');
    if (fits()) return;
  }
}
