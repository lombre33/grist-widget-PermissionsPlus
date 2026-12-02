// « Pour qui ? » : la liste des publics qu'on peut viser, et celui que le widget propose d'après la personne simulée.
import { h } from '../../kit/js/dom.js';

const encode = audience => JSON.stringify(audience);
const decode = text => JSON.parse(text);

// Les options de la liste. `people` : voir store.people() (null tant qu'aucune table de personnes n'est reliée).
export function audienceOptions(people) {
  const options = [{ group: null, label: 'Tout le monde (sauf les propriétaires)', audience: { kind: 'all' } }];
  options.push({ group: null, label: 'Les personnes non connectées', audience: { kind: 'anon' } });
  if (people) {
    options.push({
      group: null,
      label: 'Les personnes connectées mais absentes de la table des personnes',
      audience: { kind: 'outsider' },
    });
    for (const g of people.groups)
      options.push({ group: 'Un groupe', label: `Groupe « ${g.label} »`, audience: { kind: 'group', value: g.value } });
    for (const g of people.groups)
      options.push({ group: 'Tous sauf un groupe', label: `Tous sauf « ${g.label} »`, audience: { kind: 'notgroup', value: g.value } });
  }
  options.push({ group: 'Selon le rôle', label: 'Les éditeurs', audience: { kind: 'role', value: 'editors' } });
  options.push({ group: 'Selon le rôle', label: 'Les lecteurs', audience: { kind: 'role', value: 'viewers' } });
  options.push({ group: null, label: 'Une adresse e-mail précise…', audience: { kind: 'email', value: '' } });
  return options;
}

// Le public proposé : celui de la personne simulée (son groupe, sinon elle seule), sinon le dernier choisi.
export function suggestAudience(persona, people, fallback) {
  if (persona.kind === 'anon') return { kind: 'anon' };
  if (persona.kind === 'outsider') return people ? { kind: 'outsider' } : { kind: 'all' };
  if (persona.kind === 'person' && people) {
    const row = people.rows.find(r => r.id === persona.personId);
    const mine = row && people.groupsColId ? groupValues(row.values[people.groupsColId], people.groupsType) : [];
    if (mine.length) return { kind: 'group', value: mine[0] };
    if (row) return { kind: 'email', value: String(row.values[people.lookupColId] || '') };
  }
  if (persona.kind === 'email') return { kind: 'email', value: persona.email || '' };
  return fallback || { kind: 'all' };
}

// Les groupes d'une personne, d'après la valeur de sa colonne de groupes.
export function groupValues(cell, type) {
  if (cell === null || cell === undefined || cell === '' || cell === 0) return [];
  if (Array.isArray(cell)) return cell.slice(1);
  return [cell];
}

// Le champ « Pour qui ? » : une liste, et un champ d'adresse qui apparaît pour « une adresse précise ». `read()` rend le public choisi.
export function audienceField(people, initial) {
  const options = audienceOptions(people);
  const match = o =>
    o.audience.kind === initial.kind && String(o.audience.value ?? '') === String(initial.kind === 'email' ? '' : (initial.value ?? ''));
  const select = h('select', { id: 'pp-audience', 'aria-label': 'Pour qui ?' });
  let currentGroup = null;
  let holder = select;
  options.forEach((o, i) => {
    if (o.group !== currentGroup) {
      currentGroup = o.group;
      holder = o.group ? h('optgroup', { label: o.group }) : select;
      if (o.group) select.append(holder);
    }
    holder.append(h('option', { value: String(i) }, o.label));
  });
  const index = Math.max(0, options.findIndex(match));
  select.value = String(index);
  const email = h('input', {
    type: 'email',
    id: 'pp-audience-email',
    placeholder: 'prenom.nom@exemple.fr',
    'aria-label': 'Adresse e-mail',
    value: initial.kind === 'email' ? initial.value : '',
  });
  const sync = () => {
    email.hidden = options[Number(select.value)].audience.kind !== 'email';
  };
  select.addEventListener('change', sync);
  sync();
  const node = h('label', {}, h('span', { class: 'label' }, 'Pour qui ?'), select, email);
  return {
    node,
    read() {
      const o = options[Number(select.value)];
      return o.audience.kind === 'email' ? { kind: 'email', value: email.value.trim().toLowerCase() } : o.audience;
    },
    encode,
    decode,
  };
}
