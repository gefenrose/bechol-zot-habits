'use strict';
// Bullet Journal screen, following Ryder Carroll's method (bulletjournal.com):
// rapid logging with bullets and signifiers, the four core collections
// (Index, Future Log, Monthly Log, Daily Log), custom collections and migration.
// Kept in its own storage key, apart from the habits and their Google sync.
window.createBecholJournal=function(deps){
const KEY='bechol-zot-journal-v1';
const {esc,icon,fmt,shift,fromKey,openSheet,closeSheet,notify,render}=deps,today=()=>deps.today();
const TYPES=['task','event','note'],STATUS=['open','done','migrated','scheduled','dropped'],SIGS=['','priority','inspiration','explore'],LOGS=['daily','monthly','future','collection'];
const DATE_RE=/^\d{4}-\d{2}-\d{2}$/,MONTH_RE=/^\d{4}-(0[1-9]|1[0-2])$/;
const TYPE_LABEL={task:'משימה',event:'אירוע',note:'הערה'};
const SIG_LABEL={priority:'עדיפות',inspiration:'השראה',explore:'לבדוק'};
// Text being typed survives a redraw (for example when sync brings changes from another device).
const drafts=new Map();let focusInfo=null;
let data,storageOk=true,tab='daily',day=null,month=null,coll=null,draftType='task',sheetKind=null,sheetId=null;

// ---------- dates ----------
const monthOf=key=>key.slice(0,7);
const thisMonth=()=>monthOf(today());
const mShift=(m,n)=>{const d=new Date(Number(m.slice(0,4)),Number(m.slice(5,7))-1+n,1);return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`;};
const fmtMonth=(m,opts={month:'long',year:'numeric'})=>new Intl.DateTimeFormat('he-IL',opts).format(fromKey(`${m}-01`));
const daysIn=m=>new Date(Number(m.slice(0,4)),Number(m.slice(5,7)),0).getDate();
const curDay=()=>day||today(),curMonth=()=>month||thisMonth();
// Creation order, kept on each item so every device lists them the same way.
let lastSeq=0;const nextSeq=()=>(lastSeq=Math.max(Date.now(),lastSeq+1));
const uid=()=>crypto.randomUUID?crypto.randomUUID():`j${Date.now()}${Math.random().toString(36).slice(2,8)}`;

// ---------- storage ----------
const empty=()=>({version:1,entries:[],collections:[],calendar:{}});
function validate(j){
 if(!j||j.version!==1||!Array.isArray(j.entries)||!Array.isArray(j.collections)||j.entries.length>20000||j.collections.length>300)throw Error('Invalid journal');
 const validDate=v=>typeof v==='string'&&DATE_RE.test(v)&&Number.isFinite(fromKey(v).getTime());
 const collections=[],cids=new Set();
 for(const c of j.collections){if(!c||typeof c.id!=='string'||!c.id||c.id.length>80||cids.has(c.id)||typeof c.title!=='string'||!c.title.trim()||c.title.length>80)throw Error('Invalid collection');cids.add(c.id);collections.push({id:c.id,title:c.title,created:validDate(c.created)?c.created:today(),seq:Number.isSafeInteger(c.seq)&&c.seq>=0?c.seq:collections.length});}
 const ids=new Set(),entries=[];
 for(const e of j.entries){
  if(!e||typeof e.id!=='string'||!e.id||e.id.length>80||ids.has(e.id)||!TYPES.includes(e.type)||typeof e.text!=='string'||!e.text.trim()||e.text.length>500||!LOGS.includes(e.log))throw Error('Invalid entry');
  const clean={id:e.id,type:e.type,text:e.text,status:STATUS.includes(e.status)?e.status:'open',sig:SIGS.includes(e.sig)?e.sig:'',log:e.log,created:validDate(e.created)?e.created:today(),seq:Number.isSafeInteger(e.seq)&&e.seq>=0?e.seq:entries.length};
  if(e.log==='daily'){if(!validDate(e.date))throw Error('Invalid entry date');clean.date=e.date;}
  else if(e.log==='collection'){if(!cids.has(e.coll))continue;clean.coll=e.coll;}
  else{if(typeof e.month!=='string'||!MONTH_RE.test(e.month))throw Error('Invalid entry month');clean.month=e.month;}
  if(typeof e.from==='string'&&e.from.length<=80)clean.from=e.from;
  ids.add(e.id);entries.push(clean);}
 const calendar={};if(j.calendar&&typeof j.calendar==='object'&&!Array.isArray(j.calendar))for(const [k,v]of Object.entries(j.calendar)){if(validDate(k)&&typeof v==='string'&&v.trim())calendar[k]=v.slice(0,200);}
 const order=(a,b)=>a.seq-b.seq||(a.id<b.id?-1:a.id>b.id?1:0);entries.sort(order);collections.sort(order);
 return{version:1,entries,collections,calendar};
}
function load(){let raw=null;try{raw=localStorage.getItem(KEY);data=raw?validate(JSON.parse(raw)):empty();}catch(e){data=empty();
 // Keep unreadable saved data aside instead of overwriting it with an empty journal.
 try{if(raw)localStorage.setItem(KEY+'-unreadable',raw);}catch{storageOk=false;}}}
function save(remote=false){try{localStorage.setItem(KEY,JSON.stringify(data));storageOk=true;if(!remote)deps.onChange?.(data);return true;}catch{storageOk=false;notify('השמירה במכשיר לא זמינה. כדאי לייצא גיבוי.');return false;}}
load();
window.addEventListener('storage',e=>{if(e.key===KEY){load();render();}});

// ---------- queries ----------
const byId=id=>data.entries.find(e=>e.id===id);
const inDaily=key=>data.entries.filter(e=>e.log==='daily'&&e.date===key);
const inMonthly=m=>data.entries.filter(e=>e.log==='monthly'&&e.month===m);
const inFuture=m=>data.entries.filter(e=>e.log==='future'&&e.month===m);
const inColl=id=>data.entries.filter(e=>e.log==='collection'&&e.coll===id);
const isOpenTask=e=>e.type==='task'&&e.status==='open';
// Daily migration: open tasks left on earlier days of this month.
const dailyReview=()=>data.entries.filter(e=>isOpenTask(e)&&e.log==='daily'&&e.date<today()&&monthOf(e.date)===thisMonth());
// Monthly migration: open tasks from earlier months, and Future Log items whose month has come.
const monthlyReview=()=>{const m=thisMonth();return data.entries.filter(e=>(isOpenTask(e)&&((e.log==='daily'&&monthOf(e.date)<m)||(e.log==='monthly'&&e.month<m)))||(e.log==='future'&&e.month<=m&&e.status==='open'));};
const where=e=>e.log==='daily'?fmt(e.date,{weekday:'short',day:'numeric',month:'short'}):e.log==='monthly'?`חודשי · ${fmtMonth(e.month)}`:e.log==='future'?`עתידי · ${fmtMonth(e.month)}`:(data.collections.find(c=>c.id===e.coll)?.title||'אוסף');

// ---------- changes ----------
function add(text,type,place){
 text=text.trim();let sig='';
 // Rapid-log shortcuts: "* " priority, "! " inspiration, "- " note, "o " event (ם on a Hebrew keyboard).
 for(let i=0;i<3;i++){const m=text.match(/^([*!\-–oם○])\s+/);if(!m)break;const c=m[1];if(c==='*')sig='priority';else if(c==='!')sig='inspiration';else if('-–'.includes(c))type='note';else type='event';text=text.slice(m[0].length).trim();}
 if(!text)return false;
 data.entries.push({id:uid(),type:TYPES.includes(type)?type:'task',text:text.slice(0,500),status:'open',sig,created:today(),seq:nextSeq(),...place});
 return save();
}
// Migration keeps the original in place with its new symbol and writes a fresh copy where it now belongs.
function moveTo(e,place,mark){
 const copy={id:uid(),type:e.type,text:e.text,status:'open',sig:e.sig,created:today(),seq:nextSeq(),from:e.id,...place};
 e.status=mark;data.entries.push(copy);save();
}
const placeToday=()=>({log:'daily',date:today()});
const placeMonth=m=>({log:'monthly',month:m});
const placeFuture=m=>({log:'future',month:m});

// ---------- rendering ----------
const BULLET={task:'•',event:'○',note:'–'};
// In a Hebrew notebook the page runs right to left, so moving forward points left (<)
// and the Future Log, at the front of the notebook, is to the right (>). These are the
// characters as they appear on screen, inside an LTR-isolated span so bidi cannot flip them.
const MIGRATED='&lt;',SCHEDULED='&gt;';
const mark=c=>`<span dir="ltr" class="bj-inline-symbol">${c}</span>`;
function bulletOf(e){if(e.status==='done')return '×';if(e.status==='migrated')return MIGRATED;if(e.status==='scheduled')return SCHEDULED;return BULLET[e.type];}
function stateLabel(e){if(e.status==='done')return 'משימה שבוצעה';if(e.status==='migrated')return `${TYPE_LABEL[e.type]} שהועבר`;if(e.status==='scheduled')return `${TYPE_LABEL[e.type]} שתוזמן ליומן העתידי`;if(e.status==='dropped')return `${TYPE_LABEL[e.type]} שכבר לא רלוונטי`;return TYPE_LABEL[e.type];}
const sigMark=s=>s==='priority'?'<span class="bj-sig-mark">*</span>':s==='inspiration'?'<span class="bj-sig-mark">!</span>':s==='explore'?icon('eye'):'';
function entryRow(e){
 const toggles=e.type==='task'&&(e.status==='open'||e.status==='done');
 const bullet=`<span class="bj-symbol" dir="ltr">${bulletOf(e)}</span>`;
 return `<li class="bj-entry type-${e.type} status-${e.status}${e.sig?' sig-'+e.sig:''}"><span class="bj-sig" ${e.sig?`title="${SIG_LABEL[e.sig]}"`:'aria-hidden="true"'}>${e.sig?`${sigMark(e.sig)}<span class="sr">${SIG_LABEL[e.sig]}</span>`:''}</span>${toggles?`<button class="bj-bullet" data-bj-toggle="${esc(e.id)}" aria-label="${e.status==='done'?'ביטול הסימון':'סימון כבוצעה'}: ${esc(e.text)}" aria-pressed="${e.status==='done'}">${bullet}</button>`:`<span class="bj-bullet" aria-hidden="true">${bullet}</span>`}<button class="bj-text" data-bj-entry="${esc(e.id)}"><span class="sr">${stateLabel(e)}: </span>${esc(e.text)}</button></li>`;
}
const list=(entries,emptyText)=>entries.length?`<ul class="bj-list">${entries.map(entryRow).join('')}</ul>`:`<p class="bj-empty">${emptyText}</p>`;
function addForm(target,key,placeholder){
 return `<form class="bj-add" data-bj-target="${target}" data-bj-key="${esc(key)}"><div class="bj-types" role="radiogroup" aria-label="סוג הרישום">${TYPES.map(t=>`<label class="bj-type"><input type="radio" name="type" value="${t}" ${draftType===t?'checked':''}><span dir="ltr" aria-hidden="true">${BULLET[t]}</span>${TYPE_LABEL[t]}</label>`).join('')}</div><div class="bj-add-row"><input name="text" value="${esc(drafts.get(`${target}|${key}`)||'')}" maxlength="500" autocomplete="off" enterkeyhint="done" placeholder="${esc(placeholder)}" aria-label="רישום חדש"><button class="bj-add-button" type="submit" aria-label="הוספה">${icon('plus')}</button></div></form>`;
}
const navButtons=(attr,prevLabel,nextLabel,title)=>`<div class="bj-nav"><button class="icon-button" ${attr}="-1" aria-label="${prevLabel}">${icon('chevron').replace('<svg','<svg style="transform:rotate(180deg)"')}</button><h2>${title}</h2><button class="icon-button" ${attr}="1" aria-label="${nextLabel}">${icon('chevron')}</button></div>`;
const banner=(action,title,text)=>`<button class="bj-banner" data-bj="${action}"><span><strong>${title}</strong><small>${text}</small></span>${icon('arrow')}</button>`;

function dailyView(){
 const key=curDay(),isToday=key===today(),review=isToday?dailyReview():[];
 return `${navButtons('data-bj-day','יום קודם','יום הבא',esc(fmt(key)))}${!isToday?'<button class="back-today" data-bj="go-today">חזרה להיום</button>':''}
 ${review.length?banner('review-daily',`${review.length} ${review.length===1?'משימה פתוחה':'משימות פתוחות'} מימים קודמים`,'להעביר להיום, לתזמן או לחצות.'):''}
 ${list(inDaily(key),isToday?'דף חדש. מה על הראש עכשיו?':'לא נרשם כלום ביום הזה.')}
 ${addForm('daily',key,'רישום קצר, משפט אחד')}`;
}
function monthlyView(){
 const m=curMonth(),isNow=m===thisMonth(),review=isNow?monthlyReview():[],n=daysIn(m),t=today();
 const cal=Array.from({length:n},(_,i)=>{const key=`${m}-${String(i+1).padStart(2,'0')}`,wd=fromKey(key).getDay();return `<li class="bj-cal-row${key===t?' today':''}${wd===6?' shabbat':''}"><label for="cal-${key}"><span>${i+1}</span><small>${['א','ב','ג','ד','ה','ו','ש'][wd]}</small></label><input id="cal-${key}" data-bj-cal="${key}" maxlength="200" autocomplete="off" value="${esc(drafts.has(`cal|${key}`)?drafts.get(`cal|${key}`):data.calendar[key]||'')}" aria-label="${esc(fmt(key))}"></li>`;}).join('');
 return `${navButtons('data-bj-month','חודש קודם','חודש הבא',esc(fmtMonth(m)))}${!isNow?'<button class="back-today" data-bj="go-month">חזרה לחודש הנוכחי</button>':''}
 ${review.length?banner('review-monthly',`העברה חודשית: ${review.length} ${review.length===1?'פריט':'פריטים'}`,'משימות פתוחות מחודשים קודמים ופריטים מהיומן העתידי.'):''}
 <div class="bj-month"><section><h3 class="bj-h3">לוח החודש</h3><p class="bj-note">שורה לכל יום. רושמים כאן אירועים בקצרה, בדרך כלל אחרי שהם קרו.</p><ol class="bj-cal">${cal}</ol></section>
 <section><h3 class="bj-h3">משימות החודש</h3><p class="bj-note">מה רוצים לעשות החודש. לא חייבים לקבוע לזה יום.</p>${list(inMonthly(m),'עוד אין משימות לחודש הזה.')}${addForm('monthly',m,'משימה לחודש הזה')}</section></div>`;
}
function futureView(){
 const start=thisMonth(),months=new Set(Array.from({length:6},(_,i)=>mShift(start,i)));
 data.entries.forEach(e=>{if(e.log==='future'&&e.month>=start)months.add(e.month);});
 return `<p class="bj-note bj-lead">מה שמתוכנן לחודשים הבאים. כשהחודש מגיע, הפריטים עוברים ללוח החודשי.</p><div class="bj-future">${[...months].sort().map(m=>`<section class="bj-future-month"><h3 class="bj-h3">${esc(fmtMonth(m))}</h3>${list(inFuture(m),'')}${addForm('future',m,'למשל: 12 · יום הולדת לנועה')}</section>`).join('')}</div>`;
}
function indexView(){
 const months=[...new Set(data.entries.filter(e=>e.log!=='collection').map(e=>e.log==='daily'?monthOf(e.date):e.month).concat(Object.keys(data.calendar).map(monthOf)))].filter(m=>m<=thisMonth()).sort().reverse();
 const count=m=>data.entries.filter(e=>(e.log==='daily'&&monthOf(e.date)===m)||(e.log==='monthly'&&e.month===m)).length;
 return `<p class="bj-note bj-lead">תוכן העניינים של היומן. מכאן מגיעים לכל אוסף.</p>
 <section><h3 class="bj-h3">האוספים שלי</h3><p class="bj-note">רשימות לפי נושא: ספרים לקרוא, רעיונות, פרויקט, קניות.</p>${data.collections.length?`<ul class="bj-index">${data.collections.map(c=>`<li><button data-bj-coll="${esc(c.id)}"><span>${esc(c.title)}</span><small>${inColl(c.id).length}</small></button></li>`).join('')}</ul>`:''}
 <form class="bj-new-coll"><input name="title" maxlength="80" autocomplete="off" placeholder="שם לאוסף חדש" aria-label="שם לאוסף חדש" required><button class="add-habit" type="submit">${icon('plus')}אוסף חדש</button></form></section>
 <section><h3 class="bj-h3">היומנים</h3><ul class="bj-index"><li><button data-bj="go-future"><span>היומן העתידי</span><small>${data.entries.filter(e=>e.log==='future'&&e.month>=thisMonth()).length}</small></button></li>${(months.length?months:[thisMonth()]).map(m=>`<li><button data-bj-open-month="${m}"><span>${esc(fmtMonth(m))}</span><small>${count(m)}</small></button></li>`).join('')}</ul></section>`;
}
function collectionView(){
 const c=data.collections.find(x=>x.id===coll);if(!c){coll=null;return indexView();}
 return `<div class="bj-nav bj-coll-head"><button class="text-button bj-back" data-bj="close-coll">${icon('arrow').replace('<svg','<svg style="transform:rotate(180deg)"')}לאינדקס</button><button class="icon-button" data-bj="coll-settings" aria-label="שינוי שם או מחיקה של האוסף">${icon('edit')}</button></div><h2 class="bj-coll-title">${esc(c.title)}</h2>${list(inColl(c.id),'אוסף חדש וריק.')}${addForm('collection',c.id,'רישום חדש באוסף')}`;
}
function rememberFocus(){const a=document.activeElement;if(!a||!a.closest?.('.journal-view'))return null;const f=a.closest('.bj-add');
 if(f&&a.name==='text')return{sel:`.bj-add[data-bj-target="${f.dataset.bjTarget}"][data-bj-key="${f.dataset.bjKey}"] input[name="text"]`,start:a.selectionStart,end:a.selectionEnd};
 if(a.dataset.bjCal)return{sel:`[data-bj-cal="${a.dataset.bjCal}"]`,start:a.selectionStart,end:a.selectionEnd};return null;}
function afterRender(){const f=focusInfo;focusInfo=null;if(!f)return;const el=document.querySelector(f.sel);if(el){el.focus({preventScroll:true});try{el.setSelectionRange(f.start,f.end);}catch{}}}
document.addEventListener('input',e=>{const t=e.target,f=t.closest?.('.bj-add');if(f&&t.name==='text')drafts.set(`${f.dataset.bjTarget}|${f.dataset.bjKey}`,t.value);else if(t.dataset?.bjCal)drafts.set(`cal|${t.dataset.bjCal}`,t.value);});
function view(){focusInfo=rememberFocus();
 const tabs=[['daily','יומי'],['monthly','חודשי'],['future','עתידי'],['index','אינדקס']];
 const body=tab==='monthly'?monthlyView():tab==='future'?futureView():tab==='index'?(coll?collectionView():indexView()):dailyView();
 return `<div class="bj-head"><div><h1 class="view-title">יומן</h1><p class="view-caption">רישום מהיר, ובכל העברה בוחרים מה עוד חשוב.</p></div><button class="secondary bj-key-button" data-bj="key">מקרא</button></div>
 ${storageOk?'':'<div class="storage-warning">השמירה המקומית אינה זמינה כרגע. אפשר לייצא גיבוי בהגדרות.</div>'}
 <div class="bj-tabs" role="tablist" aria-label="חלקי היומן">${tabs.map(([k,l])=>`<button role="tab" data-bj-tab="${k}" aria-selected="${tab===k}" class="${tab===k?'active':''}">${l}</button>`).join('')}</div>
 <div class="bj-body bj-tab-${tab}">${body}</div>`;
}

// ---------- sheets ----------
function monthOptions(from){return Array.from({length:12},(_,i)=>mShift(from,i)).map(m=>`<option value="${m}">${esc(fmtMonth(m))}</option>`).join('');}
function entrySheetHTML(e){
 const isTask=e.type==='task',canMove=e.status==='open';
 const moves=[];
 if(canMove&&!(e.log==='daily'&&e.date===today()))moves.push(`<button class="secondary" data-bj-move="today">${e.log==='future'?'להעביר לרשימה של היום':'להעביר להיום'} ${mark(MIGRATED)}</button>`);
 if(canMove&&!(e.log==='monthly'&&e.month===thisMonth()))moves.push(`<button class="secondary" data-bj-move="month">להעביר למשימות החודש ${mark(MIGRATED)}</button>`);
 if(canMove&&e.log!=='future')moves.push(`<label class="bj-select-label" for="bj-sched">לתזמן ליומן העתידי ${mark(SCHEDULED)}</label><select id="bj-sched" data-bj-sched="${esc(e.id)}"><option value="">בחירת חודש</option>${monthOptions(mShift(thisMonth(),1))}</select>`);
 const origin=e.from&&byId(e.from);
 return `<h2 id="sheet-title">${TYPE_LABEL[e.type]}</h2><p class="sheet-caption">${esc(where(e))}${origin?` · הגיע מ־${esc(where(origin))}`:''}</p>
 <form class="bj-edit" data-id="${esc(e.id)}"><label for="bj-edit-text">הרישום</label><input id="bj-edit-text" name="text" maxlength="500" required value="${esc(e.text)}">
 <fieldset class="bj-choice"><legend>סוג</legend>${TYPES.map(t=>`<label><input type="radio" name="type" value="${t}" ${e.type===t?'checked':''}><span><b dir="ltr">${BULLET[t]}</b>${TYPE_LABEL[t]}</span></label>`).join('')}</fieldset>
 <fieldset class="bj-choice"><legend>סימן בשוליים</legend>${SIGS.map(s=>`<label><input type="radio" name="sig" value="${s}" ${e.sig===s?'checked':''}><span>${s?`<b>${sigMark(s)}</b>${SIG_LABEL[s]}`:'בלי'}</span></label>`).join('')}</fieldset>
 <button class="primary" type="submit">שמירה</button></form>
 ${isTask&&e.status==='open'?`<button class="secondary" data-bj-status="done">סימון כבוצעה <span dir="ltr">×</span></button>`:''}
 ${isTask&&e.status==='done'?`<button class="secondary" data-bj-status="open">ביטול הסימון <span dir="ltr">•</span></button>`:''}
 ${moves.length?`<div class="bj-moves"><h3 class="bj-h3">העברה</h3>${moves.join('')}</div>`:''}
 ${e.status==='open'?`<button class="text-button" data-bj-status="dropped">כבר לא רלוונטי (קו חוצה)</button>`:e.status!=='done'?`<button class="text-button" data-bj-status="open">להחזיר לפתוח</button>`:''}
 <button class="text-button danger" data-bj="delete">מחיקה</button>`;
}
function reviewHTML(kind){
 const items=kind==='daily'?dailyReview():monthlyReview();
 const title=kind==='daily'?'העברה יומית':'העברה חודשית';
 const caption=kind==='daily'?'משימות שנשארו פתוחות בימים הקודמים. מה שעדיין חשוב עובר להיום. מה שלא, נחצה.':'לפני שמתחילים חודש חדש: מה שעדיין חשוב עובר למשימות החודש. מה שיחכה, מתוזמן ליומן העתידי. מה שלא חשוב, נחצה.';
 const rows=items.map(e=>`<li class="bj-review-item"><div class="bj-review-text"><span dir="ltr" class="bj-symbol">${bulletOf(e)}</span><span><strong>${esc(e.text)}</strong><small>${esc(where(e))}</small></span></div><div class="bj-review-actions"><button data-bj-review="${esc(e.id)}" data-to="${kind==='daily'?'today':'month'}">${kind==='daily'?'להיום':'לחודש'} ${mark(MIGRATED)}</button>${e.log!=='future'||e.month<thisMonth()?`<select data-bj-sched="${esc(e.id)}" aria-label="לתזמן ליומן העתידי: ${esc(e.text)}"><option value="">לעתידי</option>${monthOptions(mShift(thisMonth(),1))}</select>`:''}<button data-bj-review="${esc(e.id)}" data-to="drop">לחצות</button></div></li>`).join('');
 return `<h2 id="sheet-title">${title}</h2><p class="sheet-caption">${caption}</p>${items.length?`<ul class="bj-review">${rows}</ul>`:'<p class="bj-empty">הכול מסודר. אין מה להעביר.</p><button class="primary" data-action="close">סיום</button>'}`;
}
function keyHTML(){
 const row=(sym,label,cls='')=>`<li><span class="bj-symbol ${cls}" dir="ltr">${sym}</span><span>${label}</span></li>`;
 return `<h2 id="sheet-title">מקרא</h2><p class="sheet-caption">כל רישום הוא משפט קצר עם סמל אחד בתחילתו.</p>
 <h3 class="bj-h3">סמלים</h3><ul class="bj-key">${row('•','משימה. נגיעה בסמל מסמנת אותה כבוצעה.')}${row('×','משימה שבוצעה')}${row(MIGRATED,'הועברה קדימה: לרשימה של היום או למשימות החודש')}${row(SCHEDULED,'תוזמנה: חזרה ליומן העתידי שבתחילת המחברת')}${row('<s>•</s>','כבר לא רלוונטית. נחצית ולא נמחקת.')}${row('○','אירוע: משהו שקרה או שמתוכנן')}${row('–','הערה: מחשבה, רעיון, משהו לזכור')}</ul>
 <h3 class="bj-h3">סימנים בשוליים</h3><ul class="bj-key">${row('*','עדיפות')}${row('!','השראה: רעיון ששווה לחזור אליו')}<li><span class="bj-symbol">${icon('eye')}</span><span>לבדוק, לברר או לקרוא עוד</span></li></ul>
 <p class="bj-note">קיצורים בזמן כתיבה, בתחילת השורה ואחריהם רווח: כוכבית מוסיפה עדיפות, סימן קריאה מוסיף השראה, מקף הופך את הרישום להערה, והאות ם (או o באנגלית) הופכת אותו לאירוע.</p>
 <h3 class="bj-h3">איך זה עובד</h3>
 <div class="bj-rules"><p><strong>יומי.</strong> כותבים במהלך היום, בקצרה. לא מתכננים מראש את כל הדף.</p><p><strong>חודשי.</strong> לוח עם שורה לכל יום, ולצדו רשימת משימות לחודש.</p><p><strong>עתידי.</strong> מה ששייך לחודשים הבאים. כשהחודש מגיע, מעבירים אותו ללוח החודשי.</p><p><strong>אוספים ואינדקס.</strong> רשימות לפי נושא, והאינדקס מחזיק את כולן במקום אחד.</p><p><strong>העברה.</strong> בסוף יום וכשמתחיל חודש עוברים על המשימות הפתוחות. מה שעדיין חשוב עובר הלאה (${mark(MIGRATED)}) או ליומן העתידי (${mark(SCHEDULED)}). מה שלא, נחצה. אם לא שווה לכתוב את זה שוב, כנראה שזה לא כל כך חשוב.</p></div>
 <p class="bj-note">היומן נשמר במכשיר, נכלל בקובץ הגיבוי, ומסונכרן עם Google יחד עם ההרגלים כשמתחברים בהגדרות.</p>
 <div class="sources">לפי שיטת Bullet Journal של Ryder Carroll. כלי עצמאי, ללא שיוך רשמי.<br><a href="https://bulletjournal.com/pages/learn" target="_blank" rel="noopener">המדריך הרשמי לשיטה</a></div>`;
}
function collSheetHTML(c){return `<h2 id="sheet-title">האוסף</h2><form class="bj-coll-edit" data-id="${esc(c.id)}"><label for="bj-coll-title">שם</label><input id="bj-coll-title" name="title" maxlength="80" required value="${esc(c.title)}"><button class="primary" type="submit">שמירה</button></form><button class="text-button danger" data-bj="delete-coll">מחיקת האוסף וכל מה שבו</button>`;}
function showSheet(kind,id){sheetKind=kind;sheetId=id||null;const e=kind==='entry'&&byId(id),c=kind==='coll'&&data.collections.find(x=>x.id===id);
 const html=kind==='entry'?(e?entrySheetHTML(e):''):kind==='key'?keyHTML():kind==='coll'?(c?collSheetHTML(c):''):reviewHTML(kind);
 if(!html)return closeSheet();
 const content=document.querySelector('#sheet-content'),dlg=document.querySelector('#sheet');
 if(dlg.open&&['daily','monthly'].includes(kind)){const top=dlg.scrollTop;content.innerHTML=html;dlg.scrollTop=top;}else openSheet(html);}
function refresh(){render();if(sheetKind&&document.querySelector('#sheet').open&&['daily','monthly'].includes(sheetKind))showSheet(sheetKind);}
function focusAdd(target,key){const input=[...document.querySelectorAll('.bj-add')].find(f=>f.dataset.bjTarget===target&&f.dataset.bjKey===key)?.querySelector('input[name="text"]');if(input)input.focus({preventScroll:true});}

// ---------- events (called by app.js; return true when handled) ----------
function click(b){
 const ds=b.dataset;
 if(ds.bjTab){tab=ds.bjTab;if(tab!=='index')coll=null;if(tab==='daily')day=null;if(tab==='monthly')month=null;render();return true;}
 if(ds.bjDay){const k=shift(curDay(),Number(ds.bjDay));day=k===today()?null:k;render();return true;}
 if(ds.bjMonth){const m=mShift(curMonth(),Number(ds.bjMonth));month=m===thisMonth()?null:m;render();return true;}
 if(ds.bjOpenMonth){month=ds.bjOpenMonth===thisMonth()?null:ds.bjOpenMonth;tab='monthly';render();return true;}
 if(ds.bjColl){coll=ds.bjColl;tab='index';render();window.scrollTo(0,0);return true;}
 if(ds.bjToggle){const e=byId(ds.bjToggle);if(e&&e.type==='task'){e.status=e.status==='done'?'open':'done';save();render();}return true;}
 if(ds.bjEntry){showSheet('entry',ds.bjEntry);return true;}
 if(ds.bjStatus){const e=byId(sheetId);if(e){e.status=ds.bjStatus;save();closeSheet();render();notify(ds.bjStatus==='done'?'בוצע':ds.bjStatus==='dropped'?'נחצה. נשאר בדף.':'הוחזר לפתוח');}return true;}
 if(ds.bjMove){const e=byId(sheetId);if(e){if(ds.bjMove==='today')moveTo(e,placeToday(),'migrated');else moveTo(e,placeMonth(thisMonth()),'migrated');closeSheet();render();notify(ds.bjMove==='today'?'הועבר להיום':'הועבר למשימות החודש');}return true;}
 if(ds.bjReview){const e=byId(ds.bjReview);if(e){if(ds.to==='drop')e.status='dropped',save();else if(ds.to==='today')moveTo(e,placeToday(),'migrated');else moveTo(e,placeMonth(thisMonth()),'migrated');refresh();}return true;}
 const a=ds.bj;if(!a)return false;
 if(a==='go-today'){day=null;render();return true;}
 if(a==='go-month'){month=null;render();return true;}
 if(a==='go-future'){tab='future';render();return true;}
 if(a==='close-coll'){coll=null;render();return true;}
 if(a==='key'){showSheet('key');return true;}
 if(a==='review-daily'){showSheet('daily');return true;}
 if(a==='review-monthly'){showSheet('monthly');return true;}
 if(a==='coll-settings'){showSheet('coll',coll);return true;}
 if(a==='delete'){const e=byId(sheetId);if(e&&confirm('למחוק את הרישום? אם הוא פשוט כבר לא רלוונטי, אפשר לחצות אותו במקום.')){data.entries=data.entries.filter(x=>x.id!==e.id);save();closeSheet();render();notify('הרישום נמחק');}return true;}
 if(a==='delete-coll'){const c=data.collections.find(x=>x.id===sheetId);if(c&&confirm(`למחוק את האוסף ״${c.title}״ ואת כל הרישומים שבו?`)){data.collections=data.collections.filter(x=>x.id!==c.id);data.entries=data.entries.filter(x=>!(x.log==='collection'&&x.coll===c.id));coll=null;save();closeSheet();render();notify('האוסף נמחק');}return true;}
 return false;
}
function submit(ev){
 const f=ev.target;
 if(f.classList.contains('bj-add')){ev.preventDefault();const fd=new FormData(f),target=f.dataset.bjTarget,key=f.dataset.bjKey,type=String(fd.get('type')||'task');draftType=type;
  const place=target==='daily'?{log:'daily',date:key}:target==='monthly'?placeMonth(key):target==='future'?placeFuture(key):{log:'collection',coll:key};
  if(add(String(fd.get('text')||''),type,place)){drafts.delete(`${target}|${key}`);render();focusAdd(target,key);}return true;}
 if(f.classList.contains('bj-edit')){ev.preventDefault();const e=byId(f.dataset.id),fd=new FormData(f),text=String(fd.get('text')||'').trim();if(e&&text){e.text=text.slice(0,500);e.type=TYPES.includes(fd.get('type'))?fd.get('type'):e.type;e.sig=SIGS.includes(fd.get('sig'))?fd.get('sig'):'';if(e.type!=='task'&&e.status==='done')e.status='open';save();closeSheet();render();notify('נשמר');}return true;}
 if(f.classList.contains('bj-new-coll')){ev.preventDefault();const title=String(new FormData(f).get('title')||'').trim();if(title){const c={id:uid(),title:title.slice(0,80),created:today(),seq:nextSeq()};data.collections.push(c);save();coll=c.id;render();focusAdd('collection',c.id);}return true;}
 if(f.classList.contains('bj-coll-edit')){ev.preventDefault();const c=data.collections.find(x=>x.id===f.dataset.id),title=String(new FormData(f).get('title')||'').trim();if(c&&title){c.title=title.slice(0,80);save();closeSheet();render();}return true;}
 return false;
}
function change(ev){
 const t=ev.target;
 if(t.dataset?.bjCal){drafts.delete(`cal|${t.dataset.bjCal}`);const v=t.value.trim().slice(0,200);if(v)data.calendar[t.dataset.bjCal]=v;else delete data.calendar[t.dataset.bjCal];save();return true;}
 if(t.dataset?.bjSched&&t.value){const e=byId(t.dataset.bjSched);if(e){moveTo(e,placeFuture(t.value),'scheduled');notify(`תוזמן ל${fmtMonth(t.value,{month:'long'})}`);if(sheetKind==='entry'){closeSheet();render();}else refresh();}return true;}
 if(t.name==='type'&&t.closest('.bj-add')){draftType=t.value;return true;}
 return false;
}
return{
 view,afterRender,click,submit,change,
 reset(){day=null;month=null;},
 data:()=>data,
 validate,
 // remote: data that came from sync, which must not be sent back as a new change.
 restore(j,remote=false){data=validate(j);save(remote);},
};
};
