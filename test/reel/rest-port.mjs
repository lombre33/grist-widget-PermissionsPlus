// Le port de js/app/state/store.js par l'API REST d'un vrai Grist : mêmes données que le widget (colonnes encodées).
import { person } from './lab.mjs';
import { PROBE_ACTION, roleFromError } from '../../js/grist/role-probe.js';

export async function restPort(owner, docId) {
  return {
    async fetchRows(tableId) {
      const r = await owner.get(`/api/docs/${docId}/tables/${tableId}/data`);
      if (r.status !== 200) throw new Error(`${tableId}: ${r.text}`);
      const cols = r.json;
      const names = Object.keys(cols).filter(k => k !== 'id');
      return cols.id.map((id, i) => Object.fromEntries([['id', id], ...names.map(n => [n, cols[n][i]])]));
    },
    async apply(actions) {
      const r = await owner.post(`/api/docs/${docId}/apply`, actions);
      if (r.status !== 200) throw new Error(r.text);
      return r.json;
    },
    async probeRole() {
      const r = await owner.post(`/api/docs/${docId}/apply`, [PROBE_ACTION]);
      return r.status === 200 ? 'unknown' : roleFromError(r.text);
    },
    async getOption() {
      return undefined;
    },
    async setOption() {},
  };
}
export { person };
