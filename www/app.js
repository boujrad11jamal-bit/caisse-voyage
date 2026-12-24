import { makeStore } from './store.js';

const $ = id => document.getElementById(id);
const VERSION = '16';
const PUBLIC_URL = 'https://boujrad11jamal-bit.github.io/caisse-voyage/';
const NATIVE = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
const TABS = [['voyage','Voyage'],['participants','Participants'],['depenses','Dépenses'],['bilan','Bilan'],['caisse','Caisse'],['services','Services']];
const CHOIX = '<option value="">— Faites votre choix —</option>';
const ALPHA = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

let store, unsub = null, code = null, S = null, curTab = 'depenses';

/* ---------- utilitaires ---------- */
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const r2 = x => Math.round(x * 100) / 100;
const today = () => new Date().toISOString().slice(0, 10);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmtDate = d => d ? new Date(d + 'T00:00').toLocaleDateString('fr-FR') : '';
const newCode = () => { const a = new Uint32Array(10); crypto.getRandomValues(a); return [...a].map(x => ALPHA[x % ALPHA.length]).join(''); };
const normCode = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const prettyCode = c => c.replace(/^(.{4})(.{4})(.*)$/, '$1-$2-$3');
function toast(m){ const t = $('toast'); t.textContent = m; t.hidden = false; clearTimeout(toast.h); toast.h = setTimeout(() => t.hidden = true, 4000); }
function money(x){ let d = S?.trip.devise || 'MAD'; if (d.trim() === '€') d = 'MAD'; return (Math.abs(x) < 0.005 ? 0 : x).toLocaleString('fr-FR',{minimumFractionDigits:2,maximumFractionDigits:2}) + (d ? ' ' + esc(d) : ''); }
function sgn(x){ const v = r2(x); return `<span class="${v>0?'pos':v<0?'neg':''}">${v>0?'+':''}${money(v)}</span>`; }
const person = id => S.people.find(p => p.id === id);
const pname = id => id === 'caisse' ? 'Caisse commune' : (person(id)?.nom ?? '?');
const payeurs = () => S.people.filter(p => p.payeur);
const groupOf = p => p.payeur ? p.id : p.rattache;
const num = id => { const v = parseFloat(String($(id).value).replace(',', '.')); return isFinite(v) && v > 0 ? r2(v) : null; };
const val = id => $(id).value.trim();
const safe = p => Promise.resolve(p).catch(e => { console.error(e); toast("Erreur d'enregistrement : " + (e.code || e.message)); });

/* ---------- mémoire locale : voyages récents et « qui suis-je » ---------- */
const recent = () => { try { return JSON.parse(localStorage.getItem('recent') || '[]'); } catch(e){ return []; } };
function remember(c, nom){ const r = recent().filter(x => x.code !== c); r.unshift({ code:c, nom: nom || '' }); localStorage.setItem('recent', JSON.stringify(r.slice(0, 10))); }
function forget(c){ localStorage.setItem('recent', JSON.stringify(recent().filter(x => x.code !== c))); localStorage.removeItem('me:' + c); }
const deviceId = () => { let d = localStorage.getItem('device'); if (!d) { d = uid() + uid(); localStorage.setItem('device', d); } return d; };
const isAdmin = () => !!(S && S.trip.admin && S.trip.admin === deviceId());
const hasAdmin = () => !!(S && S.trip.admin);
const TAGA = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
function newTag(){ for (let i = 0; i < 500; i++) { const t = TAGA[Math.floor(Math.random()*TAGA.length)] + TAGA[Math.floor(Math.random()*TAGA.length)]; if (!S.people.some(p => p.tag === t)) return t; } return uid().slice(0,2).toUpperCase(); }
const groupCode = pay => pay && pay.tag ? code + pay.tag : '';
const prettyGroup = c => c.length === 12 ? prettyCode(c.slice(0,10)) + '-' + c.slice(10) : prettyCode(c);
const getGrpTag = () => localStorage.getItem('grp:' + code) || '';
const setGrpTag = t => t ? localStorage.setItem('grp:' + code, t) : localStorage.removeItem('grp:' + code);
// Payeur du groupe de l'utilisateur : d'après « Je suis », sinon d'après le code de groupe utilisé.
function myPayeur(){
  const me = person(getMe());
  if (me) { const g = person(groupOf(me)); if (g) return g; }
  const t = getGrpTag(); return t ? S.people.find(p => p.payeur && p.tag === t) || null : null;
}
const inviteBase = () => (NATIVE ? PUBLIC_URL : location.origin + location.pathname);
async function shareInvite(url, text){
  if (navigator.share) { try { await navigator.share({ title:'Caisse Voyage', text, url }); return; } catch(e){ if (e.name === 'AbortError') return; } }
  try { await navigator.clipboard.writeText(text + '\n' + url); toast("Lien d'invitation copié. Collez-le dans WhatsApp."); }
  catch(e){ prompt("Copiez ce lien d'invitation :", url); }
}
function inviteGroup(pay){
  const gc = groupCode(pay); if (!gc) return toast("Le code de ce groupe n'est pas encore prêt, réessayez dans un instant.");
  shareInvite(inviteBase() + '?v=' + code + '&g=' + pay.tag, `Rejoins le voyage « ${S.trip.nom || ''} » sur Caisse Voyage, dans le groupe de ${pay.nom}. Code du groupe : ${prettyGroup(gc)}`);
}
const getMe = () => localStorage.getItem('me:' + code) || '';
const setMe = id => { localStorage.setItem('me:' + code, id); };

/* ---------- calcul ---------- */
function compute(){
  const n = S.people.length;
  const total = S.depenses.reduce((a,d) => a + d.montant, 0);
  const share = n ? total / n : 0;
  const totCotis = S.cotisations.reduce((a,c) => a + c.montant, 0);
  const avIn = S.avances.filter(a => a.sens==='in').reduce((a,x) => a + x.montant, 0);
  const avOut = S.avances.filter(a => a.sens==='out').reduce((a,x) => a + x.montant, 0);
  const depCaisse = S.depenses.filter(d => d.paye==='caisse').reduce((a,d) => a + d.montant, 0);
  const caisse = totCotis + avIn - depCaisse - avOut;

  const per = {};
  S.people.forEach(p => per[p.id] = { id:p.id, nom:p.nom, share, cotis:0, perso:0, avIn:0, avOut:0, saisi:0 });
  S.cotisations.forEach(c => per[c.payeur] && (per[c.payeur].cotis += c.montant));
  S.depenses.forEach(d => {
    if (d.paye !== 'caisse' && per[d.paye]) per[d.paye].perso += d.montant;
    if (per[d.feuille]) per[d.feuille].saisi += d.montant;
  });
  S.avances.forEach(a => { if (per[a.person]) per[a.person][a.sens==='in'?'avIn':'avOut'] += a.montant; });

  const groups = payeurs().map(pay => {
    const members = S.people.filter(p => groupOf(p) === pay.id);
    const g = { id:pay.id, nom:pay.nom, members, share: share*members.length, cotis:0, perso:0, avNet:0 };
    members.forEach(m => { const x = per[m.id]; g.cotis += x.cotis; g.perso += x.perso; g.avNet += x.avIn - x.avOut; });
    g.mis = g.cotis + g.perso + g.avNet;
    g.solde = g.mis - g.share;
    return g;
  });
  const orphans = S.people.filter(p => !p.payeur && !person(p.rattache));

  const transfers = [];
  const cred = groups.filter(g => r2(g.solde) > 0).map(g => ({id:g.id, v:r2(g.solde)})).sort((a,b) => b.v-a.v);
  const debt = groups.filter(g => r2(g.solde) < 0).map(g => ({id:g.id, v:-r2(g.solde)})).sort((a,b) => b.v-a.v);
  if (r2(caisse) > 0) debt.unshift({id:'caisse', v:r2(caisse)});
  else if (r2(caisse) < 0) cred.unshift({id:'caisse', v:-r2(caisse)});
  let i = 0, j = 0;
  while (i < debt.length && j < cred.length){
    const v = r2(Math.min(debt[i].v, cred[j].v));
    if (v > 0) transfers.push({from:debt[i].id, to:cred[j].id, v});
    debt[i].v = r2(debt[i].v - v); cred[j].v = r2(cred[j].v - v);
    if (debt[i].v <= 0.004) i++;
    if (cred[j].v <= 0.004) j++;
  }
  return { n, total, share, totCotis, avIn, avOut, depCaisse, caisse, per, groups, transfers, orphans };
}

/* ---------- accueil ---------- */
function showHome(){
  if (unsub) { unsub(); unsub = null; }
  code = null; S = null;
  if (!NATIVE) history.replaceState(null, '', location.pathname);
  $('app').hidden = true; $('home').hidden = false;
  $('demoBanner').hidden = store.online;
  const r = recent();
  $('recent').innerHTML = r.length ? '<h3>Mes voyages</h3>' + r.map(x => `<div class="trip" data-code="${x.code}"><div><b>${esc(x.nom || 'Voyage')}</b><div class="muted small">${prettyCode(x.code)}</div></div><button class="x" data-forget="${x.code}" title="Retirer de la liste">✕</button></div>`).join('') : '';
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent), standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  if (!standalone && !NATIVE) {
    $('installHint').hidden = false;
    $('installHint').innerHTML = ios
      ? "<b>Installer sur iPhone :</b> dans Safari, touchez le bouton Partager puis « Sur l'écran d'accueil »."
      : "<b>Installer sur Android :</b> dans Chrome, ouvrez le menu ⋮ puis « Installer l'application » (ou « Ajouter à l'écran d'accueil »).";
  }
}
$('recent').addEventListener('click', e => {
  const f = e.target.closest('[data-forget]');
  if (f) { e.stopPropagation(); if (confirm('Retirer ce voyage de la liste ? (Les données ne sont pas effacées.)')) { forget(f.dataset.forget); showHome(); } return; }
  const t = e.target.closest('.trip'); if (t) openTrip(t.dataset.code);
});
$('btnCreate').onclick = () => busy($('btnCreate'), 'Création…', async () => {
  $('h-nom').blur();
  const nom = val('h-nom'); if (!nom) return homeMsg('Donnez un nom au voyage.');
  const c = newCode();
  try { await withTimeout(store.create(c, { nom, debut:'', fin:'', trajet:'', cotisation:'', devise:'MAD', admin: deviceId() }), 25000); }
  catch(e) { console.error(e); return homeMsg(dbProblem() || explain(e)); }
  homeMsg('');
  $('h-nom').value = '';
  remember(c, nom);
  curTab = 'participants';
  openTrip(c);
});
function explain(e){
  const c = e?.code || e?.message || String(e);
  if (c === 'permission-denied') return "La base Firebase refuse l'accès : les règles de sécurité ne sont pas publiées (Firestore > Règles > Publier).";
  if (c === 'timeout' || c === 'unavailable') return 'La base ne répond pas. Vérifiez la connexion internet, puis réessayez.';
  if (c === 'not-found' || c === 'failed-precondition') return "La base Firestore est introuvable : vérifiez qu'elle est bien créée dans la console Firebase.";
  return 'Erreur : ' + c;
}
function dbProblem(){ const d = store.diag; if (!d || d.status === 'ok' || d.status === 'checking') return ''; return $('dbStatus').innerText; }
function homeMsg(m){ $('homeMsg').hidden = !m; $('homeMsg').textContent = m || ''; if (m) toast(m); }
const withTimeout = (pr, ms) => Promise.race([pr, new Promise((_, rj) => setTimeout(() => rj(new Error('timeout')), ms))]);
async function busy(btn, label, fn){ const t = btn.textContent; btn.disabled = true; btn.textContent = label; try { await fn(); } finally { btn.disabled = false; btn.textContent = t; } }
$('btnJoin').onclick = () => busy($('btnJoin'), 'Recherche…', async () => {
  $('h-code').blur();
  const c = normCode(val('h-code'));
  if (!c) return homeMsg('Tapez le code reçu dans le champ « Code reçu ».');
  if (c.length < 10) return homeMsg('Code incomplet : il fait 10 caractères (12 pour un code de groupe).');
  const tag = c.length >= 12 ? c.slice(10, 12) : '';
  let ok = false;
  try { ok = await withTimeout(store.exists(c.slice(0, 10)), 25000); }
  catch(e) { console.error(e); return homeMsg(dbProblem() || explain(e)); }
  if (!ok) return homeMsg('Aucun voyage avec ce code. Vérifiez les caractères.');
  homeMsg('');
  $('h-code').value = '';
  openTrip(c.slice(0, 10), tag);
});

/* ---------- ouverture d'un voyage ---------- */
function setGuideMode(on){
  $('nav').hidden = on; $('btnShare').hidden = on; $('meBar').hidden = on;
}
$('btnGuide').onclick = () => {
  if (unsub) { unsub(); unsub = null; }
  code = null; S = null;
  setGuideMode(true);
  $('home').hidden = true; $('app').hidden = false;
  $('hTitle').textContent = 'Guide de la destination'; $('hSub').textContent = '';
  document.querySelectorAll('section.tab').forEach(x => x.classList.toggle('on', x.id === 't-services'));
  if (!$('s-lieu').value) $('s-lieu').value = 'near';
  if ($('s-lieu').value === 'near') askGeo();
  renderServices();
};
function openTrip(c, tag){
  setGuideMode(false);
  if (unsub) unsub();
  code = c; S = null;
  if (tag) { setGrpTag(tag); curTab = 'participants'; }
  if (!NATIVE) history.replaceState(null, '', '?v=' + c + (getGrpTag() ? '&g=' + getGrpTag() : ''));
  $('home').hidden = true; $('app').hidden = false;
  $('hTitle').textContent = 'Chargement…'; $('hSub').textContent = '';
  unsub = store.open(c, (state, err) => {
    if (err) { console.error(err); toast('Accès au voyage impossible.'); return; }
    if (!state) { toast("Ce voyage n'existe pas ou plus."); forget(c); showHome(); return; }
    S = state;
    remember(c, S.trip.nom);
    renderAll();
  });
  showTab(curTab);
}

$('btnBack').onclick = () => showHome();
$('btnShare').onclick = () => {
  if (!S) return;
  if (isAdmin()) { showTab('participants'); return toast(payeurs().length ? 'Touchez « Inviter » sous chaque groupe pour envoyer son code au payeur.' : "Ajoutez d'abord les personnes payantes."); }
  const pay = myPayeur();
  if (pay) return inviteGroup(pay);
  if (!hasAdmin()) return shareInvite(inviteBase() + '?v=' + code, `Rejoins le voyage « ${S.trip.nom || ''} » sur Caisse Voyage. Code : ${prettyCode(code)}`);
  toast('Choisissez d\'abord qui vous êtes (« Je suis »).');
};

/* ---------- actions ---------- */
const putItem = (kind, data) => safe(store.put({ id: uid(), kind, created: Date.now(), ...data }));

$('p-payeur').onchange = () => $('p-rattache-wrap').hidden = val('p-payeur') !== 'non';
$('btnAddPerson').onclick = () => {
  const nom = val('p-nom'); if (!nom) return toast('Indiquez un nom.');
  if (!isAdmin() && hasAdmin()) return toast("Seul l'administrateur peut modifier les participants.");
  const forced = null;
  if (!forced && !val('p-payeur')) return toast('Choisissez le statut : personne payante ou rattachée.');
  const isP = forced ? false : val('p-payeur') === 'oui', r = forced ? forced.id : val('p-rattache');
  if (!isP && !r) return toast(payeurs().length ? 'Choisissez la personne payante de rattachement.' : 'Ajoutez d\'abord une personne payante.');
  const id = uid();
  safe(store.put({ id, kind:'person', created: Date.now(), nom, payeur:isP, rattache: isP ? null : r, ...(isP ? { tag: newTag() } : {}) }));
  if (forced && !person(getMe())) { setMe(id); toast(`Vous êtes ajouté(e) au groupe de ${forced.nom}.`); }
  $('p-nom').value = ''; $('p-payeur').value = ''; $('p-rattache').value = ''; $('p-rattache-wrap').hidden = true; $('p-nom').focus();
};
function delPerson(id){
  const rel = [...S.depenses.filter(d => d.paye===id || d.feuille===id), ...S.cotisations.filter(c => c.payeur===id), ...S.avances.filter(a => a.person===id)];
  if (S.people.some(p => p.rattache === id)) return toast("Rattachez d'abord ses membres à une autre personne payante.");
  if (!confirm(rel.length ? `Supprimer ${pname(id)} et ses ${rel.length} opération(s) ?` : `Supprimer ${pname(id)} ?`)) return;
  safe(store.del([id, ...rel.map(x => x.id)]));
}
function setRattache(id, v){
  const p = { ...person(id) };
  if (v === '__payeur') { p.payeur = true; p.rattache = null; }
  else { if (p.payeur && S.people.some(q => q.rattache === id)) { renderAll(); return toast("Rattachez d'abord ses membres ailleurs."); } p.payeur = false; p.rattache = v; }
  safe(store.put(p));
}
function renamePerson(id, v){ if (v.trim()) safe(store.put({ ...person(id), nom: v.trim() })); }

$('btnAddCot').onclick = () => {
  const m = num('c-montant') || r2(parseFloat(S.trip.cotisation) || 0) || null, p = val('c-payeur');
  if (!p || !m) return toast('Choisissez une personne payante et un montant.');
  putItem('cotisation', { date: val('c-date') || today(), payeur:p, montant:m });
  $('c-montant').value = ''; $('c-payeur').value = '';
};
$('btnAllCot').onclick = () => {
  const x = parseFloat(S.trip.cotisation);
  if (!(x > 0)) { showTab('voyage'); return toast("Indiquez d'abord le montant X."); }
  const miss = payeurs().filter(p => !S.cotisations.some(c => c.payeur === p.id));
  if (!miss.length) return toast('Tous les payeurs ont déjà une cotisation.');
  miss.forEach(p => putItem('cotisation', { date: S.trip.debut || today(), payeur:p.id, montant:r2(x) }));
};
$('btnAddAv').onclick = () => {
  const m = num('a-montant'), p = val('a-person');
  if (!p) return toast('Choisissez la personne.');
  if (!val('a-sens')) return toast('Choisissez le sens : versement ou retrait.');
  if (!m) return toast('Indiquez un montant.');
  putItem('avance', { date: val('a-date') || today(), person:p, sens: val('a-sens'), montant:m, note: val('a-note') });
  $('a-montant').value = ''; $('a-note').value = ''; $('a-person').value = ''; $('a-sens').value = '';
};
$('btnAddDep').onclick = () => {
  const f = val('d-feuille');
  if (!f || f === '__all') return toast("Choisissez d'abord une feuille.");
  const m = num('d-montant'), desc = val('d-desc');
  if (!m || !desc) return toast('Indiquez une description et un montant.');
  if (!val('d-cat')) return toast('Choisissez la catégorie.');
  if (!val('d-paye')) return toast('Choisissez avec quoi la dépense a été payée.');
  putItem('depense', { date: val('d-date') || today(), desc, cat: val('d-cat'), montant:m, paye: val('d-paye'), feuille:f, par: getMe() || f });
  $('d-montant').value = ''; $('d-desc').value = ''; $('d-cat').value = ''; $('d-paye').value = '';
  toast('Dépense ajoutée.');
};
function claimAdmin(){
  if (hasAdmin()) return;
  if (!confirm('Devenir administrateur de ce voyage sur cet appareil ?')) return;
  safe(store.setTrip({ admin: deviceId() }));
}
function delItem(id){ if (confirm('Supprimer cette ligne ?')) safe(store.del(id)); }
$('d-feuille').onchange = () => renderDepenses();

const TRIP_FIELDS = [['v-nom','nom'],['v-debut','debut'],['v-fin','fin'],['v-dest','destination'],['v-trajet','trajet'],['v-cotis','cotisation'],['v-devise','devise']];
TRIP_FIELDS.forEach(([id,k]) => $(id).addEventListener('change', e => safe(store.setTrip({ [k]: e.target.value }))));
$('btnExport').onclick = () => {
  const blob = new Blob([JSON.stringify({ code, ...S }, null, 2)], {type:'application/json'});
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
  a.download = (S.trip.nom || 'voyage').replace(/[^\w\-]+/g,'_') + '.json'; a.click();
};

// délégation pour les boutons des listes
document.addEventListener('click', e => {
  const b = e.target.closest('[data-del]'); if (b) return delItem(b.dataset.del);
  if (e.target.closest('#btnClaim')) return claimAdmin();
  const inv = e.target.closest('[data-invite]'); if (inv) return inviteGroup(person(inv.dataset.invite));
  const p = e.target.closest('[data-delp]'); if (p) return delPerson(p.dataset.delp);
});
document.addEventListener('change', e => {
  const t = e.target;
  if (t.dataset.rename) renamePerson(t.dataset.rename, t.value);
  if (t.dataset.rattache) setRattache(t.dataset.rattache, t.value);
  if (t.id === 'meSel') { setMe(t.value); $('d-feuille').value = t.value; renderAll(); }
});

/* ---------- affichage ---------- */
function showTab(t){ curTab = t; $('nav').innerHTML = TABS.map(([k,l]) => `<button class="${k===curTab?'on':''}" data-tab="${k}">${l}</button>`).join(''); document.querySelectorAll('section.tab').forEach(s => s.classList.toggle('on', s.id === 't-' + t)); }
$('nav').addEventListener('click', e => { const b = e.target.closest('[data-tab]'); if (b) showTab(b.dataset.tab); });
const opts = (list, sel) => list.map(p => `<option value="${p.id}" ${p.id===sel?'selected':''}>${esc(p.nom)}</option>`).join('');
function keepSel(id, html, def){ const el = $(id); const v = el.value || def; el.innerHTML = html; if ([...el.options].some(o => o.value === v)) el.value = v; }
const list = (items, empty) => items.length ? `<div class="list">${items.join('')}</div>` : `<p class="muted small">${empty}</p>`;
const item = (title, sub, amount, delAttr) => `<div class="it"><div class="t"><b>${title}</b><span>${sub}</span></div><div class="m">${amount}</div>${delAttr ? `<button class="x" ${delAttr} title="Supprimer">✕</button>` : ''}</div>`;

function renderAll(){
  if (!S) return;
  const C = compute();
  $('hTitle').textContent = S.trip.nom || 'Voyage';
  const dates = [fmtDate(S.trip.debut), fmtDate(S.trip.fin)].filter(Boolean).join(' → ');
  $('hSub').textContent = [dates, S.trip.trajet, C.n ? C.n + ' participant' + (C.n>1?'s':'') : ''].filter(Boolean).join(' · ');
  let me = getMe(); if (me && !person(me)) me = '';
  const gTag = getGrpTag(), gPay = gTag && !isAdmin() ? S.people.find(p => p.payeur && p.tag === gTag) : null;
  const meList = gPay ? S.people.filter(p => groupOf(p) === gPay.id) : S.people;
  $('meBar').innerHTML = S.people.length ? `Je suis : <select id="meSel"><option value="">— Faites votre choix —</option>${opts(meList, me)}</select>` : '';
  const admin = isAdmin(), locked = hasAdmin() && !admin, myPay = myPayeur();
  TRIP_FIELDS.forEach(([id,k]) => { if (document.activeElement !== $(id)) $(id).value = S.trip[k] ?? ''; $(id).disabled = locked; });
  // Attribue un code (tag) aux payeurs qui n'en ont pas encore (anciens voyages) : fait par l'admin.
  if (admin) S.people.filter(p => p.payeur && !p.tag).forEach(p => { if (!renderAll.tagging?.has(p.id)) { (renderAll.tagging ||= new Set()).add(p.id); safe(store.put({ ...p, tag: newTag() })); } });
  $('v-admin').innerHTML = admin ? '<div class="box small">👑 <b>Vous êtes l\'administrateur de ce voyage.</b> Vous gérez le voyage, les personnes payantes et les cotisations, et vous invitez chaque payeur avec son code de groupe (onglet Participants).</div>'
    : !hasAdmin() ? '<div class="warn">Ce voyage n\'a pas encore d\'administrateur. <button class="b small" id="btnClaim">Devenir administrateur</button></div>'
    : '<p class="muted small">Seul l\'administrateur peut modifier ces informations.</p>';
  if (admin || !hasAdmin()) { $('v-codelabel').textContent = 'Code du voyage (administrateur)'; $('v-code').textContent = prettyCode(code); $('v-codehelp').textContent = "Gardez ce code pour vous. Invitez plutôt chaque payeur avec le code de son groupe."; $('v-codebox').hidden = false; }
  else if (myPay && myPay.tag) { $('v-codelabel').textContent = 'Code de votre groupe (' + myPay.nom + ')'; $('v-code').textContent = prettyGroup(groupCode(myPay)); $('v-codehelp').textContent = 'Partagez-le avec les personnes de votre groupe.'; $('v-codebox').hidden = false; }
  else $('v-codebox').hidden = true;
  $('c-box').hidden = locked;

  // participants
  const P = payeurs();
  keepSel('p-rattache', P.length ? CHOIX + opts(P) : '<option value="">Aucun payeur : ajoutez-en un d\'abord</option>');
  const forced = null;
  $('p-box').hidden = locked;
  $('p-statut-wrap').hidden = !!forced;
  $('p-rattache-wrap').hidden = forced ? true : val('p-payeur') !== 'non';
  $('btnAddPerson').textContent = forced ? (person(getMe()) ? `Ajouter au groupe de ${forced.nom}` : `M'ajouter au groupe de ${forced.nom}`) : 'Ajouter';
  $('p-info').innerHTML = !locked ? ''
    : myPay ? `<div class="box small">Vous êtes dans le <b>groupe de ${esc(myPay.nom)}</b>. ${person(getMe()) ? '' : 'Choisissez votre nom dans « Je suis », en haut de l\'écran. '}Seul l'administrateur peut modifier les participants : si votre nom manque, demandez-lui de vous ajouter.</div>`
    : '<p class="muted small">Seul l\'administrateur peut modifier les participants. Choisissez votre nom dans « Je suis ».</p>';
  const statusSel = m => `<select data-rattache="${m.id}"><option value="__payeur" ${m.payeur?'selected':''}>Personne payante</option>${!m.payeur && !person(m.rattache) ? '<option value="" selected>— sans groupe —</option>' : ''}${P.filter(x => x.id !== m.id).map(x => `<option value="${x.id}" ${m.rattache===x.id?'selected':''}>Rattachée à ${esc(x.nom)}</option>`).join('')}</select>`;
  const pr = m => admin || !hasAdmin()
    ? `<div class="pr"><input value="${esc(m.nom)}" data-rename="${m.id}">${statusSel(m)}<button class="x" data-delp="${m.id}" title="Supprimer">✕</button></div>`
    : `<div class="it" style="margin-bottom:6px"><div class="t"><b>${esc(m.nom)}${m.id === getMe() ? ' (moi)' : ''}</b><span>${m.payeur ? 'Personne payante' : 'Rattachée à ' + esc(pname(m.rattache))}</span></div></div>`;
  const grpHead = pay => {
    const canInvite = (admin || !hasAdmin() || (myPay && myPay.id === pay.id)) && pay.tag;
    return canInvite ? `<div class="row" style="margin:4px 0 8px;justify-content:space-between;align-items:center"><span class="small">Code du groupe : <b style="font-family:ui-monospace,monospace">${prettyGroup(groupCode(pay))}</b></span><button class="b small" data-invite="${pay.id}">Inviter ${esc(pay.nom)}</button></div>` : '';
  };
  $('tblPeople').innerHTML = S.people.length ? `<div class="people">${P.map(pay => { const mem = S.people.filter(p => groupOf(p) === pay.id); return `<div class="grp"><h4>Groupe ${esc(pay.nom)} <span class="muted small">(${mem.length} pers.)</span></h4>${grpHead(pay)}${mem.map(pr).join('')}</div>`; }).join('')}${C.orphans.length ? `<div class="grp"><h4 class="neg">Sans groupe</h4>${C.orphans.map(pr).join('')}</div>` : ''}</div>`
    : '<div class="warn"><b>Aucun participant pour l\'instant.</b><br>1. Tapez un prénom, choisissez « Personne payante » puis touchez Ajouter.<br>2. Ajoutez ensuite les autres en choisissant « Rattachée à une personne payante » puis le nom du payeur.</div>';

  // caisse
  $('caisseKpis').innerHTML = `
    <div class="kpi"><div class="l">Cotisations</div><div class="v">${money(C.totCotis)}</div></div>
    <div class="kpi"><div class="l">Versements</div><div class="v">${money(C.avIn)}</div></div>
    <div class="kpi"><div class="l">Dépenses par la caisse</div><div class="v">${money(C.depCaisse)}</div></div>
    <div class="kpi"><div class="l">Retraits</div><div class="v">${money(C.avOut)}</div></div>
    <div class="kpi"><div class="l">Reste en caisse</div><div class="v ${C.caisse < -0.004 ? 'neg' : ''}">${money(C.caisse)}</div></div>`;
  keepSel('c-payeur', CHOIX + opts(P));
  keepSel('a-person', CHOIX + opts(S.people));
  $('c-montant').placeholder = S.trip.cotisation || '';
  const byDate = (a,b) => (a.date||'').localeCompare(b.date||'') || (a.created||0) - (b.created||0);
  $('tblCotis').innerHTML = list([...S.cotisations].sort(byDate).map(c => item(esc(pname(c.payeur)), fmtDate(c.date), money(c.montant), locked ? '' : `data-del="${c.id}"`)), 'Aucune cotisation.');
  $('tblAvances').innerHTML = list([...S.avances].sort(byDate).map(a => item(esc(pname(a.person)), `${a.sens==='in'?'Versement à la caisse':'Retrait de la caisse'} · ${fmtDate(a.date)}${a.note ? ' · ' + esc(a.note) : ''}`, money(a.montant), locked && a.person !== getMe() ? '' : `data-del="${a.id}"`)), 'Aucune avance ni retrait.');

  // dépenses
  keepSel('d-feuille', `<option value="__all">Toutes les feuilles</option>` + opts(S.people), me || '__all');
  renderDepensesAndServices();

  // bilan
  const warn = [];
  if (!S.people.length) warn.push("Ajoutez les participants dans l'onglet Participants.");
  if (C.orphans.length) warn.push(`${C.orphans.length} participant(s) sans groupe : rattachez-les dans l'onglet Participants.`);
  if (C.caisse < -0.004) warn.push(`La caisse est à découvert de ${money(-C.caisse)}.`);
  const noCot = P.filter(p => !S.cotisations.some(c => c.payeur === p.id));
  if (noCot.length) warn.push(`Pas encore de cotisation pour : ${noCot.map(p => esc(p.nom)).join(', ')}.`);
  $('bilanWarn').innerHTML = warn.map(w => `<div class="warn">${w}</div>`).join('');
  $('bilanKpis').innerHTML = `
    <div class="kpi"><div class="l">Total des dépenses</div><div class="v">${money(C.total)}</div></div>
    <div class="kpi"><div class="l">Part par personne</div><div class="v">${money(C.share)}</div></div>
    <div class="kpi"><div class="l">Participants / groupes</div><div class="v">${C.n} / ${C.groups.length}</div></div>
    <div class="kpi"><div class="l">Reste en caisse</div><div class="v">${money(C.caisse)}</div></div>`;
  $('transfers').innerHTML = C.transfers.length
    ? C.transfers.map(t => `<div class="transfer">${t.from==='caisse' ? 'La <b>caisse</b> rend' : `<b>${esc(pname(t.from))}</b> paie`} <b>${money(t.v)}</b> à ${t.to==='caisse' ? 'la <b>caisse</b>' : `<b>${esc(pname(t.to))}</b>`}</div>`).join('')
    : '<span class="muted">Tout est équilibré, aucun virement nécessaire.</span>';
  const G = C.groups, sum = k => G.reduce((a,g) => a + g[k], 0);
  $('tblGroups').innerHTML = G.length ? `<thead><tr><th>Groupe</th><th>Membres</th><th class="n">Part</th><th class="n">Cotisation</th><th class="n">Achats perso</th><th class="n">Avances nettes</th><th class="n">Total mis</th><th class="n">Solde</th></tr></thead>
    <tbody>${G.map(g => `<tr><td><b>${esc(g.nom)}</b></td><td>${g.members.map(m => esc(m.nom)).join(', ')}</td><td class="n">${money(g.share)}</td><td class="n">${money(g.cotis)}</td><td class="n">${money(g.perso)}</td><td class="n">${money(g.avNet)}</td><td class="n">${money(g.mis)}</td><td class="n">${sgn(g.solde)}</td></tr>`).join('')}</tbody>
    <tfoot><tr><td>Total</td><td></td><td class="n">${money(sum('share'))}</td><td class="n">${money(sum('cotis'))}</td><td class="n">${money(sum('perso'))}</td><td class="n">${money(sum('avNet'))}</td><td class="n">${money(sum('mis'))}</td><td class="n">${sgn(sum('solde'))}</td></tr></tfoot>` : '';
  $('tblPersons').innerHTML = S.people.length ? `<thead><tr><th>Personne</th><th>Groupe</th><th class="n">Sur sa feuille</th><th class="n">De sa poche</th><th class="n">Cotisation</th><th class="n">Avances nettes</th><th class="n">Sa part</th></tr></thead>
    <tbody>${S.people.map(p => { const x = C.per[p.id]; return `<tr><td>${esc(p.nom)}</td><td>${esc(pname(groupOf(p)))}</td><td class="n">${money(x.saisi)}</td><td class="n">${money(x.perso)}</td><td class="n">${money(x.cotis)}</td><td class="n">${money(x.avIn - x.avOut)}</td><td class="n">${money(x.share)}</td></tr>`; }).join('')}</tbody>` : '';
  const cats = {}; S.depenses.forEach(d => cats[d.cat] = (cats[d.cat] || 0) + d.montant);
  const ck = Object.keys(cats).sort((a,b) => cats[b] - cats[a]);
  $('tblCats').innerHTML = ck.length ? `<thead><tr><th>Catégorie</th><th class="n">Montant</th><th class="n">Part</th></tr></thead><tbody>${ck.map(k => `<tr><td>${esc(k)}</td><td class="n">${money(cats[k])}</td><td class="n">${Math.round(cats[k] / C.total * 100)} %</td></tr>`).join('')}</tbody>` : '';
}

function renderDepensesAndServices(){ renderDepenses(); renderServices(); }
function renderDepenses(){
  if (!S) return;
  const f = $('d-feuille').value || '__all';
  $('d-form').hidden = f === '__all';
  keepSel('d-paye', CHOIX + `<option value="caisse">La caisse commune</option>` + (f !== '__all' && person(f) ? `<option value="${f}">Ma poche (${esc(pname(f))})</option>` : '') + S.people.filter(p => p.id !== f).map(p => `<option value="${p.id}">Poche de ${esc(p.nom)}</option>`).join(''));
  const L = S.depenses.filter(d => f === '__all' || d.feuille === f).sort((a,b) => (b.date||'').localeCompare(a.date||'') || (b.created||0) - (a.created||0));
  const tot = L.reduce((a,d) => a + d.montant, 0);
  $('tblDep').innerHTML = L.length
    ? list(L.map(d => item(esc(d.desc), `${fmtDate(d.date)} · ${esc(d.cat)} · ${d.paye==='caisse' ? 'Caisse' : 'Poche de ' + esc(pname(d.paye))}${f==='__all' ? ' · feuille de ' + esc(pname(d.feuille)) : ''}`, money(d.montant), hasAdmin() && !isAdmin() && d.feuille !== getMe() ? '' : `data-del="${d.id}"`)), '') + `<div class="list"><div class="tot">Total : ${money(tot)}</div></div>`
    : `<p class="muted small">${f==='__all' ? (S.people.length ? "Aucune dépense. Choisissez votre feuille pour en ajouter." : "Ajoutez d'abord les participants.") : 'Aucune dépense sur cette feuille.'}</p>`;
}

function renderDbStatus(){
  const d = store.diag, el = $('dbStatus');
  let t;
  if (!store.online) t = store.loadError ? 'Base en ligne non chargée : ' + store.loadError : 'Mode démo (pas de base en ligne)';
  else if (d.status === 'checking') t = 'Base en ligne : vérification…';
  else if (d.status === 'ok') t = 'Base en ligne : connectée ✓';
  else if (d.status === 'denied') t = '⚠ Base en ligne : accès refusé. Publiez les règles de sécurité dans Firestore > Règles.';
  else if (d.status === 'offline') t = '⚠ Base en ligne : pas de réponse (connexion internet ?).';
  else if (d.status === 'nodb') t = "⚠ Base en ligne : la base Firestore n'existe pas encore. Créez-la dans la console Firebase.";
  else t = '⚠ Base en ligne : erreur.';
  el.innerHTML = esc(t) + (d && d.detail ? '<br><span style="font-size:11px">' + esc(d.detail) + '</span>' : '') + '<br><span style="font-size:11px">Version ' + VERSION + (d ? ' · base ' + esc(d.db) : '') + '</span>';
}

/* ---------- services à destination ---------- */
let geo = null; // {lat, lng}
const enc = encodeURIComponent;
function destination(){
  if (!S) return val('s-ville');
  const t = S.trip || {};
  if ((t.destination || '').trim()) return t.destination.trim();
  const parts = String(t.trajet || '').split(/→|->|-|,|\n/).map(x => x.trim()).filter(Boolean);
  return parts.length > 1 ? parts[Math.floor(parts.length / 2)] : (parts[0] || String(t.nom || '').trim());
}
// Recherche Google Maps : autour de la position GPS, ou dans la destination.
function maps(q, near, dest){
  if (near && geo) return `https://www.google.com/maps/search/${enc(q)}/@${geo.lat},${geo.lng},14z`;
  if (near) return `https://www.google.com/maps/search/?api=1&query=${enc(q + ' près de moi')}`;
  return `https://www.google.com/maps/search/?api=1&query=${enc(q + ' ' + dest)}`;
}
function serviceLinks(cat, near, dest){
  const D = enc(dest), m = q => maps(q, near, dest);
  const g = near && geo;
  const L = {
    heb: [
      ['Booking.com : hôtels et appartements', g ? `https://www.booking.com/searchresults.fr.html?latitude=${geo.lat}&longitude=${geo.lng}` : `https://www.booking.com/searchresults.fr.html?ss=${D}`],
      ['Airbnb : logements et villas', `https://www.airbnb.fr/s/${D || 'Maroc'}/homes`],
      ['Google Hôtels : comparer les prix', `https://www.google.com/travel/hotels/${D}`],
      ['Expedia : hôtels', `https://www.expedia.fr/Hotel-Search?destination=${D}`],
      ['Riads et maisons d\'hôtes (carte)', m('riad maison d\'hôtes')],
      ['Hôtels sur la carte', m('hôtels')],
    ],
    tra: [
      ['Google Flights : vols', `https://www.google.com/travel/flights?q=${enc('vols vers ' + dest)}&hl=fr`],
      ['Skyscanner : vols pas chers', 'https://www.skyscanner.fr/'],
      ['Royal Air Maroc', 'https://www.royalairmaroc.com/'],
      ['Kayak : location de voiture', `https://www.kayak.fr/cars/${D}`],
      ['Rentalcars : location de voiture', 'https://www.rentalcars.com/fr/'],
      ['Agences de location (carte)', m('location de voiture')],
      ['ONCF : trains au Maroc', 'https://www.oncf-voyages.ma/'],
      ['CTM : bus au Maroc', 'https://www.ctm.ma/'],
      ['Stations-service (carte)', m('station-service')],
    ],
    food: [
      ['Restaurants (carte)', m('restaurants')],
      ['Snacks et fast-food (carte)', m('snack')],
      ['Cafés (carte)', m('café')],
      ['Supermarchés (carte)', m('supermarché')],
      ['Boulangeries et pâtisseries (carte)', m('boulangerie pâtisserie')],
      ['TripAdvisor : meilleurs restaurants', `https://www.tripadvisor.fr/Search?q=${enc('restaurants ' + dest)}`],
      ['Glovo : livraison de repas', 'https://glovoapp.com/ma/fr/'],
    ],
    shop: [
      ['Souks et marchés (carte)', m('souk marché')],
      ['Centres commerciaux (carte)', m('centre commercial')],
      ['Artisanat (carte)', m('artisanat')],
      ['Boutiques (carte)', m('boutiques')],
      ['TripAdvisor : shopping', `https://www.tripadvisor.fr/Search?q=${enc('shopping ' + dest)}`],
    ],
    must: [
      ['Attractions touristiques (carte)', m('attractions touristiques')],
      ['Monuments et sites historiques (carte)', m('monuments')],
      ['Musées (carte)', m('musée')],
      ['Plages et nature (carte)', m('plage parc nature')],
      ['TripAdvisor : à voir et à faire', `https://www.tripadvisor.fr/Search?q=${enc('à faire ' + dest)}`],
      ['GetYourGuide : excursions et activités', `https://www.getyourguide.fr/s/?q=${D}`],
      ['Événements et spectacles (Google)', `https://www.google.com/search?q=${enc('événements spectacles ' + (dest || 'près de moi') + ' cette semaine')}`],
    ],
  };
  return L[cat] || [];
}
function renderServices(){
  const lieu = $('s-lieu').value, cat = $('s-cat').value, dest = destination();
  const near = lieu === 'near';
  $('s-ville-wrap').hidden = !!S || near;
  $('s-where').innerHTML = near
    ? (geo ? '📍 Position trouvée : les résultats sont autour de vous.' : 'Autorisez la localisation pour des résultats autour de vous. Sinon, les cartes utilisent « près de moi ».')
    : (dest ? `Destination : <b>${esc(dest)}</b>` : (S ? "⚠ Indiquez la destination dans l'onglet Voyage." : '⚠ Tapez la ville ci-dessus.'));
  if (!cat) { $('s-pick').hidden = true; return; }
  const L = serviceLinks(cat, near, dest);
  // Ne reconstruit la liste que si son contenu change : sur iPhone, remplacer les options
  // pendant que la liste est ouverte la referme et perd le choix.
  const html = CHOIX + L.map(([t, u]) => `<option value="${esc(u)}">${esc(t)}</option>`).join('');
  if ($('s-site').dataset.sig !== html) {
    const prev = $('s-site').selectedIndex > 0 ? $('s-site').options[$('s-site').selectedIndex].text : '';
    $('s-site').innerHTML = html; $('s-site').dataset.sig = html;
    const again = [...$('s-site').options].find(o => o.text === prev);
    if (again) again.selected = true;
  }
  $('s-pick').hidden = false;
  updateOpen();
}
function updateOpen(){ const u = $('s-site').value; $('s-open').hidden = !u; if (u) $('s-open').href = u; }
$('s-site').onchange = updateOpen;
$('s-ville').addEventListener('input', () => renderServices());
function askGeo(){
  if (!navigator.geolocation || geo) return renderServices();
  navigator.geolocation.getCurrentPosition(p => { geo = { lat: +p.coords.latitude.toFixed(5), lng: +p.coords.longitude.toFixed(5) }; renderServices(); }, () => renderServices(), { timeout: 10000, maximumAge: 600000 });
}
$('s-lieu').onchange = () => { if ($('s-lieu').value === 'near') askGeo(); renderServices(); };
// Demande la position dès l'ouverture de l'onglet Services, avant que l'on ouvre les listes.
$('nav').addEventListener('click', e => { if (e.target.closest('[data-tab=services]') && $('s-lieu').value === 'near') askGeo(); });
$('s-cat').onchange = () => { $('s-site').selectedIndex = 0; renderServices(); };

/* ---------- démarrage ---------- */
['c-date','a-date','d-date'].forEach(id => $(id).value = today());
if (!NATIVE && 'serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
store = await makeStore();
renderDbStatus();
if (store.ready) store.ready.then(renderDbStatus);
const qc = normCode(new URLSearchParams(location.search).get('v'));
if (qc.length >= 10) {
  let ok = true;
  try { ok = await withTimeout(store.exists(qc), 20000); } catch(e) {}
  const qg = normCode(new URLSearchParams(location.search).get('g')).slice(0, 2);
  if (ok) openTrip(qc, qg); else { showHome(); toast("Ce voyage n'existe pas."); }
} else showHome();
