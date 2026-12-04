// Ce que dit la page quand le document ne se lit pas : la vraie cause, avec le geste qui débloque, au lieu d'un « Chargement… » qui ne finit pas ou d'un conseil qui n'a rien à voir.
import { loadErrorText } from '../state/role.js';

// Le script d'API de Grist répond « Unknown forward destination » quand la page n'est pas dans un widget de Grist (ouverte seule dans un onglet, ou dans le cadre d'un autre site).
const OUTSIDE = /Unknown forward destination|not in an iframe|window\.parent/i;

export const OUTSIDE_GRIST =
  "Ce widget ne s'ouvre pas seul dans le navigateur : il lit un document Grist. Dans votre document, ajoutez à une page un widget « Personnalisé », collez l'adresse de ce widget, " +
  "et donnez-lui l'accès complet au document (panneau de droite de Grist). Rien n'est lu ni modifié ici.";

// Au-delà de ce délai sans réponse de Grist, la page dit que le chargement est long (et propose de recharger) : elle ne l'abandonne pas, le document peut être gros.
export const SLOW_LOAD_MS = 20000;
export const SLOW_LOAD =
  'Le document met longtemps à se charger (plus de 20 secondes). Patientez encore un peu : un gros document est lent à lire. Si rien ne vient, rechargez la page, ' +
  "et vérifiez que le widget a l'accès complet (panneau de droite de Grist, « Widget personnalisé »).";

// Le texte du bandeau quand la lecture du document échoue. `framed` : la page est-elle dans un cadre (un widget de Grist l'est toujours).
export function bootErrorText(message, { framed = true } = {}) {
  const text = String(message || '');
  if (!framed || OUTSIDE.test(text)) return OUTSIDE_GRIST;
  return loadErrorText(text);
}

// Une erreur du navigateur qu'il est inutile de dire : la boucle de redimensionnement de ResizeObserver, sans conséquence, ou une erreur d'un script d'un autre site, dont rien n'est lisible.
export function worthReporting(event) {
  const text = String((event && event.message) || '');
  if (/ResizeObserver loop/i.test(text)) return false;
  return Boolean(event && event.error);
}
