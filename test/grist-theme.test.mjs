// Les couleurs du volet de gauche viennent du thème de Grist (js/ui/stage/grist-theme.js) : on ne garde que les couleurs voulues et celles auxquelles elles renvoient, jamais une autre valeur.
// Sans navigateur ; le même câblage dans un vrai Grist : test/reel/volet-gauche.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { THEME_KEYS, THEME_PREFIX, applyGristTheme, themeVariables } from '../js/ui/stage/grist-theme.js';

// Un thème comme Grist l'envoie : des couleurs, dont certaines renvoient à d'autres variables du thème.
const theme = () => ({
  appearance: 'light',
  name: 'GristLight',
  colors: {
    body: '#262633',
    secondary: '#929299',
    white: '#ffffff',
    'bg-secondary': '#f7f7f7',
    'bg-emphasis': '#262633',
    'bg-tertiary': 'rgba(217,217,217,0.6)',
    'very-light': 'var(--grist-theme-white)',
    text: 'var(--grist-theme-body)',
    'page-panels-left-panel-bg': 'var(--grist-theme-bg-secondary)',
    'left-panel-page-hover-bg': 'var(--grist-theme-bg-tertiary)',
    'left-panel-active-page-bg': 'var(--grist-theme-bg-emphasis)',
    'left-panel-active-page-fg': 'var(--grist-theme-very-light)',
    'left-panel-page-initials-bg': 'var(--grist-theme-secondary)',
    'left-panel-page-initials-fg': 'var(--grist-theme-white)',
    'left-panel-page-emoji-fg': 'var(--grist-theme-white)',
    'left-panel-page-emoji-outline': '#bdbdbd',
    'control-secondary-fg': 'var(--grist-theme-secondary)',
    'font-family': 'Helvetica, Arial',
    'logo-size': '22px 22px',
    'unrelated-bg': '#ff0000',
  },
});

test("thème de Grist : les dix couleurs du volet et celles auxquelles elles renvoient, rien d'autre", () => {
  const vars = themeVariables(theme());
  for (const key of THEME_KEYS) assert.ok(key in vars, `la couleur ${key} est reprise`);
  for (const target of ['body', 'secondary', 'white', 'bg-secondary', 'bg-emphasis', 'bg-tertiary', 'very-light'])
    assert.ok(target in vars, `${target} est repris, les couleurs y renvoient`);
  assert.equal(vars['bg-tertiary'], 'rgba(217,217,217,0.6)');
  assert.ok(
    !('unrelated-bg' in vars) && !('font-family' in vars) && !('logo-size' in vars),
    "une autre variable du thème n'est pas reprise",
  );
});

test("thème de Grist : une valeur qui n'est pas une couleur est ignorée (adresse, police, variable d'ailleurs, boucle)", () => {
  const evil = theme();
  Object.assign(evil.colors, {
    'left-panel-active-page-bg': 'url(https://exemple.test/pixel.png)',
    'left-panel-page-hover-bg': 'var(--autre)',
    'left-panel-page-initials-bg': 'red; background: url(x)',
    'left-panel-page-initials-fg': 'var(--grist-theme-loop-a)',
    'loop-a': 'var(--grist-theme-loop-b)',
    'loop-b': 'var(--grist-theme-loop-a)',
    'control-secondary-fg': 12,
    text: '',
  });
  const vars = themeVariables(evil);
  for (const key of [
    'left-panel-active-page-bg',
    'left-panel-page-hover-bg',
    'left-panel-page-initials-bg',
    'control-secondary-fg',
    'text',
  ])
    assert.ok(!(key in vars), `${key} : valeur refusée`);
  assert.ok(vars['left-panel-page-initials-fg'] && vars['loop-a'] && vars['loop-b'], 'une boucle de renvois se termine');
  for (const value of Object.values(vars)) assert.doesNotMatch(value, /url\(|;|@import/i);
  for (const bad of [null, undefined, 'rouge', 3, [], {}, { colors: null }, { colors: 'x' }, { colors: [] }])
    assert.deepEqual(themeVariables(bad), {}, `thème invalide : ${JSON.stringify(bad)}`);
  assert.equal(
    Object.keys(themeVariables({ colors: Object.create({ text: '#000' }) })).length,
    0,
    "une valeur héritée du prototype n'est pas lue",
  );
});

test('thème de Grist : les variables sont posées sur la page, par le DOM, sous le préfixe --grist-theme-', () => {
  const set = [];
  const root = { style: { setProperty: (name, value) => set.push([name, value]) } };
  const count = applyGristTheme(theme(), root);
  assert.equal(count, set.length);
  assert.ok(count >= THEME_KEYS.length);
  assert.ok(set.every(([name]) => name.startsWith(THEME_PREFIX)));
  assert.deepEqual(
    set.find(([name]) => name === '--grist-theme-left-panel-active-page-bg'),
    ['--grist-theme-left-panel-active-page-bg', 'var(--grist-theme-bg-emphasis)'],
  );
  assert.equal(applyGristTheme(null, root), 0, "sans thème, rien n'est posé");
});
