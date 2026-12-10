// « Tout donner » et « tout retirer » : un droit (ajouter, lire, modifier, supprimer) donné ou retiré à un public sur TOUT le document, pour repartir de zéro d'un côté ou de l'autre.
// Aucun DOM, aucun document ici : des fonctions sur le modèle des règles (model.js), essayables sans navigateur (test/droits-document.test.mjs).
//
// Un geste, c'est trois choses :
//  1. la remise à zéro : les règles que ce public a déjà sur ce droit sont retirées ou amputées de ce droit (`resetPlan`), pour que rien ne vienne contredire le geste ;
//  2. une règle sur le document entier (« tous les autres » de Grist : les tables d'aujourd'hui comme celles de demain) ;
//  3. la même règle en tête des listes de règles précises (une table, une colonne) qui diraient encore autre chose pour ce public (`reachRules`, document-reach.js) : Grist lit
//     d'abord la colonne, puis la table, puis le document, et la première règle qui dit le droit décide.
// « Tout retirer » sur la lecture retire aussi l'ajout, la modification et la suppression : sans lecture, le reste n'a pas de sens (et Grist laisse écrire une personne qui ne lit pas).
import { audienceFormula } from './draft.js';
import { lenientPermissions, permissionsToText } from './permissions.js';
import { splitWho } from '../words/rules-who.js';

export const DOC_RIGHTS = [
  { key: 'create', letter: 'C', word: 'Ajouter', verb: 'ajouter des lignes' },
  { key: 'read', letter: 'R', word: 'Lire', verb: 'lire' },
  { key: 'update', letter: 'U', word: 'Modifier', verb: 'modifier' },
  { key: 'delete', letter: 'D', word: 'Supprimer', verb: 'supprimer des lignes' },
];
export const GOALS = ['give', 'take', 'clear'];
const KEYS = DOC_RIGHTS.map(r => r.key);

// Une règle posée par « tout donner / tout retirer » : celle du brouillon (`gesture`) ou, une fois validée, celle que son mémo dit (« Permissions+ : Tout retirer « Lire » sur toutes les tables… »).
export const isGestureRule = rule => Boolean(rule.gesture) || /^Permissions\+ : (Tout donner|Tout retirer) « /.test(rule.memo || '');

export const audienceKey = audience => `${audience.kind}:${audience.value ?? ''}`;
export const sameAudience = (a, b) => Boolean(a && b) && audienceKey(a) === audienceKey(b);

// Ce que le geste fixe : les droits accordés (`allow`) et refusés (`deny`). « Retirer la lecture » retire tout (voir plus haut) ; « comme avant » ne fixe rien.
export function bitsOf(right, goal) {
  if (goal === 'give') return { allow: [right], deny: [] };
  if (goal === 'take') return { allow: [], deny: right === 'read' ? [...KEYS] : [right] };
  return { allow: [], deny: [] };
}

// Les droits qu'un geste remet à zéro : ceux qu'il fixe, et, pour « comme avant » ou le choix du droit de lecture, celui qu'on nomme.
export const resetBits = (right, goal) =>
  goal === 'clear' ? [right] : [...new Set([right, ...bitsOf(right, goal).allow, ...bitsOf(right, goal).deny])];

// Le texte de droits d'une règle : « +R », « -CRUD », « +U-CD ».
export function textOf({ allow, deny }) {
  const letters = keys =>
    DOC_RIGHTS.filter(r => keys.includes(r.key))
      .map(r => r.letter)
      .join('');
  return `${allow.length ? `+${letters(allow)}` : ''}${deny.length ? `-${letters(deny)}` : ''}`;
}

// La règle du document entier d'un geste, pour les droits `bits` ({ allow, deny }) ; null quand il n'y a rien à poser (« comme avant », ou un public qu'on ne sait pas écrire).
export function documentRule({ audience, people, bits, memo }) {
  const who = audienceFormula(audience, people);
  const permissionsText = textOf(bits);
  return who && permissionsText ? { tableId: '*', colIds: '*', aclFormula: who, permissionsText, memo } : null;
}

// Ce que les règles du document entier disent déjà de ce public, droit par droit : 'give', 'take' ou null (pas de règle propre à ce public qui le dise, sans condition sur la ligne).
export function documentState(model, audience, people) {
  const out = Object.fromEntries(KEYS.map(key => [key, null]));
  const res = model.resources.find(r => r.tableId === '*' && r.colIds === '*');
  for (const rule of (res && res.rules) || []) {
    if (rule.disabled) continue;
    const split = splitWho(rule.aclFormula, people);
    if (!sameAudience(split.audience, audience) || split.cond) continue;
    const set = lenientPermissions(rule.permissionsText);
    for (const key of KEYS) if (set[key] && out[key] === null) out[key] = set[key] === 'allow' ? 'give' : 'take';
  }
  return out;
}

// Une règle « Masquer » (ce que le widget écrit pour cacher) : elle retire la lecture et, avec elle, tout le reste (table, lignes) ou la modification (colonne).
// Retirer la lecture d'une telle règle la retire en entier : « tout donner » sur Lire ne laisse pas une table cachée devenue « lecture seule ».
function isHide(set, colIds) {
  const denies = key => set[key] === 'deny';
  return colIds === '*' ? KEYS.every(denies) : denies('read') && denies('update');
}

// La règle privée des droits `bits` : { text (ce qui reste, '' si plus rien), whole (règle retirée en entier) } ; null si elle n'en dit aucun.
export function stripped(rule, colIds, bits) {
  const set = lenientPermissions(rule.permissionsText);
  if (!bits.some(key => set[key])) return null;
  if (bits.includes('read') && set.read === 'deny' && isHide(set, colIds)) return { text: '', whole: true };
  for (const key of bits) set[key] = '';
  const text = permissionsToText(set);
  return { text, whole: !text };
}

// Le plan de la remise à zéro d'un public sur des droits : parmi les règles du modèle voulu (document et brouillon), celles qui visent ce public, et seulement lui, sans le « sauf » d'un
// autre groupe ni un rôle plus large. `bits` : les droits à remettre à zéro (['read']…).
// Rend { removed (identifiants de règles du document à retirer), edits (identifiant -> nouveaux droits), choiceIds (choix du brouillon à retirer), rawEdits (règles du brouillon à
// changer : rawId -> droits, ou null pour la retirer), touched ([{ tableId, colIds, rule, after, whole }], pour le dire) }.
//  `keepText` : les droits de la règle du document entier que le geste va poser ; une règle du document qui dit déjà exactement cela pour ce public est gardée (`plan.kept`), pas retirée puis reposée.
export function resetPlan(model, { audience, people, bits, keepText = '' }) {
  const plan = { removed: [], edits: {}, choiceIds: [], rawEdits: new Map(), touched: [], kept: null };
  const wanted = keepText && permissionsToText(lenientPermissions(keepText));
  for (const res of model.resources) {
    if (res.tableId === '*SPECIAL') continue;
    for (const rule of res.rules) {
      if (rule.disabled) continue;
      const split = splitWho(rule.aclFormula, people);
      if (!sameAudience(split.audience, audience)) continue;
      if (
        wanted &&
        !plan.kept &&
        !split.cond &&
        res.tableId === '*' &&
        permissionsToText(lenientPermissions(rule.permissionsText)) === wanted
      ) {
        plan.kept = rule;
        continue;
      }
      const cut = stripped(rule, res.colIds, bits);
      if (!cut) continue;
      if (!take(plan, rule, cut)) continue;
      plan.touched.push({ tableId: res.tableId, colIds: res.colIds, rule, after: cut.text, whole: cut.whole });
    }
  }
  return plan;
}

// Inscrit dans le plan ce qui arrive à cette règle ; false quand elle n'est pas à nous de la changer (une règle issue d'un choix qui garde d'autres droits, ou une copie de colonne).
function take(plan, rule, cut) {
  if (rule.rawId) {
    plan.rawEdits.set(rule.rawId, cut.whole ? null : cut.text);
    return true;
  }
  if (rule.id) {
    if (cut.whole) plan.removed.push(rule.id);
    else plan.edits[rule.id] = cut.text;
    return true;
  }
  const ids = rule.choiceIds || (rule.choiceId ? [rule.choiceId] : []);
  if (!ids.length || !cut.whole) return false;
  plan.choiceIds.push(...ids);
  return true;
}
