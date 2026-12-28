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
  let name = '';
  try{ name = await getJSON('/names/' + S.uid + '.json'); }catch(e){}
  window.FB_NAME = name || S.id || '';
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
  const extra = S.role === 'staff' ? ['🔑 كلمة المرور', passwordPanel] : (PAGE === 'index' ? ['👥 المستخدمين', usersPanel] : null);
  if(extra){
    const b = el('button','position:fixed;bottom:196px;left:12px;z-index:9999;background:#4B2A7B;color:#fff;border:0;border-radius:99px;padding:8px 16px', extra[0]);
    b.onclick = extra[1]; document.body.appendChild(b);
  }
}

async function login(id, pass){
  const r = await rawFetch('https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=' + C.apiKey, {
    method:'POST', headers:{'Content-Type':'application/json'},
    body: JSON.stringify({email: id + '@' + C.emailDomain, password: pass, returnSecureToken: true})});
  const d = await r.json();
  if(!r.ok) throw new Error('الـ ID أو كلمة المرور غلط');
  token = d.idToken; expires = Date.now() + d.expiresIn * 1000;
  S = {rt: d.refreshToken, uid: d.localId, id: id};
  const role = await getJSON('/roles/' + d.localId + '.json');
  if(role !== 'admin' && role !== 'staff'){ S = null; throw new Error('الحساب ده ملوش صلاحية. UID: ' + d.localId); }
  S.role = role; localStorage.setItem(KEY, JSON.stringify(S));
  clearTimeout(timer); timer = setTimeout(() => refresh().catch(()=>{}), (d.expiresIn - 300) * 1000);
}


// ===== أنيميشن =====
const css = document.createElement('style');
css.textContent = `@keyframes p1up{from{opacity:0;transform:translateY(34px)}to{opacity:1;transform:none}}
@keyframes p1pop{from{opacity:0;transform:scale(.5) rotate(-8deg)}70%{transform:scale(1.08)}to{opacity:1;transform:none}}
@keyframes p1float{50%{transform:translateY(-8px)}}
@keyframes p1pulse{50%{transform:scale(1.12)}}
@keyframes p1spin{to{transform:rotate(360deg)}}
@keyframes p1shake{25%{transform:translateX(-10px)}75%{transform:translateX(10px)}}
#p1-gate img{animation:p1pop .7s both,p1float 3s ease-in-out .7s infinite}
#p1-gate form{animation:p1up .6s .15s both}
#p1-gate.p1-busy img{animation:p1pulse 1s ease-in-out infinite}
#p1-gate .p1-spin{width:34px;height:34px;border:4px solid rgba(255,255,255,.25);border-top-color:#fff;border-radius:50%;animation:p1spin .8s linear infinite}
#p1-gate form.p1-bad{animation:p1shake .35s}
@media (prefers-reduced-motion:reduce){#p1-gate *{animation:none!important}#p1-gate .p1-spin{animation:p1spin 1.5s linear infinite!important}}`;
document.head.appendChild(css);

// ===== أدوات المستخدمين =====
const IDT = 'https://identitytoolkit.googleapis.com/v1/accounts:';
async function idApi(op, body){
  const r = await rawFetch(IDT + op + '?key=' + C.apiKey, {method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify(body)});
  const d = await r.json();
  if(!r.ok) throw new Error((d.error && d.error.message) || 'خطأ');
  return d;
}
const put = (path, val) => window.fetch(DB + path + '.json', {method: val === null ? 'DELETE' : 'PUT', quiet:false, body: val === null ? undefined : JSON.stringify(val)});
const el = (tag, style, text) => { const e = document.createElement(tag); if(style) e.style.cssText = style; if(text) e.textContent = text; return e; };
const FIELD = 'padding:12px;border-radius:10px;border:1px solid #d9cdee;background:#f7f4fc;color:#2a1a45;font:inherit;width:100%;box-sizing:border-box';
const BTN = 'padding:12px;border:0;border-radius:10px;background:#4B2A7B;color:#fff;font:inherit;font-weight:700';
function field(ph, type){ const i = el('input', FIELD); i.placeholder = ph; i.type = type || 'text'; i.autocomplete = 'off'; return i; }
function sheet(title){
  const bg = el('div','position:fixed;inset:0;z-index:99998;background:rgba(20,5,45,.6);display:flex;align-items:flex-end;justify-content:center;direction:rtl');
  const box = el('div','background:#fff;color:#2a1a45;width:100%;max-width:460px;max-height:88vh;overflow:auto;border-radius:20px 20px 0 0;padding:18px;display:grid;gap:10px');
  const x = el('button', BTN + ';background:#eee;color:#333', 'إغلاق'); x.onclick = () => bg.remove();
  const msg = el('small','text-align:center;min-height:18px');
  box.append(el('b','font-size:18px', title)); bg.appendChild(box); document.body.appendChild(bg);
  return {box, msg, x, say(t, ok){ msg.textContent = t; msg.style.color = ok ? '#0a7a3b' : '#c00'; }};
}

async function usersPanel(){
  const p = sheet('👥 المستخدمين');
  const id = field('رقم المستخدم (مثلاً 103)'), name = field('الاسم'), pw = field('كلمة المرور (6 حروف على الأقل)');
  const role = el('select', FIELD);
  [['staff','موظف: الجرد والرد على الطلبات'],['admin','إدارة: كل الصلاحيات']].forEach(([v,t]) => { const o = el('option','',t); o.value = v; role.appendChild(o); });
  const add = el('button', BTN, '➕ إضافة مستخدم'), list = el('div','display:grid;gap:8px');
  p.box.append(id, name, pw, role, add, p.msg, el('b','','المستخدمين الحاليين'), list, p.x);
  async function load(){
    const [roles, names, ids] = await Promise.all(['/roles','/names','/userIds'].map(k => getJSON(k + '.json')));
    list.textContent = '';
    Object.entries(roles || {}).forEach(([uid, r]) => {
      const row = el('div','display:flex;gap:8px;align-items:center;border:1px solid #e5dcf5;border-radius:10px;padding:10px');
      row.appendChild(el('span','flex:1', ((names||{})[uid] || 'بدون اسم') + ' · ' + ((ids||{})[uid] || '—') + ' · ' + (r === 'admin' ? 'إدارة' : 'موظف')));
      if(uid !== S.uid){
        const off = el('button', BTN + ';background:#b3261e;padding:8px 12px', 'إيقاف');
        off.onclick = async () => { if(!confirm('توقف المستخدم ده؟')) return; try{ await put('/roles/' + uid, null); await load(); p.say('اتوقف', true); }catch(e){ p.say('ما نفعش: راجع الـ Rules'); } };
        row.appendChild(off);
      }
      list.appendChild(row);
    });
  }
  add.onclick = async () => {
    const i = id.value.trim(), n = name.value.trim(), w = pw.value;
    if(!/^[0-9A-Za-z]+$/.test(i)) return p.say('رقم المستخدم أرقام أو حروف إنجليزي بس');
    if(!n) return p.say('اكتب الاسم');
    if(w.length < 6) return p.say('كلمة المرور 6 حروف على الأقل');
    add.disabled = true; p.say('لحظة...', true);
    const body = {email: i + '@' + C.emailDomain, password: w, returnSecureToken: true};
    try{
      let d;
      try{ d = await idApi('signUp', body); }
      catch(e){
        if(e.message !== 'EMAIL_EXISTS') throw e;
        // مستخدم قديم: يرجع بنفس كلمة مروره
        d = await idApi('signInWithPassword', body).catch(() => { throw new Error('الرقم ده مستخدم بكلمة مرور تانية'); });
      }
      if(d.localId === S.uid) throw new Error('ده حسابك إنت');
      await put('/names/' + d.localId, n); await put('/userIds/' + d.localId, i); await put('/roles/' + d.localId, role.value);
      id.value = name.value = pw.value = ''; await load(); p.say('✅ المستخدم اتضاف', true);
    }catch(e){
      p.say(/ADMIN_ONLY|OPERATION_NOT_ALLOWED/.test(e.message) ? 'فعّل Enable create من إعدادات Authentication' : e.rejected ? 'راجع الـ Rules' : e.message);
    }
    add.disabled = false;
  };
  load().catch(() => p.say('ما قدرتش أقرا المستخدمين: راجع الـ Rules'));
}

function passwordPanel(){
  const p = sheet('🔑 تغيير كلمة المرور');
  const old = field('كلمة المرور الحالية','password'), a = field('كلمة المرور الجديدة','password'), b = field('اكتب الجديدة تاني','password');
  const save = el('button', BTN, 'حفظ');
  p.box.append(old, a, b, save, p.msg, p.x);
  save.onclick = async () => {
    if(a.value.length < 6) return p.say('6 حروف على الأقل');
    if(a.value !== b.value) return p.say('الكلمتين مش زي بعض');
    save.disabled = true; p.say('لحظة...', true);
    try{
      if(!S.id) throw new Error('اعمل خروج وادخل تاني الأول');
      const cur = await idApi('signInWithPassword', {email: S.id + '@' + C.emailDomain, password: old.value, returnSecureToken: true})
        .catch(() => { throw new Error('كلمة المرور الحالية غلط'); });
      const d = await idApi('update', {idToken: cur.idToken, password: a.value, returnSecureToken: true});
      token = d.idToken; S.rt = d.refreshToken; expires = Date.now() + d.expiresIn * 1000;
      localStorage.setItem(KEY, JSON.stringify(S));
      old.value = a.value = b.value = ''; p.say('✅ كلمة المرور اتغيرت', true);
    }catch(e){ p.say(e.message); }
    save.disabled = false;
  };
}

const g = document.createElement('div');
g.id = 'p1-gate';
g.style.cssText = 'position:fixed;inset:0;z-index:99999;background:linear-gradient(160deg,#3b1f63,#4B2A7B 45%,#7448b0);display:flex;flex-direction:column;align-items:center;justify-content:center;padding:24px;gap:18px;direction:rtl;font-family:inherit;color:#fff';
const inp = 'padding:13px;border-radius:12px;border:1px solid #d9cdee;background:#f7f4fc;color:#2a1a45;font:inherit;text-align:center';
g.innerHTML = '<div style="text-align:center"><img alt="" src="data:image/png;base64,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" style="width:104px;height:104px"><div style="font-size:24px;font-weight:800">كنترول الشرق</div><div style="opacity:.8;font-size:13px;margin-top:4px">لوحة متابعة المنتجات · الجرد المباشر</div></div>' +
  '<form style="background:#fff;border-radius:22px;padding:22px;width:100%;max-width:330px;display:grid;gap:12px;box-shadow:0 18px 45px rgba(20,5,45,.35)">' +
  '<input id="p1-id" placeholder="رقم المستخدم" inputmode="numeric" autocomplete="username" style="' + inp + '">' +
  '<input id="p1-pw" type="password" placeholder="كلمة المرور" autocomplete="current-password" style="' + inp + '">' +
  '<button style="padding:13px;border:0;border-radius:12px;background:linear-gradient(90deg,#4B2A7B,#7448b0);color:#fff;font:inherit;font-weight:700">دخول</button><small id="p1-err" style="color:#c00;text-align:center"></small></form>';
document.body.appendChild(g);
const err = g.querySelector('#p1-err');
const form = g.querySelector('form');
const wait = document.createElement('div');
wait.className = 'p1-spin'; wait.style.cssText = 'color:#fff;display:none'; g.appendChild(wait);
const splash = on => { g.classList.toggle('p1-busy', on); form.style.display = on ? 'none' : 'grid'; wait.style.display = on ? 'block' : 'none'; };
g.querySelector('form').onsubmit = async e => {
  e.preventDefault(); err.textContent = 'لحظة...';
  try{ await login(g.querySelector('#p1-id').value.trim(), g.querySelector('#p1-pw').value); splash(true);
    // المدير يفتح على الداشبورد
    if(PAGE === 'live' && S.role === 'admin' && !location.search.includes('view=mgr')){ location.replace('index.html'); return; }
    await start(); }
  catch(x){ splash(false); err.textContent = x.message; form.classList.remove('p1-bad'); void form.offsetWidth; form.classList.add('p1-bad'); }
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
