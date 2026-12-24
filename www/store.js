// Couche de stockage : Firebase (base commune en ligne) ou locale (mode démo).
import { firebaseConfig } from './config.js';

const KINDS = ['person', 'cotisation', 'depense', 'avance'];

function assemble(trip, items) {
  const S = { trip: Object.assign({ nom: '', debut: '', fin: '', trajet: '', destination: '', cotisation: '', devise: 'MAD' }, trip || {}),
              people: [], cotisations: [], depenses: [], avances: [] };
  if (!S.trip.devise || S.trip.devise.trim() === '€') S.trip.devise = 'MAD';
  const map = { person: S.people, cotisation: S.cotisations, depense: S.depenses, avance: S.avances };
  for (const it of items) if (map[it.kind]) map[it.kind].push(it);
  S.people.sort((a, b) => (a.created || 0) - (b.created || 0));
  return S;
}

/* ---------- local (démo) ---------- */
function localStore() {
  const k = code => 'voyage:' + code;
  const read = code => { try { return JSON.parse(localStorage.getItem(k(code))) || null; } catch (e) { return null; } };
  const write = (code, d) => localStorage.setItem(k(code), JSON.stringify(d));
  let cur = null, cb = null;
  const emit = () => { const d = read(cur); cb && cb(d ? assemble(d.trip, Object.values(d.items)) : null); };
  window.addEventListener('storage', e => { if (cur && e.key === k(cur)) emit(); });
  return {
    online: false,
    async exists(code) { return !!read(code); },
    async create(code, trip) { write(code, { trip, items: {} }); },
    open(code, onChange) { cur = code; cb = onChange; emit(); return () => { cb = null; }; },
    async setTrip(patch) { const d = read(cur); Object.assign(d.trip, patch); write(cur, d); emit(); },
    async put(item) { const d = read(cur); d.items[item.id] = item; write(cur, d); emit(); },
    async del(ids) { const d = read(cur); [].concat(ids).forEach(id => delete d.items[id]); write(cur, d); emit(); },
  };
}

/* ---------- Firebase ---------- */
const withTimeout = (pr, ms) => Promise.race([pr, new Promise((_, rj) => setTimeout(() => rj(Object.assign(new Error('timeout'), { code: 'timeout' })), ms))]);

async function firebaseStore() {
  const { initializeApp } = await import('./vendor/firebase-app.js');
  const F = await import('./vendor/firebase-firestore.js');
  const { databaseId, ...cfg } = firebaseConfig;
  const app = initializeApp(cfg);
  const mk = id => { try { return F.initializeFirestore(app, { localCache: F.persistentLocalCache({ tabManager: F.persistentMultipleTabManager() }) }, id); } catch (e) { return F.getFirestore(app, id); } };
  const candidates = [...new Set(['default', '(default)', databaseId].filter(Boolean))];
  const diag = { status: 'checking', db: candidates[0], detail: '' };
  let db = null;

  // Vérifie quelle base répond (appel REST direct : réponse claire et rapide), et pourquoi en cas d'échec.
  const probe = async id => {
    const url = `https://firestore.googleapis.com/v1/projects/${cfg.projectId}/databases/${encodeURIComponent(id)}/documents/voyages/TESTCONNEXION?key=${cfg.apiKey}`;
    let r, body = '';
    try { r = await withTimeout(fetch(url), 10000); body = await r.text(); }
    catch (e) { return { ok: false, code: e.code === 'timeout' ? 'timeout' : 'network', msg: String(e.message || e) }; }
    let msg = ''; try { msg = JSON.parse(body).error?.message || ''; } catch (e) {}
    if (r.ok) return { ok: true };
    if (r.status === 404 && /^Document .* not found/i.test(msg)) return { ok: true }; // document absent = base joignable et lisible
    if (r.status === 404 && !/does not exist|not exist/i.test(msg)) return { ok: true };
    if (r.status === 404) return { ok: false, code: 'no-database', msg };
    if (r.status === 403 && /insufficient permissions/i.test(msg)) return { ok: false, code: 'permission-denied', msg };
    if (r.status === 403 || r.status === 400) return { ok: false, code: 'api-' + r.status, msg };
    return { ok: false, code: 'http-' + r.status, msg };
  };
  const ready = (async () => {
    const errors = [];
    for (const id of candidates) {
      const res = await probe(id);
      if (res.ok) { db = mk(id); Object.assign(diag, { status: 'ok', db: id, detail: '' }); return; }
      errors.push({ id, ...res }); console.warn('Base', id, res);
    }
    const denied = errors.find(e => e.code === 'permission-denied');
    const pick = denied || errors[0];
    db = mk(pick.id);
    const st = denied ? 'denied' : errors.every(e => e.code === 'no-database') ? 'nodb' : errors.every(e => e.code === 'timeout' || e.code === 'network') ? 'offline' : 'error';
    Object.assign(diag, { status: st, db: pick.id, detail: errors.map(e => `${e.id} → ${e.code}${e.msg ? ' (' + e.msg.slice(0, 140) + ')' : ''}`).join(' · ') });
  })();

  let cur = null;
  const clean = o => JSON.parse(JSON.stringify(o));
  return {
    online: true, diag, ready,
    async exists(code) { await ready; const s = await F.getDoc(F.doc(db, 'voyages', code)); return s.exists(); },
    async create(code, trip) { await ready; await F.setDoc(F.doc(db, 'voyages', code), clean({ ...trip, createdAt: Date.now() })); },
    open(code, onChange) {
      cur = code;
      let stop = false, u1 = () => {}, u2 = () => {};
      ready.then(() => {
        if (stop) return;
        let trip = null, items = [], gotT = false, gotI = false;
        const emit = () => { if (gotT && gotI) onChange(trip ? assemble(trip, items) : null); };
        u1 = F.onSnapshot(F.doc(db, 'voyages', code), s => { trip = s.exists() ? s.data() : null; gotT = true; emit(); }, err => onChange(null, err));
        u2 = F.onSnapshot(F.collection(db, 'voyages', code, 'items'), s => { items = s.docs.map(d => d.data()); gotI = true; emit(); }, err => onChange(null, err));
      });
      return () => { stop = true; u1(); u2(); };
    },
    async setTrip(patch) { await ready; return F.updateDoc(F.doc(db, 'voyages', cur), clean(patch)); },
    async put(item) { await ready; return F.setDoc(F.doc(db, 'voyages', cur, 'items', item.id), clean(item)); },
    async del(ids) {
      await ready;
      const b = F.writeBatch(db);
      [].concat(ids).forEach(id => b.delete(F.doc(db, 'voyages', cur, 'items', id)));
      return b.commit();
    },
  };
}

export async function makeStore() {
  if (firebaseConfig && firebaseConfig.projectId) {
    try { return await firebaseStore(); } catch (e) { console.error('Firebase indisponible', e); const l = localStore(); l.loadError = String(e.message || e); return l; }
  }
  return localStore();
}
export { KINDS };
