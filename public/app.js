(() => {
const $ = s => document.querySelector(s);
function h(tag, attrs, ...kids){
  const el = document.createElement(tag);
  if (attrs) for (const [k,v] of Object.entries(attrs)){
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat()){ if (k == null || k === false) continue; el.append(k.nodeType ? k : document.createTextNode(String(k))); }
  return el;
}

/* ---------- API ---------- */
class ApiError extends Error {}
async function api(method, url, body){
  const opts = { method, headers:{} };
  if (body instanceof FormData) opts.body = body;
  else if (body !== undefined){ opts.headers['Content-Type']='application/json'; opts.body=JSON.stringify(body); }
  let res;
  try { res = await fetch(url, opts); } catch(e){ throw new ApiError('Cannot reach the server. Check your connection.'); }
  const data = await res.json().catch(()=>({}));
  if (!res.ok) throw new ApiError(data.error || 'Something went wrong. Try again.');
  return data;
}
const photoUrl = name => '/uploads/' + encodeURIComponent(name);

/* ---------- dates ---------- */
const pad = n => String(n).padStart(2,'0');
const isoLocal = d => d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());
let TODAY = isoLocal(new Date());
const addDays = (iso, n) => { const [y,m,d] = iso.split('-').map(Number); const t = new Date(Date.UTC(y,m-1,d+n)); return t.getUTCFullYear()+'-'+pad(t.getUTCMonth()+1)+'-'+pad(t.getUTCDate()); };
const MON = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const fmt = iso => { if(!iso) return '—'; const [y,m,d]=iso.split('-'); return `${d} ${MON[+m-1]} ${y}`; };
const fmtShort = iso => { const [,m,d]=iso.split('-'); return `${d} ${MON[+m-1]}`; };
const validIso = s => /^\d{4}-\d{2}-\d{2}$/.test(s||'');
const INTERVAL = 15;
$('#today').textContent = 'Today · ' + fmt(TODAY) + ' · monitoring every ' + INTERVAL + ' days';

function schedule(site){
  if (!validIso(site.startDate) || !validIso(site.endDate)) return [];
  const out = []; let d = addDays(site.startDate, INTERVAL), guard = 0;
  while (d <= site.endDate && guard++ < 60){ out.push(d); d = addDays(d, INTERVAL); }
  return out;
}
function checkState(site, date){
  const m = site.monitoring && site.monitoring[date];
  if (m && m.photo) return {state:'ok', photo:m.photo, at:m.at};
  if (date < TODAY) return {state:'bad'};
  if (date <= addDays(TODAY,7)) return {state:'warn'};
  return {state:'up'};
}
function siteSummary(s){
  const sch = schedule(s).map(d => ({date:d, ...checkState(s,d)}));
  return { execOk: !!s.execPhoto, checks: sch,
    missed: sch.filter(c=>c.state==='bad').length,
    due: sch.filter(c=>c.state==='warn').length,
    got: sch.filter(c=>c.state==='ok').length };
}

/* ---------- state ---------- */
const S = { employees:[], campaigns:[], sites:[], loaded:false, sel:null, filter:'all' };
try { const v = localStorage.getItem('cet.sel'); S.sel = v==='all' ? 'all' : (v ? Number(v) : null); S.filter = localStorage.getItem('cet.filter') || 'all'; } catch(e){}

let lastJson = '';
async function refresh(){
  try{
    const data = await api('GET','/api/state');
    TODAY = isoLocal(new Date());
    const j = JSON.stringify([data.employees,data.campaigns,data.sites]);
    S.loaded = true;
    if (j === lastJson) return;
    lastJson = j;
    S.employees = data.employees; S.campaigns = data.campaigns; S.sites = data.sites;
    if (S.sel == null && S.employees.length) S.sel = sortedEmps()[0].id;
    if (!document.querySelector('.overlay')) render(); else pendingRender = true;
  }catch(e){
    if (!S.loaded) $('#main').replaceChildren(h('div',{class:'empty'},h('b',null,'Cannot reach the server'),h('span',null,'Retrying every few seconds…')));
  }
}
let pendingRender = false;
async function mutate(fn, okMsg){
  try { const r = await fn(); await refresh(); if (okMsg) toast(okMsg); return r; }
  catch(e){ toast(e.message || 'Something went wrong.'); throw e; }
}

let toastT;
function toast(msg, action){
  document.querySelectorAll('.toast').forEach(t=>t.remove());
  const t=h('div',{class:'toast',role:'status'},h('span',null,msg), action? h('button',{onclick:()=>{t.remove();action.fn();}},action.label):null);
  document.body.append(t); clearTimeout(toastT); toastT=setTimeout(()=>t.remove(), action?9000:3200);
}

/* ---------- render ---------- */
function initials(n){ return (n||'?').trim().split(/\s+/).slice(0,2).map(w=>w[0]).join('').toUpperCase(); }
function empStats(empId){
  const sites = S.sites.filter(s => empId==null || s.employeeId===empId);
  let execNot=0, missed=0, due=0, got=0, execOk=0;
  for (const s of sites){ const x=siteSummary(s); if(x.execOk) execOk++; else execNot++; missed+=x.missed; due+=x.due; got+=x.got; }
  return {sites:sites.length, execNot, execOk, missed, due, got, camps:S.campaigns.filter(c=>empId==null||c.employeeId===empId).length};
}
function sortedEmps(){ return [...S.employees].sort((a,b)=>(a.order??99)-(b.order??99) || (a.name||'').localeCompare(b.name||'')); }

function renderStats(){
  const st = empStats(S.sel==='all'?null:S.sel);
  $('#stats').replaceChildren(
    h('span',{class:'stat'},h('b',null,st.camps),'campaigns'),
    h('span',{class:'stat'},h('b',null,st.sites),'sites'),
    h('span',{class:'stat ok'},h('b',null,st.execOk),'execution received'),
    h('span',{class:'stat'+(st.execNot?' bad':'')},h('b',null,st.execNot),'execution not received'),
    h('span',{class:'stat'+(st.missed?' bad':'')},h('b',null,st.missed),'monitoring not received'),
    h('span',{class:'stat'+(st.due?' warn':'')},h('b',null,st.due),'due in 7 days'));
}

function renderRail(){
  const all = empStats(null);
  const items = [h('h2',null,'Employees'),
    h('button',{class:'emp','aria-current':String(S.sel==='all'),onclick:()=>select('all')},
      h('span',{class:'av'},'All'), h('span',{class:'nm'},h('span',null,'All employees'),h('small',null,`${all.sites} sites`)),
      (all.execNot+all.missed)? h('span',{class:'flag',title:'Photos not received'},all.execNot+all.missed):null)];
  for (const e of sortedEmps()){
    const st = empStats(e.id);
    items.push(h('button',{class:'emp','aria-current':String(S.sel===e.id),onclick:()=>select(e.id)},
      h('span',{class:'av'},initials(e.name)),
      h('span',{class:'nm'},h('span',null,e.name||'Unnamed'),h('small',null,`${st.camps} campaigns · ${st.sites} sites`)),
      (st.execNot+st.missed)? h('span',{class:'flag',title:'Photos not received'},st.execNot+st.missed):null));
  }
  items.push(h('div',{class:'railfoot'},h('button',{class:'link',onclick:()=>employeeForm()},'+ Add employee')));
  $('#rail').replaceChildren(...items);
}

function select(id){ S.sel=id; try{localStorage.setItem('cet.sel',String(id));}catch(e){} render(); }
function setFilter(f){ S.filter=f; try{localStorage.setItem('cet.filter',f);}catch(e){} render(); }

function siteMatches(s){
  if (S.filter==='all') return true;
  const x = siteSummary(s);
  if (S.filter==='issues') return !x.execOk || x.missed>0;
  if (S.filter==='due') return x.due>0;
  return true;
}

function renderMain(){
  const main = $('#main');
  if (!S.loaded) return;
  if (!S.employees.length){
    main.replaceChildren(h('div',{class:'empty'},h('b',null,'No employees yet'),h('span',null,'Add your team members, then give each one their campaigns and sites.'),
      h('button',{class:'btn primary',onclick:()=>employeeForm()},'Add employee'))); return;
  }
  if (S.sel!=='all' && !S.employees.find(e=>e.id===S.sel)) S.sel = sortedEmps()[0].id;
  const emps = S.sel==='all' ? sortedEmps() : S.employees.filter(e=>e.id===S.sel);
  const emp = S.sel==='all'?null:emps[0];

  const toolbar = h('div',{class:'toolbar'},
    h('h2',null, emp? [h('span',{class:'av'},initials(emp.name)), emp.name||'Unnamed',
      h('button',{class:'btn ghost sm',onclick:()=>employeeForm(emp)},'Rename')] : 'All employees'),
    h('div',{style:'display:flex;gap:8px;flex-wrap:wrap;align-items:center'},
      h('div',{class:'seg',role:'group','aria-label':'Filter sites'},
        ...[['all','All sites'],['issues','Not received'],['due','Due soon']].map(([k,l])=>h('button',{'aria-pressed':String(S.filter===k),onclick:()=>setFilter(k)},l))),
      h('button',{class:'btn primary',onclick:()=>campaignForm(null, emp?emp.id:null)},'+ New campaign')));

  const blocks = [toolbar];
  for (const e of emps){
    const camps = S.campaigns.filter(c=>c.employeeId===e.id).sort((a,b)=>(a.createdAt||0)-(b.createdAt||0));
    const group = h('section',{class:'empgroup'});
    if (S.sel==='all') group.append(h('h3',null,h('span',{class:'av'},initials(e.name)),e.name||'Unnamed'));
    if (!camps.length){
      group.append(h('div',{class:'empty'},h('b',null,'No campaigns assigned'),h('span',null,'Create a campaign for '+(e.name||'this employee')+', then add the sites it runs on.'),
        h('button',{class:'btn',onclick:()=>campaignForm(null,e.id)},'+ New campaign')));
    }
    for (const c of camps) group.append(renderCampaign(c));
    blocks.push(group);
  }
  main.replaceChildren(...blocks);
}

function renderCampaign(c){
  const sites = S.sites.filter(s=>s.campaignId===c.id).sort((a,b)=>(a.startDate||'').localeCompare(b.startDate||'') || (a.name||'').localeCompare(b.name||''));
  const shown = sites.filter(siteMatches);
  const execOk = sites.filter(s=>s.execPhoto).length;
  const box = h('article',{class:'camp'},
    h('div',{class:'camphead'},
      h('div',null,h('h4',null,c.name||'Untitled campaign'),
        h('div',{class:'meta'}, c.client?h('span',null,'Client: '+c.client):null, h('span',null,`${sites.length} sites`),
          h('span',null,`Execution ${execOk}/${sites.length} received`))),
      h('div',{class:'acts'},
        h('button',{class:'btn sm',onclick:()=>siteForm(null,c)},'+ Add site'),
        h('button',{class:'btn ghost sm',onclick:()=>campaignForm(c)},'Edit'),
        dangerBtn('Delete', ()=>mutate(()=>api('DELETE','/api/campaigns/'+c.id),'Campaign deleted')))));
  if (!sites.length){
    box.append(h('div',{style:'padding:18px 16px',class:'none'},'No sites yet. ', h('button',{class:'link',onclick:()=>siteForm(null,c)},'Add the first site')));
    return box;
  }
  box.append(h('div',{class:'cols'},h('div',null,'Site'),h('div',null,'Dates'),h('div',null,'Execution proof'),h('div',null,'Monitoring (every 15 days)'),h('div',null,'')));
  if (!shown.length) box.append(h('div',{style:'padding:14px 16px',class:'none'},'No sites match this filter.'));
  for (const s of shown) box.append(renderSite(s,c));
  const rs = rounds(sites).filter(r => r.got>0 || r.earliest<=TODAY);
  box.append(h('div',{class:'reports'}, h('span',{class:'rl'},'PPT reports'),
    h('button',{class:'rbtn'+(execOk===sites.length?' ready':''),disabled:!execOk,title:execOk?'Download execution photo report':'No execution photos uploaded yet',onclick:()=>genReport(c,0)},
      'Execution', h('small',null,`${execOk}/${sites.length}`)),
    rs.map(r => h('button',{class:'rbtn'+(r.got===r.total?' ready':''),disabled:!r.got,title:r.got?'Download monitoring visit report':'No photos for this visit yet',onclick:()=>genReport(c,r.k)},
      `Visit ${r.k} · ${fmtShort(r.earliest)}${r.dates.size>1?'+':''}`, h('small',null,`${r.got}/${r.total}`)))));
  return box;
}

function renderSite(s,c){
  const x = siteSummary(s);
  const exec = s.execPhoto
    ? h('div',{class:'exec'},
        h('button',{class:'thumb',title:'View execution photo',onclick:()=>lightbox(s,'exec')},h('img',{src:photoUrl(s.execPhoto),alt:'Execution photo, '+(s.name||'site'),loading:'lazy'})),
        h('div',{class:'execinfo'},h('span',{class:'pill ok'},'Received'),
          s.execAt?h('small',null,'Uploaded '+fmt(isoLocal(new Date(s.execAt)))):null))
    : h('div',{class:'execinfo'},h('span',{class:'pill bad'},'Not Received'),
        h('button',{class:'btn sm',onclick:()=>pickAndUpload(s,'exec')},'Upload photo'));

  const checks = x.checks.length
    ? h('div',{class:'checks'}, x.checks.map(ch => {
        const label = {ok:'Received',bad:'Not Received',warn:ch.date===TODAY?'Due today':'Due soon',up:'Upcoming'}[ch.state];
        const mini = ch.state==='ok' ? h('span',{class:'mini'},h('img',{src:photoUrl(ch.photo),alt:'',loading:'lazy'})) : h('span',{class:'mini'},ch.state==='bad'?'!':ch.state==='warn'?'↑':'·');
        const act = ch.state==='ok' ? ()=>lightbox(s,ch.date) : ()=>pickAndUpload(s,ch.date);
        return h('button',{class:'chk '+ch.state,title:ch.state==='ok'?'View photo':'Upload monitoring photo',onclick:act},
          mini, h('span',{class:'txt'},h('b',null,fmtShort(ch.date)),h('i',null,label)));
      }))
    : h('span',{class:'none'}, validIso(s.startDate)&&validIso(s.endDate) ? 'Campaign shorter than 15 days, no monitoring visit' : 'Add start and end dates to schedule monitoring');

  return h('div',{class:'site'},
    h('div',null,h('div',{class:'sname'},s.name||'Unnamed site'),s.location?h('div',{class:'sloc'},s.location):null),
    h('div',{class:'dates'},h('div',{class:'lbl'},'Dates'),h('div',null,h('span',null,'Start '),h('b',{class:'mono'},fmt(s.startDate))),h('div',null,h('span',null,'End '),h('b',{class:'mono'},fmt(s.endDate)))),
    h('div',null,h('div',{class:'lbl'},'Execution proof'),exec),
    h('div',{class:'c-mon'},h('div',{class:'lbl'},'Monitoring (every 15 days)'),checks),
    h('div',{class:'c-act sacts'},
      h('button',{class:'btn ghost sm',onclick:()=>siteForm(s,c)},'Edit'),
      dangerBtn('Delete', ()=>mutate(()=>api('DELETE','/api/sites/'+s.id),'Site deleted'))));
}

function dangerBtn(label, fn){
  let armed=false, t;
  const b = h('button',{class:'btn ghost sm danger',onclick:async()=>{
    if(!armed){ armed=true; b.classList.add('armed'); b.textContent='Confirm'; t=setTimeout(()=>{armed=false;b.classList.remove('armed');b.textContent=label;},3500); return; }
    clearTimeout(t); b.classList.add('busy');
    try{ await fn(); }catch(e){ b.classList.remove('busy'); }
  }},label);
  return b;
}

function render(){ pendingRender=false; renderRail(); renderStats(); renderMain(); $('#exportBtn').hidden = !S.sites.length; }

/* ---------- forms ---------- */
function modal(title, fields, onSave, saveLabel='Save'){
  const err = h('p',{class:'err',hidden:true});
  const form = h('form',{class:'modal',role:'dialog','aria-modal':'true'}, h('h3',null,title), ...fields, err,
    h('div',{class:'mfoot'},h('button',{type:'button',class:'btn',onclick:()=>close()},'Cancel'),h('button',{type:'submit',class:'btn primary'},saveLabel)));
  const ov = h('div',{class:'overlay',onclick:e=>{ if(e.target===ov) close(); }}, form);
  const close = () => { ov.remove(); if (pendingRender) render(); };
  form.addEventListener('submit', async e => {
    e.preventDefault(); err.hidden=true;
    const fd = Object.fromEntries(new FormData(form).entries());
    try{ form.classList.add('busy'); const r = await onSave(fd); if (r){ err.textContent=r; err.hidden=false; form.classList.remove('busy'); return; } close(); }
    catch(x){ err.textContent=x.message||'Could not save.'; err.hidden=false; form.classList.remove('busy'); }
  });
  ov.addEventListener('keydown',e=>{ if(e.key==='Escape') close(); });
  document.body.append(ov); const first=form.querySelector('input,select'); first && first.focus();
}
const field = (id,label,attrs={}) => h('div',{class:'field'},h('label',{for:id},label),h('input',{id,name:id,...attrs}));

function employeeForm(emp){
  modal(emp?'Rename employee':'Add employee',[field('ename','Employee name',{value:emp?.name||'',required:true,maxlength:60,placeholder:'e.g. Priya Sharma'})], async fd=>{
    const name = fd.ename.trim(); if(!name) return 'Enter a name.';
    if (emp) { await api('PATCH','/api/employees/'+emp.id,{name}); await refresh(); toast('Name updated'); }
    else { const r = await api('POST','/api/employees',{name}); await refresh(); select(r.id); toast('Employee added'); }
  });
}

function campaignForm(c, empId){
  const sel = h('select',{id:'cemp',name:'cemp'}, sortedEmps().map(e=>h('option',{value:e.id,selected:(c?c.employeeId:empId)===e.id},e.name||'Unnamed')));
  modal(c?'Edit campaign':'New campaign',[
    field('cname','Campaign name',{value:c?.name||'',required:true,maxlength:100,placeholder:'e.g. Diwali Hoardings – West Zone'}),
    field('cclient','Client / brand',{value:c?.client||'',maxlength:80,placeholder:'Optional'}),
    h('div',{class:'field'},h('label',{for:'cemp'},'Handled by'),sel)
  ], async fd=>{
    const data = {name:fd.cname.trim(), client:fd.cclient.trim(), employeeId:Number(fd.cemp)};
    if(!data.name) return 'Enter a campaign name.';
    if (c) await api('PATCH','/api/campaigns/'+c.id,data); else await api('POST','/api/campaigns',data);
    await refresh(); toast(c?'Campaign updated':'Campaign created');
  });
}

function siteForm(s, c){
  modal(s?'Edit site':'Add site to '+(c.name||'campaign'),[
    field('sname','Site name',{value:s?.name||'',required:true,maxlength:100,placeholder:'e.g. Andheri Station East – Hoarding 2'}),
    field('sloc','Location / address',{value:s?.location||'',maxlength:140,placeholder:'Optional'}),
    h('div',{class:'row2'},field('sstart','Start date',{type:'date',value:s?.startDate||TODAY,required:true}),field('send','End date',{type:'date',value:s?.endDate||addDays(TODAY,60),required:true})),
    h('p',{class:'hint'},'Monitoring visits are scheduled every 15 days after the start date, up to the end date.')
  ], async fd=>{
    const data = {name:fd.sname.trim(), location:fd.sloc.trim(), startDate:fd.sstart, endDate:fd.send};
    if(!data.name) return 'Enter a site name.';
    if(!validIso(data.startDate)||!validIso(data.endDate)) return 'Enter both dates.';
    if(data.endDate < data.startDate) return 'End date must be on or after the start date.';
    if (s) await api('PATCH','/api/sites/'+s.id,data); else await api('POST','/api/campaigns/'+c.id+'/sites',data);
    await refresh(); toast(s?'Site updated':'Site added');
  });
}

/* ---------- photos ---------- */
let pending = null;
const picker = $('#filePick');
function pickAndUpload(site, slot){ pending={siteId:site.id, slot}; picker.value=''; picker.click(); }
picker.addEventListener('change', async () => {
  const f = picker.files && picker.files[0]; if(!f || !pending) return;
  const {siteId, slot} = pending; pending=null;
  toast('Uploading photo…');
  try{
    const blob = await shrink(f);
    const fd = new FormData(); fd.append('photo', blob, blob === f ? f.name : 'photo.jpg');
    const url = slot==='exec' ? `/api/sites/${siteId}/photos/exec` : `/api/sites/${siteId}/photos/monitoring/${slot}`;
    await api('POST', url, fd);
    await refresh();
    const site = S.sites.find(x=>x.id===siteId); const camp = site && S.campaigns.find(x=>x.id===site.campaignId);
    const k = slot==='exec' ? 0 : (site ? schedule(site).indexOf(slot)+1 : -1);
    toast(slot==='exec'?'Execution photo received':'Monitoring photo for '+fmt(slot)+' received',
      camp && k>=0 ? {label:'Create PPT', fn:()=>genReport(camp,k)} : null);
  }catch(e){ toast(e.message || 'Upload failed. Try again.'); }
});
async function shrink(file){
  try{
    if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size < 900*1024) return file;
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, 1800/Math.max(bmp.width,bmp.height));
    const cv = document.createElement('canvas'); cv.width=Math.round(bmp.width*k); cv.height=Math.round(bmp.height*k);
    cv.getContext('2d').drawImage(bmp,0,0,cv.width,cv.height);
    const out = await new Promise(r=>cv.toBlob(r,'image/jpeg',0.85));
    return out && out.size < file.size ? out : file;
  }catch(e){ return file; }
}
function lightbox(site, slot){
  const isExec = slot==='exec';
  const id = isExec ? site.execPhoto : site.monitoring?.[slot]?.photo;
  const at = isExec ? site.execAt : site.monitoring?.[slot]?.at;
  if(!id) return;
  const img = h('img',{src:photoUrl(id),alt:(isExec?'Execution':'Monitoring')+' photo, '+(site.name||'site')});
  img.addEventListener('error',()=>{ img.replaceWith(h('div',{style:'padding:60px 20px;text-align:center',class:'none'},'This photo could not be loaded.')); });
  const close = () => { ov.remove(); if (pendingRender) render(); };
  const ov = h('div',{class:'overlay',onclick:e=>{ if(e.target===ov) close(); }},
    h('div',{class:'lb',role:'dialog','aria-modal':'true'}, img,
      h('div',{class:'lbbar'},
        h('span',null,h('b',null,site.name||'Site'),' · ',isExec?'Execution proof':'Monitoring '+fmt(slot), at?' · uploaded '+fmt(isoLocal(new Date(at))):''),
        h('div',null,
          h('a',{class:'btn sm',href:photoUrl(id),download:`${(site.name||'site').replace(/[^\w\- ]+/g,'')}-${isExec?'execution':slot}.jpg`},'Download'),
          h('button',{class:'btn sm',onclick:()=>{close();pickAndUpload(site,slot);}},'Replace'),
          dangerBtn('Remove',async()=>{
            const url = isExec ? `/api/sites/${site.id}/photos/exec` : `/api/sites/${site.id}/photos/monitoring/${slot}`;
            await mutate(()=>api('DELETE',url),'Photo removed'); close(); }),
          h('button',{class:'btn sm primary',onclick:close},'Close')))));
  ov.addEventListener('keydown',e=>{ if(e.key==='Escape') close(); });
  document.body.append(ov); ov.querySelector('.btn.primary').focus();
}

/* ---------- file save ---------- */
function saveBlob(blob, filename){
  const url = URL.createObjectURL(blob);
  const a = h('a',{href:url,download:filename}); document.body.append(a); a.click(); a.remove();
  setTimeout(()=>URL.revokeObjectURL(url), 10000);
}

/* ---------- PPT reports ---------- */
function rounds(sites){
  const map = new Map();
  for (const s of sites) schedule(s).forEach((d,i) => {
    const k=i+1, r = map.get(k) || {k, dates:new Set(), total:0, got:0, earliest:d};
    r.dates.add(d); r.total++; if (s.monitoring?.[d]?.photo) r.got++; if (d<r.earliest) r.earliest=d; map.set(k,r);
  });
  return [...map.values()].sort((a,b)=>a.k-b.k);
}
let pptxP = null, generating = false;
function loadPptx(){
  if (window.PptxGenJS) return Promise.resolve();
  return pptxP || (pptxP = new Promise((res,rej) => {
    const s=document.createElement('script'); s.src='/vendor/pptxgen.bundle.js';
    s.onload=res; s.onerror=()=>{ pptxP=null; rej(new Error('load')); }; document.head.append(s);
  }));
}
function loadImg(id){
  return new Promise(res => {
    if (!id) return res(null);
    const im = new Image();
    im.onload = () => { try{
      const k = Math.min(1, 1600/Math.max(im.naturalWidth, im.naturalHeight));
      const cv = document.createElement('canvas'); cv.width=Math.round(im.naturalWidth*k); cv.height=Math.round(im.naturalHeight*k);
      const g = cv.getContext('2d'); g.fillStyle='#fff'; g.fillRect(0,0,cv.width,cv.height); g.drawImage(im,0,0,cv.width,cv.height);
      res({data:cv.toDataURL('image/jpeg',0.85).replace(/^data:/,''), w:cv.width, h:cv.height});
    }catch(e){ res(null); } };
    im.onerror = () => res(null);
    im.src = photoUrl(id);
  });
}
const fitIn = (img,x,y,w,h) => { const r=Math.min(w/img.w,h/img.h), iw=img.w*r, ih=img.h*r; return {x:x+(w-iw)/2, y:y+(h-ih)/2, w:iw, h:ih}; };

async function genReport(c, k){
  if (generating) return toast('A report is already being built.');
  generating = true;
  try{
    toast('Preparing PowerPoint…');
    await loadPptx();
    const emp = S.employees.find(e=>e.id===c.employeeId);
    const sites = S.sites.filter(s=>s.campaignId===c.id).sort((a,b)=>(a.startDate||'').localeCompare(b.startDate||'') || (a.name||'').localeCompare(b.name||''));
    const rows = sites.map(s => { const d = k>0 ? schedule(s)[k-1] : null; return {s, date:d, execId:s.execPhoto, monId: d ? s.monitoring?.[d]?.photo : null}; });
    const need = rows.reduce((n,r)=>n+(r.execId?1:0)+(r.monId?1:0),0); let done=0;
    for (const r of rows){
      r.execImg = await loadImg(r.execId); if (r.execId) toast(`Adding photos… ${++done}/${need}`);
      r.monImg = await loadImg(r.monId); if (r.monId) toast(`Adding photos… ${++done}/${need}`);
    }
    const C = {ink:'16202E', muted:'5C6B80', accent:'1D4FD8', ok:'137A43', bad:'C22A2A', panel:'EEF1F5', line:'D6DCE6'};
    const F = 'Calibri';
    const pptx = new PptxGenJS(); pptx.layout='LAYOUT_WIDE';
    const reportName = k ? `Monitoring Visit ${k} Report` : 'Execution Report';
    pptx.title = `${c.name} – ${reportName}`;
    const footer = (sl, n) => {
      sl.addShape(pptx.ShapeType.line,{x:0.5,y:6.95,w:12.33,h:0,line:{color:C.line,width:0.75}});
      sl.addText(`${c.name}${c.client?' · '+c.client:''} · ${reportName} · Generated ${fmt(TODAY)}`,{x:0.5,y:7.0,w:10,h:0.3,fontFace:F,fontSize:9,color:C.muted});
      if (n) sl.addText(String(n),{x:11.83,y:7.0,w:1,h:0.3,fontFace:F,fontSize:9,color:C.muted,align:'right'});
    };
    const execGot = rows.filter(r=>r.execId).length, monGot = rows.filter(r=>r.monId).length, monTotal = rows.filter(r=>r.date).length;

    // Cover
    const t = pptx.addSlide(); t.background={color:'FFFFFF'};
    t.addShape(pptx.ShapeType.rect,{x:0,y:0,w:0.28,h:7.5,fill:{color:C.accent},line:{color:C.accent}});
    t.addText(reportName.toUpperCase(),{x:0.9,y:1.6,w:11,h:0.4,fontFace:F,fontSize:14,bold:true,color:C.accent,charSpacing:2});
    t.addText(c.name||'Campaign',{x:0.9,y:2.05,w:11.5,h:1.2,fontFace:F,fontSize:40,bold:true,color:C.ink,valign:'top'});
    t.addText([
      c.client?{text:'Client: '+c.client,options:{breakLine:true}}:null,
      {text:'Handled by: '+(emp?.name||'—'),options:{breakLine:true}},
      {text:`Sites: ${rows.length}`,options:{breakLine:true}},
      k? {text:`Visit ${k} dates: ${[...new Set(rows.filter(r=>r.date).map(r=>fmt(r.date)))].join(', ')||'—'}`,options:{breakLine:true}} : null,
      {text:'Report date: '+fmt(TODAY)}
    ].filter(Boolean),{x:0.9,y:3.5,w:11,h:1.8,fontFace:F,fontSize:16,color:C.muted,valign:'top'});
    t.addText([
      {text:`Execution photos: ${execGot}/${rows.length} received`,options:{color:execGot===rows.length?C.ok:C.bad,breakLine:!!k}},
      k? {text:`Visit ${k} photos: ${monGot}/${monTotal} received`,options:{color:monGot===monTotal?C.ok:C.bad}} : null
    ].filter(Boolean),{x:0.9,y:5.5,w:11,h:0.9,fontFace:F,fontSize:16,bold:true,valign:'top'});

    // Summary table, 12 rows per slide
    const head = ['Site','Location','Start','End','Execution'].concat(k?[`Visit ${k} date`,`Visit ${k} photo`]:[]);
    const colW = k ? [2.7,2.6,1.25,1.25,1.5,1.4,1.63] : [3.4,3.6,1.4,1.4,2.53];
    const hc = txt => ({text:txt,options:{bold:true,color:C.ink,fill:{color:'E9EDF3'}}});
    const st = (ok,label) => ({text:label,options:{bold:true,color:ok?C.ok:C.bad}});
    let page = 2;
    for (let i=0;i<rows.length;i+=12){
      const sl = pptx.addSlide();
      sl.addText('Site summary'+(rows.length>12?` (${i/12+1})`:''),{x:0.5,y:0.35,w:12,h:0.6,fontFace:F,fontSize:26,bold:true,color:C.ink});
      const body = rows.slice(i,i+12).map(r => [r.s.name||'—', r.s.location||'—', fmt(r.s.startDate), fmt(r.s.endDate), st(!!r.execId, r.execId?'Received':'Not Received')]
        .concat(k ? [r.date?fmt(r.date):'Not scheduled', r.date ? st(!!r.monId, r.monId?'Received':(r.date>TODAY?'Upcoming':'Not Received')) : '—'] : []));
      sl.addTable([head.map(hc), ...body],{x:0.5,y:1.2,w:12.33,colW,fontFace:F,fontSize:11,color:C.ink,border:{type:'solid',pt:0.5,color:C.line},rowH:0.38,valign:'middle',autoPage:false});
      footer(sl, page++);
    }

    // One slide per site
    const panel = (sl, x, y, w, hgt, img, label, statusTxt, ok) => {
      sl.addShape(pptx.ShapeType.rect,{x,y,w,h:hgt,fill:{color:C.panel},line:{color:C.line,width:0.75}});
      if (img) sl.addImage({data:img.data, ...fitIn(img, x+0.08, y+0.08, w-0.16, hgt-0.16)});
      else sl.addText('NOT RECEIVED',{x,y,w,h:hgt,align:'center',valign:'middle',fontFace:F,fontSize:24,bold:true,color:C.bad});
      sl.addText([{text:label.toUpperCase()+'   ',options:{bold:true,color:C.ink,charSpacing:1}},{text:statusTxt,options:{bold:true,color:ok?C.ok:C.bad}}],
        {x,y:y+hgt+0.08,w,h:0.35,fontFace:F,fontSize:11});
    };
    for (const r of rows){
      const s = r.s, sl = pptx.addSlide();
      sl.addText(s.name||'Site',{x:0.5,y:0.3,w:12.33,h:0.55,fontFace:F,fontSize:24,bold:true,color:C.ink});
      sl.addText([s.location||null, `Start ${fmt(s.startDate)}`, `End ${fmt(s.endDate)}`, 'Handled by '+(emp?.name||'—')].filter(Boolean).join('   ·   '),
        {x:0.5,y:0.85,w:12.33,h:0.35,fontFace:F,fontSize:12,color:C.muted});
      const execTxt = r.execId ? 'Received'+(s.execAt?' · '+fmt(isoLocal(new Date(s.execAt))):'') : 'Not Received';
      if (k){
        const monTxt = !r.date ? 'No visit scheduled' : r.monId ? `Received · visit date ${fmt(r.date)}` : (r.date>TODAY ? `Upcoming · ${fmt(r.date)}` : `Not Received · due ${fmt(r.date)}`);
        panel(sl,0.5,1.4,6.0,5.0,r.execImg,'Execution proof',execTxt,!!r.execId);
        panel(sl,6.83,1.4,6.0,5.0,r.monImg,`Monitoring visit ${k}`,monTxt,!!r.monId);
      } else {
        panel(sl,0.5,1.4,8.4,5.0,r.execImg,'Execution proof',execTxt,!!r.execId);
        const sum = siteSummary(s);
        sl.addText([
          {text:'MONITORING SO FAR',options:{bold:true,color:C.ink,fontSize:11,charSpacing:1,breakLine:true}},
          {text:' ',options:{breakLine:true,fontSize:6}},
          ...(sum.checks.length ? sum.checks.map((ch,i)=>({text:`Visit ${i+1} · ${fmt(ch.date)}: ${({ok:'Received',bad:'Not Received',warn:'Due soon',up:'Upcoming'})[ch.state]}`,
            options:{color:ch.state==='ok'?C.ok:ch.state==='bad'?C.bad:C.muted,breakLine:true}})) : [{text:'No monitoring visits scheduled',options:{color:C.muted}}])
        ],{x:9.2,y:1.4,w:3.63,h:5.0,fontFace:F,fontSize:12,valign:'top'});
      }
      footer(sl, page++);
    }

    const blob = await pptx.write({outputType:'blob'});
    const safe = (c.name||'campaign').replace(/[^\w\- ]+/g,'').trim().replace(/\s+/g,'-').slice(0,60) || 'campaign';
    const fname = `${safe}-${k?'visit-'+k:'execution'}-report-${TODAY}.pptx`;
    saveBlob(blob, fname);
    toast('Report downloaded: '+fname);
  }catch(e){
    toast(e && e.message==='load' ? 'Could not load the PowerPoint builder from the server.' : 'Could not build the report. Try again.');
  }finally{ generating = false; }
}

/* ---------- CSV export ---------- */
$('#exportBtn').addEventListener('click', () => {
  const q = v => '"'+String(v??'').replace(/"/g,'""')+'"';
  const rows = [['Employee','Campaign','Client','Site','Location','Start date','End date','Execution photo','Monitoring received','Monitoring not received','Monitoring detail']];
  for (const e of sortedEmps()) for (const c of S.campaigns.filter(c=>c.employeeId===e.id)) for (const s of S.sites.filter(s=>s.campaignId===c.id)){
    const x = siteSummary(s);
    rows.push([e.name,c.name,c.client,s.name,s.location,fmt(s.startDate),fmt(s.endDate),x.execOk?'Received':'Not Received',x.got,x.missed,
      x.checks.map(ch=>fmt(ch.date)+': '+({ok:'Received',bad:'Not Received',warn:'Due',up:'Upcoming'}[ch.state])).join('; ')]);
  }
  saveBlob(new Blob(['﻿'+rows.map(r=>r.map(q).join(',')).join('\r\n')],{type:'text/csv'}), 'campaign-execution-'+TODAY+'.csv');
});

/* ---------- boot: load, then poll so everyone sees changes ---------- */
refresh();
setInterval(() => { if (!document.hidden) refresh(); }, 10000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
})();
