/* Local-first registers for Google Drive sync. No credentials or network code. */
(function(root){
'use strict';
const clone=v=>JSON.parse(JSON.stringify(v));
const ZERO='0000000000000-000000-seed';
const safeKey=k=>typeof k==='string'&&k.length>0&&k.length<=100&&!['__proto__','prototype','constructor'].includes(k);
const validStamp=s=>typeof s==='string'&&/^\d{13}-\d{6}-[a-zA-Z0-9_-]{1,80}$/.test(s);
const record=()=>Object.create(null);
// Journal registers are optional, so files from devices on an older version still merge.
const JOURNAL=['jentries','jcolls','jcal'];
function empty(){return{schema:1,habits:record(),logs:record(),jentries:record(),jcolls:record(),jcal:record()};}
function check(input){
 if(!input||input.schema!==1||!input.habits||!input.logs||Array.isArray(input.habits)||Array.isArray(input.logs))throw Error('invalid_sync_document');
 const doc=empty();
 for(const type of ['habits','logs']){
  const entries=Object.entries(input[type]);if(entries.length>(type==='habits'?300:50000))throw Error('sync_document_too_large');
  for(const [key,entry]of entries){
   if(!safeKey(key)||!entry||!validStamp(entry.stamp))throw Error('invalid_sync_register');
   if(type==='logs'&&(!/^\d{4}-\d{2}-\d{2}\/.+$/.test(key)||![null,'tiny','full'].includes(entry.value)))throw Error('invalid_sync_log');
   if(type==='habits'&&entry.value!==null&&(!entry.value||entry.value.id!==key))throw Error('invalid_sync_habit');
   doc[type][key]={stamp:entry.stamp,value:clone(entry.value)};
  }
 }
 for(const type of JOURNAL){
  const part=input[type];if(part===undefined)continue;if(!part||typeof part!=='object'||Array.isArray(part))throw Error('invalid_sync_document');
  const entries=Object.entries(part);if(entries.length>(type==='jcolls'?1000:60000))throw Error('sync_document_too_large');
  for(const [key,entry]of entries){
   if(!safeKey(key)||!entry||!validStamp(entry.stamp))throw Error('invalid_sync_register');
   const v=entry.value;
   if(type==='jcal'?!(v===null||(typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(key))):!(v===null||(v&&typeof v==='object'&&!Array.isArray(v)&&v.id===key)))throw Error('invalid_sync_journal');
   doc[type][key]={stamp:entry.stamp,value:clone(v)};
  }
 }
 return doc;
}
function merge(...inputs){const out=empty();for(const input of inputs){const doc=check(input);for(const type of ['habits','logs',...JOURNAL])for(const [key,e]of Object.entries(doc[type])){const old=out[type][key];if(!old||e.stamp>old.stamp||(e.stamp===old.stamp&&JSON.stringify(e.value)<JSON.stringify(old.value)))out[type][key]=e;}}return out;}
function latest(doc){let value=ZERO;for(const type of ['habits','logs',...JOURNAL])for(const e of Object.values(doc[type]))if(e.stamp>value)value=e.stamp;return value;}
function tick(doc,device,now=Date.now()){const last=latest(doc),time=Math.max(now,Number(last.slice(0,13)));const seq=time===Number(last.slice(0,13))?Number(last.slice(14,20))+1:0;return `${String(time+(seq>999999?1:0)).padStart(13,'0')}-${String(seq>999999?0:seq).padStart(6,'0')}-${device}`;}
function stateOf(doc){doc=check(doc);const habits=Object.values(doc.habits).map(e=>e.value).filter(Boolean);const ids=new Set(habits.map(h=>h.id)),logs=record();for(const [key,e]of Object.entries(doc.logs)){if(!e.value)continue;const cut=key.indexOf('/'),day=key.slice(0,cut),id=key.slice(cut+1);if(ids.has(id)){logs[day]??=record();logs[day][id]=e.value;}}const live=type=>Object.values(doc[type]).map(e=>e.value).filter(Boolean),calendar=record();for(const [k,e]of Object.entries(doc.jcal))if(e.value)calendar[k]=e.value;
 return{version:1,habits:clone(habits),logs:clone(logs),journal:{version:1,entries:clone(live('jentries')),collections:clone(live('jcolls')),calendar:clone(calendar)}};}
function capture(doc,state,device,isSeed=()=>false){doc=merge(doc);let clock=latest(doc);const next=()=>{let t=Math.max(Date.now(),Number(clock.slice(0,13))),n=t===Number(clock.slice(0,13))?Number(clock.slice(14,20))+1:0;if(n>999999){t++;n=0;}clock=`${String(t).padStart(13,'0')}-${String(n).padStart(6,'0')}-${device}`;return clock;};const current=new Map(state.habits.map(h=>[h.id,h]));for(const [id,h]of current){const old=doc.habits[id];if(!old||JSON.stringify(old.value)!==JSON.stringify(h))doc.habits[id]={value:clone(h),stamp:!old&&isSeed(h)?ZERO:next()};}
 for(const id of Object.keys(doc.habits))if(!current.has(id)&&doc.habits[id].value!==null)doc.habits[id]={value:null,stamp:next()};
 const incoming=record();for(const [day,logs]of Object.entries(state.logs))for(const [id,value]of Object.entries(logs))incoming[`${day}/${id}`]=value;
 for(const [key,value]of Object.entries(incoming))if(doc.logs[key]?.value!==value)doc.logs[key]={value,stamp:next()};
 for(const key of Object.keys(doc.logs))if(!(key in incoming)&&doc.logs[key].value!==null)doc.logs[key]={value:null,stamp:next()};
 // A state without a journal (an older caller) leaves the journal registers untouched.
 const j=state.journal;if(j){
  const sets={jentries:new Map(j.entries.map(e=>[e.id,e])),jcolls:new Map(j.collections.map(c=>[c.id,c])),jcal:new Map(Object.entries(j.calendar||{}))};
  for(const type of JOURNAL){for(const [key,value]of sets[type]){const old=doc[type][key];if(!old||JSON.stringify(old.value)!==JSON.stringify(value))doc[type][key]={value:clone(value),stamp:next()};}
   for(const key of Object.keys(doc[type]))if(!sets[type].has(key)&&doc[type][key].value!==null)doc[type][key]={value:null,stamp:next()};}
 }
 return doc;
}
root.BecholSyncCore={empty,check,merge,stateOf,capture,ZERO};
})(typeof globalThis==='object'?globalThis:this);
