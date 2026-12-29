(function(){
const C = window.FB_CFG, DB = C.databaseURL.replace(/\/+$/,''), KEY = 'p1_session';
const PAGE = document.documentElement.dataset.p1;
const rawFetch = window.fetch.bind(window), RawES = window.EventSource;
let S = null, token = '', expires = 0, timer = null, streams = [];
window.fbDbUrl = () => BDB;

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


// ===== الفروع =====
const BRANCHES = {sharq:{name:'الشرق', taiba:true}, zahraa:{name:'الزهراء', taiba:false}};
let BR = 'sharq', BDB = DB;
const LS = Storage.prototype, rawGet = LS.getItem, rawSet = LS.setItem, rawRemove = LS.removeItem;
const scoped = (store, k) => (store === window.localStorage && BR !== 'sharq' && !/^p1_|theme|compact/.test(k)) ? 'br:' + BR + ':' + k : k;
LS.getItem = function(k){ return rawGet.call(this, scoped(this, k)); };
LS.setItem = function(k, v){ return rawSet.call(this, scoped(this, k), v); };
LS.removeItem = function(k){ return rawRemove.call(this, scoped(this, k)); };

async function pickBranch(){
  let b = null;
  if(S.role === 'admin') b = localStorage.getItem('p1_branch');
  else { try{ b = await getJSON('/userBranch/' + S.uid + '.json'); localStorage.setItem('p1_mybranch', b || 'sharq'); }catch(e){ b = localStorage.getItem('p1_mybranch'); } }
  BR = BRANCHES[b] ? b : 'sharq';
  BDB = BR === 'sharq' ? DB : DB + '/branches/' + BR;
}

// بيانات فاضية لفرع جديد بنفس أصناف الشرق
function blank(x){
  if(typeof x === 'number') return 0;
  if(typeof x === 'string') return /^[ox]{2,}$/.test(x) ? 'o' : x;
  if(Array.isArray(x)) return (x.length > 8 && x.every(v => typeof v === 'number')) ? [0] : x.map(blank);
  if(x && typeof x === 'object') return Object.fromEntries(Object.entries(x).map(([k,v]) => [k, blank(v)]));
  return x;
}
async function loadBase(){
  let r = await window.fetch(BDB + '/baseData.json'), b = await r.json();
  if((!b || !b.BASE_D) && BR !== 'sharq'){
    const src = await getJSON('/baseData.json'), d = JSON.parse(src.BASE_D);
    d.daily = d.daily.slice(-1); if(d.tay && d.tay.daily) d.tay.daily = d.tay.daily.slice(-1);
    const z = blank(d); z.last = d.last;
    b = {BASE_D: JSON.stringify(z), BASE_TARGETS: src.BASE_TARGETS};
    await window.fetch(BDB + '/baseData.json', {method:'PUT', body: JSON.stringify(b)});
  }
  return b;
}

// اسم الفرع، وإخفاء "وصل من طيبة" للفروع اللي مفيهاش
function dressBranch(){
  const info = BRANCHES[BR];
  if(BR === 'sharq') return;
  if(!info.taiba){
    const st = document.createElement('style');
    st.textContent = '[data-mt="tiba"],[data-f="tiba"],#hl-rm-tiba,.br-hide{display:none!important}';
    document.head.appendChild(st);
  }
  const hide = e => e && e.classList.add('br-hide');
  const apply = () => {
    document.title = document.title.replace(/الشرق/g, info.name);
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const nodes = []; while(walk.nextNode()) nodes.push(walk.currentNode);
    nodes.forEach(n => {
      const p = n.parentElement; if(!p || /^(SCRIPT|STYLE|TEXTAREA)$/.test(p.tagName) || p.closest('#p1-gate')) return;
      let t = n.nodeValue;
      if(t.includes('الشرق')) t = t.replace(/الشرق/g, info.name);
      if(!info.taiba && t.includes('طيبة')){
        t = t.replace(/\s*[·|]\s*(إجمالي )?(وارد |وصل )?طيبة:\s*[\d.,—]+/g, '').replace(/\s*\(بدون وصل طيبة\)/g, '').replace(/ووصل طيبة|أو طيبة/g, '');
        if(t.includes('طيبة')){
          const th = p.closest('th');
          if(th){ const i = th.cellIndex; th.closest('table').querySelectorAll('tr').forEach(r => hide(r.cells[i])); }
          else if(p.closest('.two-head')) hide(p.closest('.two-head').parentElement);
          else hide(p.closest('.tay-stat,.ro-box,.pr-k,label,button,li,.card') || p);
        }
      }
      if(t !== n.nodeValue) n.nodeValue = t;
    });
    if(!info.taiba) document.querySelectorAll('input[data-f="t"]').forEach(i => hide(i.parentElement));
  };
  let timer = null;
  new MutationObserver(() => { if(!timer) timer = setTimeout(() => { timer = null; apply(); }, 120); })
    .observe(document.body, {childList:true, subtree:true, characterData:true});
  apply();
}

async function start(){
  await pickBranch();
  if(PAGE === 'index'){
    if(S.role !== 'admin'){ location.replace('live.html'); return; }
    const b = await loadBase();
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
  window.FB_ROLE = S.role; window.FB_UID = S.uid;
  // طابور قديم مشترك: يتنقل للموظف بس
  const oldQ = localStorage.getItem('alsharq_live_queue_v2');
  if(oldQ && S.role === 'staff'){ localStorage.setItem('alsharq_live_queue_v2_' + S.uid, oldQ); localStorage.removeItem('alsharq_live_queue_v2'); }
  let name = '';
  try{ name = await getJSON('/names/' + S.uid + '.json'); }catch(e){}
  window.FB_NAME = name || S.id || '';
  window.FB_BRANCH = BR;
  await new Promise(r => setTimeout(r, Math.max(150, drawnAt - Date.now())));
  // تشغيل كود الموقع بعد الدخول فقط
  document.querySelectorAll('script[type="text/x-app"]').forEach(old => {
    const n = document.createElement('script'); n.textContent = old.textContent; document.body.appendChild(n);
  });
  await new Promise(r => setTimeout(r, 600));   // استنى الشاشة تترسم
  document.documentElement.classList.add('p1-ready');
  const gate = document.getElementById('p1-gate');
  gate.style.transition = 'opacity .25s'; gate.style.opacity = '0';
  setTimeout(() => gate.remove(), 260);
  buildMenu();
  dressBranch();
}

function logout(){
  let q = {}; try{ q = JSON.parse(localStorage.getItem('alsharq_live_queue_v2_' + S.uid) || '{}'); }catch(e){}
  if(Object.keys(q).length && !confirm('فيه جرد لسه ما اترفعش. تخرج برضه؟ (هيفضل محفوظ على الجهاز)')) return;
  Object.keys(localStorage).forEach(k => { if(!/queue|theme|compact/.test(k)) rawRemove.call(localStorage, k); });
  sessionStorage.clear(); location.reload();
}

function buildMenu(){
  let host = document.getElementById(PAGE === 'live' ? 'hdr-menu' : 'mob-drawer');
  const float = !host || (PAGE === 'index' && window.innerWidth > 900);
  const box = el('div', 'display:grid;gap:8px;padding:12px;direction:rtl' + (float ? ';position:fixed;bottom:90px;left:12px;z-index:9999;background:#fff;border-radius:14px;box-shadow:0 8px 24px rgba(0,0,0,.25)' : ''));
  box.appendChild(el('b', 'text-align:center;color:#7448b0', 'أهلاً ' + window.FB_NAME));
  const add = (text, fn, color) => { const b = el('button', BTN + (color ? ';background:' + color : ''), text); b.type = 'button'; b.onclick = fn; box.appendChild(b); };
  if(S.role === 'admin'){
    const pick = el('select', FIELD);
    Object.entries(BRANCHES).forEach(([v, b]) => { const o = el('option', '', 'فرع ' + b.name); o.value = v; o.selected = v === BR; pick.appendChild(o); });
    pick.onchange = () => { localStorage.setItem('p1_branch', pick.value); location.reload(); };
    box.appendChild(pick);
  }
  else box.appendChild(el('small', 'text-align:center', 'فرع ' + BRANCHES[BR].name));
  if(S.role === 'admin'){ add('👥 المستخدمين', usersPanel); add('💾 نسخة احتياطية', backup); }
  else add('🔑 تغيير كلمة المرور', passwordPanel);
  add('🚪 خروج', logout, '#b3261e');
  (float ? document.body : host).appendChild(box);
  watchRejected();
}

async function backup(){
  try{
    const keys = ['roles','names','userIds','baseData','liveReport','customTargets','customCatalog','customDays','customDecisions','dayNotes','meta','ordDraft','ordSecPcts','stats'];
    const shared = ['roles','names','userIds','userBranch']; keys.push('userBranch');
    const vals = await Promise.all(keys.map(async k => (await window.fetch((shared.includes(k) ? DB : BDB) + '/' + k + '.json')).json()));
    const data = {}; keys.forEach((k,i) => { if(vals[i] !== null) data[k] = vals[i]; });
    const a = el('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(data)], {type:'application/json'}));
    a.download = BR + '-backup-' + new Date().toISOString().slice(0,10) + '.json';
    document.body.appendChild(a); a.click(); a.remove();
  }catch(e){ alert('النسخة ما اتعملتش: ' + e.message); }
}

// تنبيه التعديلات اللي السيرفر رفضها
function watchRejected(){
  const K = 'alsharq_rejected_queue_' + S.uid;
  const read = () => { try{ return JSON.parse(localStorage.getItem(K) || '{}'); }catch(e){ return {}; } };
  const bar = el('button','position:fixed;top:0;left:0;right:0;z-index:9998;border:0;background:#b3261e;color:#fff;font:inherit;font-weight:700;padding:calc(8px + env(safe-area-inset-top,0px)) 8px 8px;display:none');
  bar.onclick = () => {
    const p = sheet('⚠️ تعديلات ما اتحفظتش');
    Object.entries(read()).forEach(([path, v]) => {
      const part = path.split('liveReport/')[1] || path;
      const txt = v && typeof v === 'object' ? [['أول اليوم',v.o],['المصنع',v.r],['طيبة',v.t],['جرد آخر',v.e]].filter(x => x[1] !== undefined && x[1] !== '').map(x => x.join(': ')).join('، ') : String(v);
      p.box.appendChild(el('div','border:1px solid #e5dcf5;border-radius:10px;padding:10px', decodeURIComponent(part).replace('.json','').replace('/items/',' · ') + ' — ' + txt));
    });
    const ok = el('button', BTN, 'تمام، بلّغت الإدارة. امسح التنبيه');
    ok.onclick = () => { localStorage.removeItem(K); bar.style.display = 'none'; p.x.click(); };
    p.box.append(ok, p.x);
  };
  document.body.appendChild(bar);
  const check = () => { const n = Object.keys(read()).length; bar.style.display = n ? 'block' : 'none'; bar.textContent = '⚠️ عندك ' + n + ' تعديل ما اتحفظش. دوس للتفاصيل'; };
  check(); setInterval(check, 3000);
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
@keyframes p1draw{to{stroke-dashoffset:0}}
@keyframes p1fill{to{opacity:1}}
.p1-logo g path{stroke-dasharray:1;stroke-dashoffset:1;animation:p1draw .6s ease-in-out forwards}
.p1-logo .p1-fill{opacity:0;animation:p1fill .3s ease-in 1.2s forwards}
#p1-gate form{animation:p1up .6s .15s both}
#p1-gate .p1-spin{width:34px;height:34px;border:4px solid rgba(255,255,255,.25);border-top-color:#fff;border-radius:50%;animation:p1spin .8s linear infinite;will-change:transform}
#p1-gate form.p1-bad{animation:p1shake .35s}
@media (prefers-reduced-motion:reduce){#p1-gate *{animation:none!important;stroke-dashoffset:0!important}.p1-logo .p1-fill{opacity:1}#p1-gate .p1-spin{animation:p1spin 1.5s linear infinite!important}}`;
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
  const branch = el('select', FIELD);
  Object.entries(BRANCHES).forEach(([v, b]) => { const o = el('option', '', 'فرع ' + b.name); o.value = v; o.selected = v === BR; branch.appendChild(o); });
  role.onchange = () => branch.style.display = role.value === 'staff' ? '' : 'none';
  const add = el('button', BTN, '➕ إضافة مستخدم'), list = el('div','display:grid;gap:8px');
  p.box.append(id, name, pw, role, branch, add, p.msg, el('b','','المستخدمين الحاليين'), list, p.x);
  let replace = null;
  async function load(){
    const [roles, names, ids, br] = await Promise.all(['/roles','/names','/userIds','/userBranch'].map(k => getJSON(k + '.json')));
    list.textContent = '';
    Object.entries(roles || {}).forEach(([uid, r]) => {
      const row = el('div','display:flex;gap:8px;align-items:center;border:1px solid #e5dcf5;border-radius:10px;padding:10px');
      row.appendChild(el('span','flex:1', ((names||{})[uid] || 'بدون اسم') + ' · ' + ((ids||{})[uid] || '—') + ' · ' + (r === 'admin' ? 'إدارة' : 'موظف · ' + (BRANCHES[(br||{})[uid]] || BRANCHES.sharq).name)));
      if(uid !== S.uid){
        const off = el('button', BTN + ';background:#b3261e;padding:8px 12px', 'إيقاف');
        off.onclick = async () => { if(!confirm('توقف المستخدم ده؟')) return; try{ await put('/roles/' + uid, null); await load(); p.say('اتوقف', true); }catch(e){ p.say('ما نفعش: راجع الـ Rules'); } };
        const forgot = el('button', BTN + ';padding:8px 12px', 'نسي الباسورد');
        forgot.onclick = () => {
          replace = uid; branch.value = (br||{})[uid] || 'sharq'; name.value = (names||{})[uid] || ''; role.value = r; id.value = ((ids||{})[uid] || '') + 'a'; pw.value = '';
          p.box.scrollTop = 0; pw.focus(); p.say('اكتب باسورد جديد ودوس إضافة. هيدخل بالرقم ' + id.value, true);
        };
        row.append(forgot, off);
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
      await put('/names/' + d.localId, n); await put('/userIds/' + d.localId, i); await put('/userBranch/' + d.localId, role.value === 'staff' ? branch.value : 'all'); await put('/roles/' + d.localId, role.value);
      if(replace && replace !== d.localId) await put('/roles/' + replace, null);
      replace = null; id.value = name.value = pw.value = ''; await load(); p.say('✅ تم. يدخل بالرقم ' + i, true);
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

let drawnAt = Date.now() + 1600;
const g = document.createElement('div');
g.id = 'p1-gate';
g.style.cssText = 'position:fixed;inset:0;z-index:99999;background:linear-gradient(160deg,#3b1f63,#4B2A7B 45%,#7448b0);display:flex;flex-direction:column;align-items:center;justify-content:center;padding:24px;gap:18px;direction:rtl;font-family:inherit;color:#fff';
const inp = 'padding:13px;border-radius:12px;border:1px solid #d9cdee;background:#f7f4fc;color:#2a1a45;font:inherit;text-align:center';
g.innerHTML = '<div style="text-align:center"><svg class="p1-logo" viewBox="0 0 144 144" width="150" height="150" aria-hidden="true"><path class="p1-fill" fill="#fff" fill-rule="evenodd" d="M25.25 33.5 L20.25 40.25 L16 48 L15.75 49.25 L15.25 49.75 L14.75 51.75 L14 53 L14 54 L13 56.25 L13 57.25 L12 60.25 L11 66 L11 70 L10.75 70.25 L10.75 96.5 L11.25 97.25 L16 97.25 L16.75 96.25 L16.5 95.75 L16.5 70.5 L16.75 70.25 L17 64.75 L17.5 63.5 L17.75 61 L20 53.5 L20.5 53 L20.75 51.75 L23 47 L25.75 42.5 L29.75 37.25 L36 31 L41.25 27 L46.75 23.75 L53.75 20.75 L60 19 L68.75 17.75 L75 17.75 L82.75 18.75 L85.75 19.75 L87.75 20 L95 22.75 L101 26 L106 29.5 L109.75 32.75 L114.75 38 L118.75 43.5 L122 49.25 L122 50 L124 54 L124 54.75 L125 57 L125 58 L125.75 59.5 L126.25 63 L126.75 64.25 L127.25 69 L127.25 114.5 L126.75 116.25 L125.25 118.25 L125.25 119 L125.75 119.5 L126.5 119.5 L127.75 118.5 L131.75 112.75 L133 110 L133 68.5 L132.5 63.75 L131.75 61 L131.75 59.75 L129.75 52.75 L129 51.5 L127.75 47.75 L125.5 43.5 L121.75 37.5 L118.75 33.75 L111 26 L107 23 L101 19.25 L94 16 L93.25 16 L92 15.25 L89.5 14.75 L88 14 L86.75 14 L84.75 13.25 L80 12.75 L78.5 12.25 L75.25 12.25 L75 12 L65.5 12.25 L59.25 13.25 L52.75 15 L47.5 17 L41.5 20 L33.5 25.5 L29.5 29ZM71.25 24.25 L70 25.25 L69.75 26.5 L70.5 27.75 L72.25 28 L73.5 27 L73.75 26 L72.5 24.5ZM55 31 L53.5 32 L53.25 33.5 L54.25 34.75 L55.25 35 L56.5 34.5 L57 33.5 L57 32.5 L56.25 31.5ZM89 31.25 L87.5 31.25 L86.25 32.5 L86.25 33.5 L87.25 34.75 L88.25 35 L89.5 34.5 L90 33.5 L90 32.5ZM71.75 29.5 L71.25 29.5 L62.75 38 L62.75 38.75 L66.25 42.25 L66.75 42.25 L67 41.5 L66.75 39.5 L66 38.75 L66.25 37.75 L71 33 L71.75 32.75 L73.5 34 L76 33.75 L76 33.25ZM73 35.75 L73 38.5 L73.25 38.75 L74.75 38.75 L76.25 37.5 L83.25 37.5 L83.75 38 L83.75 39.25 L84.25 40.25 L85.25 41.25 L86 41.25 L86 35.5 L85.5 35 L73.5 35ZM80 38.75 L79.5 38.5 L77.5 38.75 L75 40.5 L71 40.25 L70.25 39.5 L70.5 36.25 L69.5 36 L68.25 37.25 L68 38 L68 44 L71.25 47.25 L72 47.25 L80 39.5ZM63.5 35 L57.25 35.25 L57 36.25 L57.25 37 L57 47.5 L57.5 48 L60.25 48.25 L61 47.25 L60.75 46.25 L59.5 45 L59.75 43.25 L59.5 38.5 L60.25 37.5 L61.5 37.5 L62.75 36.75 L63.5 35.75ZM70.5 43.25 L70.75 42 L72.5 41.75 L73.25 42.25 L73.25 42.75 L72 44 L71.25 44ZM61 41 L60.5 41.75 L60.75 43.5 L62.5 46 L62.5 50.25 L61.5 51 L58.5 50.75 L58 51 L58 51.75 L60.25 53.25 L66.25 53 L69 50.5 L69.5 49.25 L61.5 41ZM82.25 40.75 L79 44 L79 44.75 L81.5 44.75 L82.25 44 L83.25 44 L88.5 49.5 L87 51.5 L87 53.5 L88 53.75 L91.75 50 L91.75 49.25 L83.5 40.75ZM64.25 48 L64.75 48 L66 49 L66 50 L65.25 50.75 L64 50.5ZM78.25 48.25 L79.25 49 L79.25 50.5 L78.75 51 L78.25 51 L77.25 49.75 L77.25 49.25ZM94.25 47.75 L93.25 48.75 L93 50 L94.5 51.5 L95.5 51.5 L96.75 50.5 L96.75 48.75 L96.5 48.25 L95.5 47.75ZM47.75 47.75 L46.75 48.5 L46.25 49.5 L46.5 50.25 L47.5 51.25 L48.75 51.5 L50 50.25 L50 48.75 L49 47.75ZM77.75 45.75 L76.75 46.25 L73.75 49.5 L82 58 L82.75 58 L82.75 55.5 L80.75 53.25 L80.75 49.25 L81.25 48.25 L85 48.25 L85.25 47.75 L83.5 46ZM55.25 45.25 L51.75 49 L51.75 50 L59 57.5 L60.25 58.5 L60.75 58.5 L64 55.5 L64.25 54.5 L62.5 54.25 L60.5 55.25 L55 50 L54.75 49.5 L55.75 48.5 L56 47.75 L56 45.5ZM70.25 56.75 L70.25 56.25 L71.25 55.25 L72 55.25 L73 56 L72.5 57ZM85.75 51 L85 50.75 L82.25 51.25 L82.25 52.75 L83.25 53.25 L84 54.5 L83.75 61 L83 61.75 L81 62 L79.75 63.5 L80.25 64 L85.25 64 L86 63.5 L86 51.5ZM75.5 55.5 L72.25 52 L71.25 51.75 L63.5 59.5 L63.25 60.75 L65.25 60.75 L67.75 58.75 L72.5 58.75 L73 59.25 L73 63 L73.5 63.25 L74.5 62.5 L75.5 60.5 L75.25 59.25ZM57 58 L57.25 59.25 L57 63.25 L57.25 63.75 L58 64 L67.75 64 L68 63.75 L69.25 64 L70 63.75 L70.5 63 L70 60.25 L68.25 60.25 L67.25 61.75 L60.25 61.75 L59.75 61.25 L59.5 59.5 L58.75 58.5 L57.5 57.5ZM77.5 57 L76.5 57 L76 57.5 L76.5 59.25 L77.25 60.25 L77 61.5 L72 66.25 L71.25 66.25 L69.75 65 L67.25 65.25 L67.75 66.25 L71.5 69.75 L72.25 69.5 L80.5 61.25 L80.75 60.5ZM88.25 64 L87 64.5 L86.25 65.5 L86.5 67 L88 68 L89.5 67.5 L90 66.75 L89.75 65ZM55 64 L54 64.5 L53.25 65.5 L53.25 66.75 L54.25 67.75 L55.25 68 L56.75 67.25 L57 65.5 L56.25 64.5ZM71.25 71 L70 72 L69.75 73.25 L70.5 74.5 L72.25 74.75 L73.25 74 L73.75 72.75 L72.5 71.25ZM102.25 70 L98.25 70.25 L97.25 71 L97 76 L95.5 77.5 L96 78.25 L96.75 78 L102.75 73.5 L102.75 72.75 L102 72.5 L99.5 74.5 L99 74.25 L99 73.75 L101.25 71.75 L102 71.75 L102.75 70.5ZM67.25 82 L67 82.75 L67.75 83.25 L68.25 82.25ZM38.25 79.75 L38 81 L38.5 82 L38.5 87.75 L39 88.5 L39.25 90.5 L40.25 90.25 L41.5 90.5 L42 90 L41.75 88.25 L42.75 87.25 L43 85 L42 84.75 L41.75 85.5 L42 86.5 L40.75 87.75 L39.75 87.5 L39 86.5 L39.25 80.5 L39 80ZM65 87.25 L64.75 86.5 L63.25 85 L61.75 84.25 L55.25 84.25 L54.75 83.25 L56 82.25 L56.5 81.25 L56.5 80.5 L55.75 80 L55.25 80.25 L55.25 81.5 L54.5 82.5 L51.75 84 L51.5 84.5 L51.75 85 L52.25 85.25 L61.25 85.25 L62.5 85.75 L63.75 87.25 L63.25 87.75 L48.25 87.75 L47 86.25 L47.5 85.5 L47.5 84.75 L46.75 84.5 L46.25 85 L46.25 88.25 L44.5 90 L44.5 90.75 L45.5 90.75 L47.25 88.5 L48.75 88.75 L63.75 88.75 L64.75 88.25ZM67.75 84.5 L67 85 L67 88.5 L65.25 90.25 L65.25 90.75 L66.75 90.5 L67.75 89.25 L68.25 85ZM117 70.25 L116 70.25 L115.75 70.75 L115.75 100.5 L115 102.75 L111.75 106 L110 106.25 L108.5 105.5 L106 102.75 L105.25 100 L105.25 75 L104.75 74.25 L103.75 74.5 L96.25 80.25 L98 82 L99.25 84.75 L99.5 95.75 L100 97.5 L104.25 103.75 L106.75 106.25 L106.5 107 L104.5 107.75 L102 110 L101 112 L100.5 115.5 L99.5 116.75 L96.75 117.5 L96 118.25 L96.25 119.25 L96.75 119.5 L119.5 119.5 L120.25 118.5 L120.25 113.75 L119.75 111.5 L118.75 109.75 L117.25 108.25 L114.5 107 L114.25 106.25 L116.5 104 L120.75 98 L121.5 96 L121.5 81.75 L122 79.5 L124.5 76.5 L124.5 76ZM10.75 102.5 L10.75 109.25 L11 111 L12.25 113.75 L14.25 116.5 L15.5 117.5 L17.75 118.75 L20 119.25 L23.75 119.5 L26 118.75 L27.75 116.75 L34.5 107 L38.5 109.5 L42.5 110.5 L46.5 110.5 L50 109 L53 110.5 L57 110.75 L57.75 111.5 L58 114 L59 116 L61.75 118.5 L65 119.5 L93.25 119.5 L94 118.75 L94 101.75 L93.75 100.5 L92.75 98.25 L90.75 96 L87 94 L81.5 93.75 L78.5 94.25 L76.25 95.25 L73.75 97 L64.5 106.5 L64 106.5 L63.5 106 L63.5 93.75 L63 93.25 L58 93.25 L57.75 93.5 L57.75 108 L57 108.75 L56.25 108.75 L54.5 108 L53 106.5 L52.5 105.25 L52.5 94 L52 93.25 L47 93.25 L46.5 94 L46.5 106.5 L46.25 107.25 L45.25 108.25 L43.75 108.5 L41.25 108 L39.75 107 L38 105.25 L36.75 102 L36.75 70.5 L36.5 70.25 L35 70.5 L28 76 L28 76.5 L30 78.5 L31 81 L31 108 L25.75 116 L24.75 117 L23.25 117.5 L19.75 117 L17.75 115 L16.75 112.25 L16.5 102.25 L16 102 L11.25 102ZM87.75 97.5 L88.25 99 L88 100 L88 115.5 L88.25 116.25 L87.25 117.5 L86.25 117.25 L69.75 117.5 L67.25 117 L65 115.5 L63.75 113.5 L63.5 111.25 L64 110.75 L66.75 110.5 L70.25 108.75 L83 96.25 L84 95.75 L85.25 95.75 L86.75 96.5ZM110 109.5 L111.5 109.75 L114 112.5 L114.25 116.5 L113.5 117.25 L106.5 117.25 L106 116.75 L107 112.5ZM47.25 113 L45.25 114.75 L45 117.25 L46.5 119 L48.5 119.5 L50.75 118.25 L51.5 116.75 L51.5 115.5 L51 114.5 L49.25 113ZM39 113 L37 114.75 L36.75 116.75 L37.25 118 L38 118.75 L39.5 119.5 L40.25 119.5 L42 118.75 L42.75 118 L43.25 115.75 L42.75 114.5 L41.5 113.25ZM58.5 121.75 L58 122.25 L58.25 123.25 L57.25 123.75 L57 124.5 L57.25 124.75 L58.5 124.5 L60.25 124.75 L60.5 124 L59.25 123.25 L59.5 122.25ZM92.25 123.5 L92 124.5 L93 124.75 L93.25 124.25 L93 123.75ZM87.25 124 L87.25 124.75 L90.5 124.75 L90.75 124.5 L90.5 123.75 L87.5 123.75ZM46 124 L46.25 124.75 L49.25 124.75 L49.5 124.5 L49.25 123.75 L46.25 123.75ZM67.25 122.5 L67 123 L67 129.75 L67.75 130 L68.25 129.5 L68.25 123.25 L67.75 122.5ZM76 122.5 L75.25 123.75 L75.5 124 L75.5 130.25 L74.75 131 L73.25 131 L72.5 130 L72.75 129.5 L72.5 127.75 L71.5 127.75 L71 128.25 L71.25 131.25 L72.5 132.25 L75.5 132.25 L76.25 132 L76.75 131.25 L76.75 122.75ZM65.5 123 L64.75 122.5 L64 123.25 L64 128.5 L63.25 129 L62.25 128.25 L62.25 126.5 L61.5 126 L61 126.5 L61 128.25 L60.5 128.75 L59.5 128.25 L59.25 126.25 L58.25 126.25 L57.75 128.75 L56.75 128.5 L56.5 126.25 L55.5 126.25 L55.25 128.25 L54.5 129 L53.5 128.25 L53.5 126.5 L52.25 126.25 L52 126.5 L52 130.5 L51 131.25 L51 132 L52.25 132.25 L53 131.75 L54.25 130 L64.5 130 L65.5 129.25ZM101.5 127.75 L100.5 126.5 L97.25 126 L97.25 125.5 L98.75 124.25 L99 123.5 L98.25 123 L95 126.25 L95 127.25 L95.25 127.5 L99.25 127.5 L100 128.25 L99.5 129 L93.5 128.75 L93 128 L92.75 126.25 L92 126.25 L91.75 128.5 L91 129 L89.75 128.5 L89.5 126.25 L88.5 126.25 L88.25 128.25 L86.75 129 L86 128.5 L86 126.5 L85.25 126 L84.75 126.5 L84.75 130.25 L83.25 131.5 L83.75 132.25 L84.75 132.25 L85.75 131.5 L86 130.5 L86.75 130 L100.75 130 L101.5 129.25ZM104 127.75 L104.25 129 L105.5 129.5 L132.25 129.5 L133 128.75 L133 126.75 L132.5 126.25 L104.75 126.25ZM11 126.75 L11 128.75 L11.75 129.5 L36.5 129.5 L36.75 129.25 L38.25 129.5 L39.25 129.25 L39.75 128.25 L39.5 126.5 L39 126.25 L11.5 126.25ZM80.25 127.25 L81 127.75 L81 128.5 L80.5 129 L79.5 128.5 L79.5 128ZM46.75 128 L47.25 127.25 L47.75 127.25 L48.5 128 L48.5 128.5 L47.25 129ZM79.5 126 L78.25 127 L78 128.5 L78.75 129.75 L80.5 130 L80.75 130.5 L80.25 131 L79 131 L78.25 131.75 L78.75 132.25 L81.25 132.25 L82.5 131 L82.5 126.75 L81.5 126ZM49.75 126.5 L48.75 126 L47 126 L46 126.5 L45.5 127.5 L45.5 128.75 L46.25 129.75 L48 130.25 L47.5 131 L44.5 131 L43.75 130 L44 128.75 L43.25 127.5 L42.75 128 L43 131.75 L43.75 132.25 L48.5 132.25 L49.75 131.5Z"/><g fill="none" stroke="#fff" stroke-width=".6" stroke-linejoin="round"><path pathLength="1" style="animation-delay:0.00s" d="M25.25 33.5 L20.25 40.25 L16 48 L15.75 49.25 L15.25 49.75 L14.75 51.75 L14 53 L14 54 L13 56.25 L13 57.25 L12 60.25 L11 66 L11 70 L10.75 70.25 L10.75 96.5 L11.25 97.25 L16 97.25 L16.75 96.25 L16.5 95.75 L16.5 70.5 L16.75 70.25 L17 64.75 L17.5 63.5 L17.75 61 L20 53.5 L20.5 53 L20.75 51.75 L23 47 L25.75 42.5 L29.75 37.25 L36 31 L41.25 27 L46.75 23.75 L53.75 20.75 L60 19 L68.75 17.75 L75 17.75 L82.75 18.75 L85.75 19.75 L87.75 20 L95 22.75 L101 26 L106 29.5 L109.75 32.75 L114.75 38 L118.75 43.5 L122 49.25 L122 50 L124 54 L124 54.75 L125 57 L125 58 L125.75 59.5 L126.25 63 L126.75 64.25 L127.25 69 L127.25 114.5 L126.75 116.25 L125.25 118.25 L125.25 119 L125.75 119.5 L126.5 119.5 L127.75 118.5 L131.75 112.75 L133 110 L133 68.5 L132.5 63.75 L131.75 61 L131.75 59.75 L129.75 52.75 L129 51.5 L127.75 47.75 L125.5 43.5 L121.75 37.5 L118.75 33.75 L111 26 L107 23 L101 19.25 L94 16 L93.25 16 L92 15.25 L89.5 14.75 L88 14 L86.75 14 L84.75 13.25 L80 12.75 L78.5 12.25 L75.25 12.25 L75 12 L65.5 12.25 L59.25 13.25 L52.75 15 L47.5 17 L41.5 20 L33.5 25.5 L29.5 29Z"/><path pathLength="1" style="animation-delay:0.17s" d="M71.25 24.25 L70 25.25 L69.75 26.5 L70.5 27.75 L72.25 28 L73.5 27 L73.75 26 L72.5 24.5Z"/><path pathLength="1" style="animation-delay:0.17s" d="M55 31 L53.5 32 L53.25 33.5 L54.25 34.75 L55.25 35 L56.5 34.5 L57 33.5 L57 32.5 L56.25 31.5Z"/><path pathLength="1" style="animation-delay:0.20s" d="M89 31.25 L87.5 31.25 L86.25 32.5 L86.25 33.5 L87.25 34.75 L88.25 35 L89.5 34.5 L90 33.5 L90 32.5Z"/><path pathLength="1" style="animation-delay:0.20s" d="M71.75 29.5 L71.25 29.5 L62.75 38 L62.75 38.75 L66.25 42.25 L66.75 42.25 L67 41.5 L66.75 39.5 L66 38.75 L66.25 37.75 L71 33 L71.75 32.75 L73.5 34 L76 33.75 L76 33.25Z"/><path pathLength="1" style="animation-delay:0.22s" d="M73 35.75 L73 38.5 L73.25 38.75 L74.75 38.75 L76.25 37.5 L83.25 37.5 L83.75 38 L83.75 39.25 L84.25 40.25 L85.25 41.25 L86 41.25 L86 35.5 L85.5 35 L73.5 35Z"/><path pathLength="1" style="animation-delay:0.22s" d="M80 38.75 L79.5 38.5 L77.5 38.75 L75 40.5 L71 40.25 L70.25 39.5 L70.5 36.25 L69.5 36 L68.25 37.25 L68 38 L68 44 L71.25 47.25 L72 47.25 L80 39.5Z"/><path pathLength="1" style="animation-delay:0.24s" d="M63.5 35 L57.25 35.25 L57 36.25 L57.25 37 L57 47.5 L57.5 48 L60.25 48.25 L61 47.25 L60.75 46.25 L59.5 45 L59.75 43.25 L59.5 38.5 L60.25 37.5 L61.5 37.5 L62.75 36.75 L63.5 35.75Z"/><path pathLength="1" style="animation-delay:0.26s" d="M70.5 43.25 L70.75 42 L72.5 41.75 L73.25 42.25 L73.25 42.75 L72 44 L71.25 44Z"/><path pathLength="1" style="animation-delay:0.27s" d="M61 41 L60.5 41.75 L60.75 43.5 L62.5 46 L62.5 50.25 L61.5 51 L58.5 50.75 L58 51 L58 51.75 L60.25 53.25 L66.25 53 L69 50.5 L69.5 49.25 L61.5 41Z"/><path pathLength="1" style="animation-delay:0.29s" d="M82.25 40.75 L79 44 L79 44.75 L81.5 44.75 L82.25 44 L83.25 44 L88.5 49.5 L87 51.5 L87 53.5 L88 53.75 L91.75 50 L91.75 49.25 L83.5 40.75Z"/><path pathLength="1" style="animation-delay:0.29s" d="M64.25 48 L64.75 48 L66 49 L66 50 L65.25 50.75 L64 50.5Z"/><path pathLength="1" style="animation-delay:0.31s" d="M78.25 48.25 L79.25 49 L79.25 50.5 L78.75 51 L78.25 51 L77.25 49.75 L77.25 49.25Z"/><path pathLength="1" style="animation-delay:0.32s" d="M94.25 47.75 L93.25 48.75 L93 50 L94.5 51.5 L95.5 51.5 L96.75 50.5 L96.75 48.75 L96.5 48.25 L95.5 47.75Z"/><path pathLength="1" style="animation-delay:0.34s" d="M47.75 47.75 L46.75 48.5 L46.25 49.5 L46.5 50.25 L47.5 51.25 L48.75 51.5 L50 50.25 L50 48.75 L49 47.75Z"/><path pathLength="1" style="animation-delay:0.35s" d="M77.75 45.75 L76.75 46.25 L73.75 49.5 L82 58 L82.75 58 L82.75 55.5 L80.75 53.25 L80.75 49.25 L81.25 48.25 L85 48.25 L85.25 47.75 L83.5 46Z"/><path pathLength="1" style="animation-delay:0.36s" d="M55.25 45.25 L51.75 49 L51.75 50 L59 57.5 L60.25 58.5 L60.75 58.5 L64 55.5 L64.25 54.5 L62.5 54.25 L60.5 55.25 L55 50 L54.75 49.5 L55.75 48.5 L56 47.75 L56 45.5Z"/><path pathLength="1" style="animation-delay:0.38s" d="M70.25 56.75 L70.25 56.25 L71.25 55.25 L72 55.25 L73 56 L72.5 57Z"/><path pathLength="1" style="animation-delay:0.39s" d="M85.75 51 L85 50.75 L82.25 51.25 L82.25 52.75 L83.25 53.25 L84 54.5 L83.75 61 L83 61.75 L81 62 L79.75 63.5 L80.25 64 L85.25 64 L86 63.5 L86 51.5Z"/><path pathLength="1" style="animation-delay:0.41s" d="M75.5 55.5 L72.25 52 L71.25 51.75 L63.5 59.5 L63.25 60.75 L65.25 60.75 L67.75 58.75 L72.5 58.75 L73 59.25 L73 63 L73.5 63.25 L74.5 62.5 L75.5 60.5 L75.25 59.25Z"/><path pathLength="1" style="animation-delay:0.41s" d="M57 58 L57.25 59.25 L57 63.25 L57.25 63.75 L58 64 L67.75 64 L68 63.75 L69.25 64 L70 63.75 L70.5 63 L70 60.25 L68.25 60.25 L67.25 61.75 L60.25 61.75 L59.75 61.25 L59.5 59.5 L58.75 58.5 L57.5 57.5Z"/><path pathLength="1" style="animation-delay:0.43s" d="M77.5 57 L76.5 57 L76 57.5 L76.5 59.25 L77.25 60.25 L77 61.5 L72 66.25 L71.25 66.25 L69.75 65 L67.25 65.25 L67.75 66.25 L71.5 69.75 L72.25 69.5 L80.5 61.25 L80.75 60.5Z"/><path pathLength="1" style="animation-delay:0.43s" d="M88.25 64 L87 64.5 L86.25 65.5 L86.5 67 L88 68 L89.5 67.5 L90 66.75 L89.75 65Z"/><path pathLength="1" style="animation-delay:0.46s" d="M55 64 L54 64.5 L53.25 65.5 L53.25 66.75 L54.25 67.75 L55.25 68 L56.75 67.25 L57 65.5 L56.25 64.5Z"/><path pathLength="1" style="animation-delay:0.46s" d="M71.25 71 L70 72 L69.75 73.25 L70.5 74.5 L72.25 74.75 L73.25 74 L73.75 72.75 L72.5 71.25Z"/><path pathLength="1" style="animation-delay:0.48s" d="M102.25 70 L98.25 70.25 L97.25 71 L97 76 L95.5 77.5 L96 78.25 L96.75 78 L102.75 73.5 L102.75 72.75 L102 72.5 L99.5 74.5 L99 74.25 L99 73.75 L101.25 71.75 L102 71.75 L102.75 70.5Z"/><path pathLength="1" style="animation-delay:0.49s" d="M67.25 82 L67 82.75 L67.75 83.25 L68.25 82.25Z"/><path pathLength="1" style="animation-delay:0.50s" d="M38.25 79.75 L38 81 L38.5 82 L38.5 87.75 L39 88.5 L39.25 90.5 L40.25 90.25 L41.5 90.5 L42 90 L41.75 88.25 L42.75 87.25 L43 85 L42 84.75 L41.75 85.5 L42 86.5 L40.75 87.75 L39.75 87.5 L39 86.5 L39.25 80.5 L39 80Z"/><path pathLength="1" style="animation-delay:0.52s" d="M65 87.25 L64.75 86.5 L63.25 85 L61.75 84.25 L55.25 84.25 L54.75 83.25 L56 82.25 L56.5 81.25 L56.5 80.5 L55.75 80 L55.25 80.25 L55.25 81.5 L54.5 82.5 L51.75 84 L51.5 84.5 L51.75 85 L52.25 85.25 L61.25 85.25 L62.5 85.75 L63.75 87.25 L63.25 87.75 L48.25 87.75 L47 86.25 L47.5 85.5 L47.5 84.75 L46.75 84.5 L46.25 85 L46.25 88.25 L44.5 90 L44.5 90.75 L45.5 90.75 L47.25 88.5 L48.75 88.75 L63.75 88.75 L64.75 88.25Z"/><path pathLength="1" style="animation-delay:0.53s" d="M67.75 84.5 L67 85 L67 88.5 L65.25 90.25 L65.25 90.75 L66.75 90.5 L67.75 89.25 L68.25 85Z"/><path pathLength="1" style="animation-delay:0.55s" d="M117 70.25 L116 70.25 L115.75 70.75 L115.75 100.5 L115 102.75 L111.75 106 L110 106.25 L108.5 105.5 L106 102.75 L105.25 100 L105.25 75 L104.75 74.25 L103.75 74.5 L96.25 80.25 L98 82 L99.25 84.75 L99.5 95.75 L100 97.5 L104.25 103.75 L106.75 106.25 L106.5 107 L104.5 107.75 L102 110 L101 112 L100.5 115.5 L99.5 116.75 L96.75 117.5 L96 118.25 L96.25 119.25 L96.75 119.5 L119.5 119.5 L120.25 118.5 L120.25 113.75 L119.75 111.5 L118.75 109.75 L117.25 108.25 L114.5 107 L114.25 106.25 L116.5 104 L120.75 98 L121.5 96 L121.5 81.75 L122 79.5 L124.5 76.5 L124.5 76Z"/><path pathLength="1" style="animation-delay:0.55s" d="M10.75 102.5 L10.75 109.25 L11 111 L12.25 113.75 L14.25 116.5 L15.5 117.5 L17.75 118.75 L20 119.25 L23.75 119.5 L26 118.75 L27.75 116.75 L34.5 107 L38.5 109.5 L42.5 110.5 L46.5 110.5 L50 109 L53 110.5 L57 110.75 L57.75 111.5 L58 114 L59 116 L61.75 118.5 L65 119.5 L93.25 119.5 L94 118.75 L94 101.75 L93.75 100.5 L92.75 98.25 L90.75 96 L87 94 L81.5 93.75 L78.5 94.25 L76.25 95.25 L73.75 97 L64.5 106.5 L64 106.5 L63.5 106 L63.5 93.75 L63 93.25 L58 93.25 L57.75 93.5 L57.75 108 L57 108.75 L56.25 108.75 L54.5 108 L53 106.5 L52.5 105.25 L52.5 94 L52 93.25 L47 93.25 L46.5 94 L46.5 106.5 L46.25 107.25 L45.25 108.25 L43.75 108.5 L41.25 108 L39.75 107 L38 105.25 L36.75 102 L36.75 70.5 L36.5 70.25 L35 70.5 L28 76 L28 76.5 L30 78.5 L31 81 L31 108 L25.75 116 L24.75 117 L23.25 117.5 L19.75 117 L17.75 115 L16.75 112.25 L16.5 102.25 L16 102 L11.25 102Z"/><path pathLength="1" style="animation-delay:0.57s" d="M87.75 97.5 L88.25 99 L88 100 L88 115.5 L88.25 116.25 L87.25 117.5 L86.25 117.25 L69.75 117.5 L67.25 117 L65 115.5 L63.75 113.5 L63.5 111.25 L64 110.75 L66.75 110.5 L70.25 108.75 L83 96.25 L84 95.75 L85.25 95.75 L86.75 96.5Z"/><path pathLength="1" style="animation-delay:0.58s" d="M110 109.5 L111.5 109.75 L114 112.5 L114.25 116.5 L113.5 117.25 L106.5 117.25 L106 116.75 L107 112.5Z"/><path pathLength="1" style="animation-delay:0.60s" d="M47.25 113 L45.25 114.75 L45 117.25 L46.5 119 L48.5 119.5 L50.75 118.25 L51.5 116.75 L51.5 115.5 L51 114.5 L49.25 113Z"/><path pathLength="1" style="animation-delay:0.61s" d="M39 113 L37 114.75 L36.75 116.75 L37.25 118 L38 118.75 L39.5 119.5 L40.25 119.5 L42 118.75 L42.75 118 L43.25 115.75 L42.75 114.5 L41.5 113.25Z"/><path pathLength="1" style="animation-delay:0.62s" d="M58.5 121.75 L58 122.25 L58.25 123.25 L57.25 123.75 L57 124.5 L57.25 124.75 L58.5 124.5 L60.25 124.75 L60.5 124 L59.25 123.25 L59.5 122.25Z"/><path pathLength="1" style="animation-delay:0.64s" d="M92.25 123.5 L92 124.5 L93 124.75 L93.25 124.25 L93 123.75Z"/><path pathLength="1" style="animation-delay:0.65s" d="M87.25 124 L87.25 124.75 L90.5 124.75 L90.75 124.5 L90.5 123.75 L87.5 123.75Z"/><path pathLength="1" style="animation-delay:0.67s" d="M46 124 L46.25 124.75 L49.25 124.75 L49.5 124.5 L49.25 123.75 L46.25 123.75Z"/><path pathLength="1" style="animation-delay:0.68s" d="M67.25 122.5 L67 123 L67 129.75 L67.75 130 L68.25 129.5 L68.25 123.25 L67.75 122.5Z"/><path pathLength="1" style="animation-delay:0.69s" d="M76 122.5 L75.25 123.75 L75.5 124 L75.5 130.25 L74.75 131 L73.25 131 L72.5 130 L72.75 129.5 L72.5 127.75 L71.5 127.75 L71 128.25 L71.25 131.25 L72.5 132.25 L75.5 132.25 L76.25 132 L76.75 131.25 L76.75 122.75Z"/><path pathLength="1" style="animation-delay:0.70s" d="M65.5 123 L64.75 122.5 L64 123.25 L64 128.5 L63.25 129 L62.25 128.25 L62.25 126.5 L61.5 126 L61 126.5 L61 128.25 L60.5 128.75 L59.5 128.25 L59.25 126.25 L58.25 126.25 L57.75 128.75 L56.75 128.5 L56.5 126.25 L55.5 126.25 L55.25 128.25 L54.5 129 L53.5 128.25 L53.5 126.5 L52.25 126.25 L52 126.5 L52 130.5 L51 131.25 L51 132 L52.25 132.25 L53 131.75 L54.25 130 L64.5 130 L65.5 129.25Z"/><path pathLength="1" style="animation-delay:0.72s" d="M101.5 127.75 L100.5 126.5 L97.25 126 L97.25 125.5 L98.75 124.25 L99 123.5 L98.25 123 L95 126.25 L95 127.25 L95.25 127.5 L99.25 127.5 L100 128.25 L99.5 129 L93.5 128.75 L93 128 L92.75 126.25 L92 126.25 L91.75 128.5 L91 129 L89.75 128.5 L89.5 126.25 L88.5 126.25 L88.25 128.25 L86.75 129 L86 128.5 L86 126.5 L85.25 126 L84.75 126.5 L84.75 130.25 L83.25 131.5 L83.75 132.25 L84.75 132.25 L85.75 131.5 L86 130.5 L86.75 130 L100.75 130 L101.5 129.25Z"/><path pathLength="1" style="animation-delay:0.73s" d="M104 127.75 L104.25 129 L105.5 129.5 L132.25 129.5 L133 128.75 L133 126.75 L132.5 126.25 L104.75 126.25Z"/><path pathLength="1" style="animation-delay:0.74s" d="M11 126.75 L11 128.75 L11.75 129.5 L36.5 129.5 L36.75 129.25 L38.25 129.5 L39.25 129.25 L39.75 128.25 L39.5 126.5 L39 126.25 L11.5 126.25Z"/><path pathLength="1" style="animation-delay:0.76s" d="M80.25 127.25 L81 127.75 L81 128.5 L80.5 129 L79.5 128.5 L79.5 128Z"/><path pathLength="1" style="animation-delay:0.77s" d="M46.75 128 L47.25 127.25 L47.75 127.25 L48.5 128 L48.5 128.5 L47.25 129Z"/><path pathLength="1" style="animation-delay:0.79s" d="M79.5 126 L78.25 127 L78 128.5 L78.75 129.75 L80.5 130 L80.75 130.5 L80.25 131 L79 131 L78.25 131.75 L78.75 132.25 L81.25 132.25 L82.5 131 L82.5 126.75 L81.5 126Z"/><path pathLength="1" style="animation-delay:0.80s" d="M49.75 126.5 L48.75 126 L47 126 L46 126.5 L45.5 127.5 L45.5 128.75 L46.25 129.75 L48 130.25 L47.5 131 L44.5 131 L43.75 130 L44 128.75 L43.25 127.5 L42.75 128 L43 131.75 L43.75 132.25 L48.5 132.25 L49.75 131.5Z"/></g></svg><div style="font-size:24px;font-weight:800">كنترول الفروع</div><div id="p1-br-sub" style="display:inline-block;margin-top:6px;padding:3px 14px;border-radius:999px;background:#7B4FB0;font-size:13px;font-weight:700">فرع الشرق</div><div style="opacity:.8;font-size:13px;margin-top:4px">لوحة متابعة المنتجات · الجرد المباشر</div></div>' +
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
    const logo = g.querySelector('.p1-logo'); logo.replaceWith(logo.cloneNode(true)); drawnAt = Date.now() + 1600;   // يترسم من الأول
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

// ===== الـ 7 تطويرات الشكلية وتجربة الاستخدام (مبنية مباشرة على متغيرات الفروع الأصلية) =====
(function initBranchUX(){
  const BR_META = {
    sharq:  { name: 'فرع الشرق',   short: 'الشرق',   color: '#7B4FB0', bg: '#efe8fa' },
    zahraa: { name: 'فرع الزهراء', short: 'الزهراء', color: '#0f8a7e', bg: '#e0f5f3' }
  };
  const info = () => BR_META[BR] || BR_META.sharq;

  // 7. Toast Notifications بدل alert()
  let toastBox = null;
  const origShowToast = window.showToast;
  window.showToast = function(msg, type){
    if (typeof origShowToast === 'function' && !type) {
      try { origShowToast(msg); } catch(e){}
    }
    if (!toastBox) {
      toastBox = document.createElement('div');
      toastBox.id = 'kf-toast-box';
      toastBox.style.cssText = 'position:fixed;top:14px;left:50%;transform:translateX(-50%);z-index:100001;display:grid;gap:8px;width:min(92vw,420px);pointer-events:none;direction:rtl';
      document.body.appendChild(toastBox);
    }
    const t = document.createElement('div');
    const bg = type === 'err' ? '#b3261e' : type === 'warn' ? '#b26a00' : '#2e1650';
    t.textContent = msg;
    t.style.cssText = 'background:'+bg+';color:#fff;padding:11px 16px;border-radius:12px;font:700 13px Cairo,Tahoma,sans-serif;text-align:center;box-shadow:0 10px 28px rgba(0,0,0,.28);opacity:0;transform:translateY(-10px);transition:all .25s ease';
    toastBox.appendChild(t);
    requestAnimationFrame(()=>{ t.style.opacity='1'; t.style.transform='none'; });
    setTimeout(()=>{ t.style.opacity='0'; t.style.transform='translateY(-8px)'; setTimeout(()=>t.remove(),260); }, 2800);
  };

  function switchBr(nextBr){
    if (!BR_META[nextBr] || nextBr === BR) return;
    rawSet.call(window.localStorage, 'p1_branch', nextBr);
    window.showToast('جاري التحويل إلى ' + BR_META[nextBr].name + '...');
    setTimeout(()=>location.reload(), 220);
  }

  // 1 & 3. عنوان "كنترول الفروع" + بادج ملون باسم الفرع المفتوح
  function applyBrandBadge(){
    const bi = info();
    const sub = document.getElementById('p1-br-sub');
    if (sub) { sub.textContent = bi.name; sub.style.background = bi.color; }
    document.querySelectorAll('h1, .brand-txt > span').forEach(el => {
      if (el.dataset.kfDone) return;
      if (/كنترول (الشرق|الزهراء)/.test(el.textContent)) {
        el.dataset.kfDone = '1';
        el.textContent = el.textContent.replace(/كنترول (الشرق|الزهراء)/, 'كنترول الفروع');
        const badge = document.createElement('div');
        badge.className = 'kf-br-badge';
        badge.textContent = bi.name;
        badge.style.cssText = 'display:inline-flex;align-items:center;gap:5px;margin-top:4px;padding:2px 12px;border-radius:999px;background:'+bi.color+';color:#fff;font:700 12px Cairo,Tahoma,sans-serif;width:fit-content';
        if (el.parentNode) el.parentNode.insertBefore(badge, el.nextSibling);
      }
    });
  }

  // 2. قائمة تبديل سريعة بين الفروع للأدمن في الهيدر
  function injectBranchSwitcher(){
    if (!S || S.role !== 'admin' || document.getElementById('kf-br-bar')) return;
    const bar = document.createElement('div');
    bar.id = 'kf-br-bar';
    bar.style.cssText = 'position:fixed;top:calc(10px + env(safe-area-inset-top,0px));left:12px;z-index:9990;display:flex;align-items:center;gap:5px;background:rgba(46,22,80,.92);backdrop-filter:blur(8px);padding:4px 7px;border-radius:999px;box-shadow:0 6px 18px rgba(0,0,0,.22);direction:rtl';
    Object.entries(BR_META).forEach(([id, bi]) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = bi.short;
      const act = id === BR;
      b.style.cssText = 'border:0;border-radius:999px;padding:5px 12px;font:700 12px Cairo,Tahoma,sans-serif;cursor:pointer;background:'+(act?bi.color:'transparent')+';color:'+(act?'#fff':'rgba(255,255,255,.78)');
      b.onclick = () => switchBr(id);
      bar.appendChild(b);
    });
    document.body.appendChild(bar);
  }

  // 5. كارت مقارنة سريعة بين الفروع للأدمن في index.html
  function injectCompareCard(){
    if (PAGE !== 'index' || !S || S.role !== 'admin' || document.getElementById('kf-compare-card')) return;
    const main = document.querySelector('main');
    if (!main) return;
    const card = document.createElement('section');
    card.id = 'kf-compare-card';
    card.style.cssText = 'margin:0 0 14px;padding:14px;border-radius:16px;background:var(--card,#fff);border:1px solid var(--ln,#e6dbf3);box-shadow:0 6px 20px rgba(75,42,123,.10);direction:rtl;font-family:Cairo,Tahoma,sans-serif';
    card.innerHTML = '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px"><b style="color:var(--p,#4B2A7B);font-size:15px">📊 مقارنة سريعة بين الفروع</b><span style="font-size:12px;color:var(--mu,#6E5C8A)">اضغط على أي فرع للانتقال</span></div>' +
      '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:10px">' +
      Object.entries(BR_META).map(([id, bi]) =>
        '<button type="button" data-kf-go="'+id+'" style="text-align:right;border:2px solid '+(id===BR?bi.color:'transparent')+';border-radius:12px;padding:12px;background:'+bi.bg+';color:#1f1631;cursor:pointer;font-family:inherit">' +
        '<div style="display:flex;justify-content:space-between;align-items:center"><b>'+bi.name+'</b><span style="font-size:11px;padding:2px 8px;border-radius:999px;background:'+bi.color+';color:#fff">'+(id===BR?'مفتوح الآن':'فتح')+'</span></div>' +
        '<div style="font-size:12px;margin-top:6px;opacity:.85">متصل بقاعدة بيانات الفرع ✓</div>' +
        '</button>'
      ).join('') + '</div>';
    card.querySelectorAll('[data-kf-go]').forEach(b => b.onclick = () => switchBr(b.dataset.kfGo));
    if (main.firstChild) main.insertBefore(card, main.firstChild); else main.appendChild(card);
  }

  // 4 & 6. شريط تنقل سفلي ثابت للموبايل + بحث فوري وفلتر "هينتهي اليوم" في live.html
  function injectLiveBottomBar(){
    if (PAGE !== 'live' || document.getElementById('kf-live-bar')) return;
    const bar = document.createElement('div');
    bar.id = 'kf-live-bar';
    bar.style.cssText = 'position:fixed;bottom:0;left:0;right:0;z-index:9985;background:var(--card,#fff);border-top:1px solid var(--bd,#e5dcf5);padding:8px 10px calc(8px + env(safe-area-inset-bottom,0px));display:flex;gap:6px;align-items:center;direction:rtl;box-shadow:0 -4px 16px rgba(0,0,0,.08);font-family:Cairo,Tahoma,sans-serif';
    const inp = document.createElement('input');
    inp.placeholder = '🔍 ابحث عن صنف...';
    inp.style.cssText = 'flex:1;min-width:110px;padding:8px 12px;border-radius:999px;border:1px solid var(--bd,#d9cdee);background:var(--bg,#f7f4fc);color:var(--tx,#2a1a45);font:600 13px Cairo,Tahoma,sans-serif';
    inp.oninput = () => {
      const mainQ = document.getElementById('q');
      if (mainQ) { mainQ.value = inp.value; mainQ.dispatchEvent(new Event('input', {bubbles:true})); }
    };
    const mkBtn = (label, color, onClick) => {
      const b = document.createElement('button');
      b.type = 'button'; b.textContent = label;
      b.style.cssText = 'border:0;border-radius:999px;padding:8px 10px;font:700 11px Cairo,Tahoma,sans-serif;background:'+color+';color:#fff;white-space:nowrap;cursor:pointer';
      b.onclick = onClick; return b;
    };
    let onlyToday = false;
    const btnToday = mkBtn('هينتهي اليوم', '#D32F2F', () => {
      onlyToday = !onlyToday;
      const chip = document.querySelector('#flt-chips [data-f="'+(onlyToday?'exp_today':'all')+'"]');
      if (chip) chip.click();
      window.showToast(onlyToday ? 'فلتر: هينتهي اليوم فقط' : 'عرض جميع الأصناف');
    });
    const btnTop = mkBtn('أعلى', '#4B2A7B', () => window.scrollTo({top:0, behavior:'smooth'}));
    bar.append(inp, btnToday, btnTop);
    document.body.appendChild(bar);
    document.body.style.paddingBottom = '74px';
  }

  function runAll(){
    applyBrandBadge();
    injectBranchSwitcher();
    injectCompareCard();
    injectLiveBottomBar();
  }
  const obs = new MutationObserver(() => {
    if (document.documentElement.classList.contains('p1-ready')) runAll();
  });
  obs.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
  if (document.documentElement.classList.contains('p1-ready')) setTimeout(runAll, 200);
})();

})();