// Les couleurs du volet de gauche, prises à Grist lui-même. Grist envoie son thème au widget (`grist.onThemeChange` : { appearance, name, colors }) ; son script d'API
// voudrait les poser dans une feuille de style en ligne, que la politique de sécurité du widget refuse (`style-src 'self'`). On les pose donc par le DOM (CSSOM, ce que la politique permet),
// en ne gardant que les dix couleurs du volet des pages et celles auxquelles elles renvoient, et seulement si la valeur est une couleur : une adresse, une police ou toute autre valeur est ignorée.
// Sans Grist (ou avec un Grist qui n'envoie pas son thème), css/app.css a ses propres valeurs, celles de Grist 1.7.
export const THEME_PREFIX = '--grist-theme-';

// Les couleurs lues : les noms que Grist leur donne dans son thème.
export const THEME_KEYS = [
  'page-panels-left-panel-bg',
  'text',
  'left-panel-page-hover-bg',
  'left-panel-active-page-bg',
  'left-panel-active-page-fg',
  'left-panel-page-initials-bg',
  'left-panel-page-initials-fg',
  'left-panel-page-emoji-fg',
  'left-panel-page-emoji-outline',
  'control-secondary-fg',
];

// Une couleur : #hex, rgb()/rgba()/hsl()/hsla(), un mot (transparent, lightgrey) ou le renvoi à une autre variable du thème. Rien d'autre.
const COLOR =
  /^(?:#[0-9a-f]{3,8}|(?:rgb|hsl)a?\(\s*[\d.]+(?:deg)?%?(?:\s*[,/]?\s*[\d.]+%?){2,3}\s*\)|var\(--grist-theme-[a-z0-9-]+\)|[a-z]{3,20})$/i;
const REFERENCE = /var\(--grist-theme-([a-z0-9-]+)\)/g;

// Les variables à poser pour ce thème : { nom: valeur }, les couleurs voulues et celles auxquelles elles renvoient (de proche en proche).
export function themeVariables(theme) {
  const colors = theme && typeof theme === 'object' ? theme.colors : null;
  if (!colors || typeof colors !== 'object') return {};
  const out = {};
  const take = name => {
    if (Object.hasOwn(out, name) || !Object.hasOwn(colors, name) || typeof colors[name] !== 'string') return;
    const value = colors[name].trim();
    if (!COLOR.test(value)) return;
    out[name] = value;
    for (const [, next] of value.matchAll(REFERENCE)) take(next);
  };
  THEME_KEYS.forEach(take);
  return out;
}

// Pose le thème de Grist sur la page : retourne le nombre de variables posées.
export function applyGristTheme(theme, root = document.documentElement) {
  const vars = themeVariables(theme);
  for (const [name, value] of Object.entries(vars)) root.style.setProperty(THEME_PREFIX + name, value);
  return Object.keys(vars).length;
}
