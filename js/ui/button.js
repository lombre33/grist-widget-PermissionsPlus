// Un bouton de texte : `cls` dit son style (« btn », « btn link », « btn cta », « lk »), `extra` ses autres attributs (id, title, disabled…).
import { h } from '../../kit/js/dom.js';

export const btn = (label, onClick, cls = 'btn link', extra = {}) =>
  h('button', { type: 'button', class: cls, on: { click: onClick }, ...extra }, label);
