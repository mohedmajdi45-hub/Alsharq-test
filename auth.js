(function(){
const C = window.FB_CFG, DB = C.databaseURL.replace(/\/+$/,''), KEY = 'p1_session';
const PAGE = document.documentElement.dataset.p1;
const rawFetch = window.fetch.bind(window), RawES = window.EventSource;
let S = null, token = '', expires = 0, timer = null, streams = [];
window.fbDbUrl = () => DB;

const withAuth = u => u + (u.includes('?') ? '&' : '?') + 'auth=' + encodeURIComponent(token);

async function refresh(){
  const r = await rawFetch('https://securetoken.googleapis.com/v1/token?key=' + C.apiKey, {
    method:'POST', headers:{'Content-Type':'application/x-www-form-urlencoded'},
    body:'grant_type=refresh_token&refresh_token=' + encodeURIComponent(S.rt)});
  if(!r.ok){
    if(r.status === 400){ localStorage.removeItem(KEY); location.reload(); }
    throw new Error('refresh');
  }
  const d = await r.json();
  token = d.id_token; S.rt = d.refresh_token; expires = Date.now() + d.expires_in * 1000;
  localStorage.setItem(KEY, JSON.stringify(S));
  streams.forEach(s => s._open());
  clearTimeout(timer); timer = setTimeout(() => refresh().catch(()=>{}), (d.expires_in - 300) * 1000);
}
let pending = null;
const ensure = () => Date.now() < expires - 60000 ? Promise.resolve()
  : (pending = pending || refresh().finally(() => pending = null));

window.fetch = async function(url, init){
  if(typeof url !== 'string' || !url.startsWith(DB)) return rawFetch(url, init);
  await ensure();
  const res = await rawFetch(withAuth(url), init);
  const write = init && init.method && init.method !== 'GET' && !init.quiet;
  if(write && !res.ok){
    if(window.showToast) window.showToast('⛔ السيرفر رفض العملية (مفيش صلاحية أو اليوم معتمد)');
    const e = new Error('rejected ' + res.status); e.rejected = true; throw e;
  }
  return res;
};

window.EventSource = function(url){
  const s = { l:[], es:null, onopen:null, onerror:null, onmessage:null,
    addEventListener(t, f){ this.l.push([t,f]); this.es.addEventListener(t, f); },
    close(){ this.es.close(); streams = streams.filter(x => x !== this); },
    _open(){
      if(this.es) this.es.close();
      const es = new RawES(withAuth(url));
      es.onopen = e => this.onopen && this.onopen(e);
      es.onerror = e => this.onerror && this.onerror(e);
      es.onmessage = e => this.onmessage && this.onmessage(e);
      this.l.forEach(([t,f]) => es.addEventListener(t, f));
      this.es = es;
    }};
  s._open(); streams.push(s); return s;
};

document.addEventListener('visibilitychange', () => { if(!document.hidden && S) ensure().catch(()=>{}); });
window.addEventListener('online', () => { if(S) ensure().catch(()=>{}); });

async function getJSON(path){
  const r = await window.fetch(DB + path);
  if(!r.ok) throw new Error('مفيش صلاحية على ' + path);
  return r.json();
}

async function start(){
  if(PAGE === 'index'){
    if(S.role !== 'admin'){ location.replace('live.html'); return; }
    const b = await getJSON('/baseData.json');
    if(!b || !b.BASE_D) throw new Error('ملف baseData لسه ما اترفعش');
    window.BASE_D = JSON.parse(b.BASE_D); window.BASE_TARGETS = JSON.parse(b.BASE_TARGETS);
    sessionStorage.setItem('eb_adm_ok','1');
  }
  if(S.role === 'staff'){
    const u = new URL(location.href); u.searchParams.delete('view'); history.replaceState(null,'',u);
    const st = document.createElement('style');
    st.textContent = 'a[href^="index.html"],#btn-approve-day,#btn-clear,#hm-switch-mode,#btn-share-mgr{display:none!important}';
    document.head.appendChild(st);
  }
  window.FB_ROLE = S.role;
  // تشغيل كود الموقع بعد الدخول فقط
  document.querySelectorAll('script[type="text/x-app"]').forEach(old => {
    const n = document.createElement('script'); n.textContent = old.textContent; document.body.appendChild(n);
  });
  await new Promise(r => setTimeout(r, 900));   // استنى الشاشة تترسم
  document.documentElement.classList.add('p1-ready');
  const gate = document.getElementById('p1-gate');
  gate.style.transition = 'opacity .25s'; gate.style.opacity = '0';
  setTimeout(() => gate.remove(), 260);
  const out = document.createElement('button');
  out.textContent = 'خروج';
  out.style.cssText = 'position:fixed;bottom:150px;left:12px;z-index:9999;background:#4B2A7B;color:#fff;border:0;border-radius:99px;padding:8px 16px';
  out.onclick = () => {
    let q = {}; try{ q = JSON.parse(localStorage.getItem('alsharq_live_queue_v2') || '{}'); }catch(e){}
    if(Object.keys(q).length && !confirm('فيه جرد لسه ما اترفعش. تخرج برضه؟ (هيفضل محفوظ على الجهاز)')) return;
    Object.keys(localStorage).forEach(k => { if(!/queue|theme|compact/.test(k)) localStorage.removeItem(k); });
    sessionStorage.clear(); location.reload();
  };
  document.body.appendChild(out);
}

async function login(id, pass){
  const r = await rawFetch('https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=' + C.apiKey, {
    method:'POST', headers:{'Content-Type':'application/json'},
    body: JSON.stringify({email: id + '@' + C.emailDomain, password: pass, returnSecureToken: true})});
  const d = await r.json();
  if(!r.ok) throw new Error('الـ ID أو كلمة المرور غلط');
  token = d.idToken; expires = Date.now() + d.expiresIn * 1000;
  S = {rt: d.refreshToken, uid: d.localId};
  const role = await getJSON('/roles/' + d.localId + '.json');
  if(role !== 'admin' && role !== 'staff'){ S = null; throw new Error('الحساب ده ملوش صلاحية. UID: ' + d.localId); }
  S.role = role; localStorage.setItem(KEY, JSON.stringify(S));
  clearTimeout(timer); timer = setTimeout(() => refresh().catch(()=>{}), (d.expiresIn - 300) * 1000);
}

const g = document.createElement('div');
g.id = 'p1-gate';
g.style.cssText = 'position:fixed;inset:0;z-index:99999;background:#4B2A7B;display:flex;align-items:center;justify-content:center;padding:20px';
g.innerHTML = '<form style="background:#fff;color:#222;border-radius:16px;padding:22px;width:100%;max-width:320px;display:grid;gap:10px;direction:rtl">' +
  '<b>دخول كنترول الشرق</b><input id="p1-id" placeholder="رقم المستخدم" inputmode="numeric" style="padding:10px">' +
  '<input id="p1-pw" type="password" placeholder="كلمة المرور" style="padding:10px">' +
  '<button style="padding:11px;background:#4B2A7B;color:#fff;border:0;border-radius:10px">دخول</button><small id="p1-err" style="color:#c00"></small></form>';
document.body.appendChild(g);
const err = g.querySelector('#p1-err');
const form = g.querySelector('form');
const wait = document.createElement('b');
wait.textContent = 'جاري التحميل...'; wait.style.cssText = 'color:#fff;display:none'; g.appendChild(wait);
const splash = on => { form.style.display = on ? 'none' : 'grid'; wait.style.display = on ? 'block' : 'none'; };
g.querySelector('form').onsubmit = async e => {
  e.preventDefault(); err.textContent = 'لحظة...';
  try{ await login(g.querySelector('#p1-id').value.trim(), g.querySelector('#p1-pw').value); splash(true); await start(); }
  catch(x){ splash(false); err.textContent = x.message; }
};

// لو داخل قبل كده على نفس الجهاز
(async function(){
  if(C.apiKey.startsWith('PUT_')){ err.textContent = 'افتح config.js وحط بيانات المشروع'; return; }
  try{ S = JSON.parse(localStorage.getItem(KEY)); }catch(e){}
  if(!S) return;
  splash(true);
  try{ await ensure(); }catch(e){ if(PAGE === 'index'){ splash(false); return; } }
  start().catch(x => { splash(false); err.textContent = x.message; });
})();
})();
