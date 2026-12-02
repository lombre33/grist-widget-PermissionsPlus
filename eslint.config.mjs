// Les contrôles de ESLint : un nom employé sans être défini, ou défini sans servir. Rien d'autre (la mise en forme est celle de Prettier).
// ESLint n'est pas une dépendance du dépôt : `npx eslint@9 js test outils partage`.
export default [
  { ignores: ['kit/**', 'tuto/**', 'node_modules/**'] },
  {
    files: ['**/*.js', '**/*.mjs'],
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: 'module',
      globals: {
        window: 'readonly', document: 'readonly', navigator: 'readonly', console: 'readonly', setTimeout: 'readonly', clearTimeout: 'readonly', setInterval: 'readonly', clearInterval: 'readonly',
        requestAnimationFrame: 'readonly', cancelAnimationFrame: 'readonly', location: 'readonly', fetch: 'readonly', URL: 'readonly', URLSearchParams: 'readonly', CSS: 'readonly',
        process: 'readonly', Buffer: 'readonly', localStorage: 'readonly', sessionStorage: 'readonly', addEventListener: 'readonly', removeEventListener: 'readonly',
        innerWidth: 'readonly', innerHeight: 'readonly', parent: 'readonly', getComputedStyle: 'readonly', MutationObserver: 'readonly', ResizeObserver: 'readonly',
        HTMLElement: 'readonly', Node: 'readonly', NodeFilter: 'readonly', Event: 'readonly', KeyboardEvent: 'readonly', MouseEvent: 'readonly', AbortController: 'readonly',
        structuredClone: 'readonly', queueMicrotask: 'readonly', TextEncoder: 'readonly', TextDecoder: 'readonly', crypto: 'readonly', atob: 'readonly', btoa: 'readonly',
        grist: 'readonly', Blob: 'readonly', FileReader: 'readonly', Intl: 'readonly', screen: 'readonly', history: 'readonly', Image: 'readonly', DOMParser: 'readonly',
        IntersectionObserver: 'readonly', matchMedia: 'readonly', scrollTo: 'readonly', devicePixelRatio: 'readonly', performance: 'readonly', globalThis: 'readonly',
        AbortSignal: 'readonly', Headers: 'readonly', Request: 'readonly', Response: 'readonly', FormData: 'readonly', WebSocket: 'readonly', Worker: 'readonly',
        axe: 'readonly', Element: 'readonly', HTMLInputElement: 'readonly', CustomEvent: 'readonly', DOMException: 'readonly', getSelection: 'readonly', open: 'readonly', alert: 'readonly',
      },
    },
    rules: { 'no-undef': 'error', 'no-unused-vars': ['error', { args: 'none', caughtErrors: 'none', ignoreRestSiblings: true }] },
  },
];
