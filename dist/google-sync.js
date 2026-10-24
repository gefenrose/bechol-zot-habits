/* Google Identity Services + a private, per-device Drive application-data file. */
(function(root){
'use strict';
const META='bechol-zot-google-sync-v1',SCOPE='openid email https://www.googleapis.com/auth/drive.appdata';
const API='https://www.googleapis.com/drive/v3/',UPLOAD='https://www.googleapis.com/upload/drive/v3/';
root.createBecholGoogleSync=function(options){
 const core=root.BecholSyncCore;let token='',expires=0,client=null,busy=false,timer=null,pending=false,stopped=false,revision=0;
 let status={phase:'loading',email:'',lastSync:null,message:'מכינים את החיבור לגוגל…'},meta;
 const normalized=()=>options.validate(options.getState());
 function read(){try{return JSON.parse(localStorage.getItem(META)||'null');}catch{return null;}}
 function write(){localStorage.setItem(META,JSON.stringify(meta));}
 function emit(phase,message){status={...status,phase,message,email:meta?.email||'',lastSync:meta?.lastSync||null};options.onStatus?.(status);}
 const old=read();const device=old?.device||crypto.randomUUID();let recovered=false;
 try{meta={device,owner:old?.owner||'',email:old?.email||'',fileId:old?.fileId||'',lastSync:old?.lastSync||null,lastState:old?.lastState||'',doc:old?.doc?core.check(old.doc):core.empty()};options.validate(core.stateOf(meta.doc));}catch{recovered=true;meta={device,owner:'',email:'',fileId:'',lastSync:null,doc:core.empty()};}
 // Legacy data migrates locally; untouched starter habits never override real edits.
 if(!recovered&&old?.lastState===JSON.stringify(normalized()))options.onRemote(options.validate(core.stateOf(meta.doc)));else meta.doc=core.capture(meta.doc,normalized(),device,options.isSeed);meta.lastState=JSON.stringify(normalized());write();
 function capture(state){const stored=read();if(stored?.owner===meta.owner&&stored?.doc)meta.doc=core.merge(meta.doc,stored.doc);meta.doc=core.capture(meta.doc,options.validate(state),device);revision++;pending=true;meta.lastState=JSON.stringify(options.validate(state));write();if(token)schedule();}
 function schedule(){clearTimeout(timer);if(!stopped)timer=setTimeout(()=>sync().catch(()=>{}),1200);}
 function validToken(){return token&&Date.now()<expires-15000;}
 async function request(url,init={}){if(!validToken())throw Error('expired');const response=await fetch(url,{...init,headers:{...init.headers,Authorization:`Bearer ${token}`},cache:'no-store',signal:AbortSignal.timeout(25000)});if(!response.ok){if(response.status===401)throw Error('expired');if(response.status===429)throw Error('rate_limit');if(response.status===403)throw Error('drive_permission');if(response.status===404)throw Error('missing_file');throw Error('google_unavailable');}return response;}
 async function list(){const files=[];let pageToken='';do{const p=new URLSearchParams({spaces:'appDataFolder',q:"trashed = false and appProperties has { key='app' and value='bechol-zot-v1' }",fields:'files(id,name,appProperties),nextPageToken',pageSize:'100'});if(pageToken)p.set('pageToken',pageToken);const data=await(await request(API+'files?'+p)).json();files.push(...(data.files||[]));pageToken=data.nextPageToken||'';if(files.length>100)throw Error('too_many_devices');}while(pageToken);return files;}
 async function download(id){if(!/^[\w-]+$/.test(id))throw Error('invalid_cloud_data');const response=await request(API+`files/${id}?alt=media`);const text=await response.text();if(text.length>2000000)throw Error('invalid_cloud_data');const doc=core.check(JSON.parse(text));options.validate(core.stateOf(doc));return doc;}
 async function upload(doc){const body=JSON.stringify(doc);if(body.length>2000000)throw Error('sync_document_too_large');if(meta.fileId){try{await request(UPLOAD+`files/${meta.fileId}?uploadType=media`,{method:'PATCH',headers:{'Content-Type':'application/json'},body});return;}catch(e){if(e.message!=='missing_file')throw e;meta.fileId='';}}
 const boundary='bechol_'+crypto.randomUUID().replaceAll('-','');const info={name:`bechol-zot-${device}.json`,mimeType:'application/json',parents:['appDataFolder'],appProperties:{app:'bechol-zot-v1',device}};
 const multipart=`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(info)}\r\n--${boundary}\r\nContent-Type: application/json\r\n\r\n${body}\r\n--${boundary}--`;
 const result=await(await request(UPLOAD+'files?uploadType=multipart&fields=id',{method:'POST',headers:{'Content-Type':`multipart/related; boundary=${boundary}`},body:multipart})).json();if(!/^[\w-]+$/.test(result.id||''))throw Error('invalid_cloud_data');meta.fileId=result.id;write();}
 async function perform(){if(!navigator.onLine){emit('offline','אין חיבור כרגע. השינויים שמורים במכשיר.');return;}if(!validToken()){token='';emit('expired','לחידוש הסנכרון, יש להתחבר שוב לגוגל.');return;}emit('syncing','מסנכרנים את הצעדים הקטנים…');
 try{const stored=read();if(stored?.owner===meta.owner&&stored?.doc)meta.doc=core.merge(meta.doc,stored.doc);const files=await list();const docs=[];for(let i=0;i<files.length;i+=3)docs.push(...await Promise.all(files.slice(i,i+3).map(f=>download(f.id))));
  if(stopped)return;const merged=core.merge(meta.doc,...docs);const next=options.validate(core.stateOf(merged));meta.doc=merged;write();options.onRemote(next);meta.lastState=JSON.stringify(normalized());write();
  // Each device only updates its own file. Concurrent devices cannot overwrite each other.
  const own=files.filter(f=>f.appProperties?.device===device).sort((a,b)=>a.id.localeCompare(b.id));if(own.length)meta.fileId=own[0].id;
  const current=revision;await upload(meta.doc);if(stopped)return;pending=current!==revision;meta.lastSync=new Date().toISOString();write();emit('connected',pending?'השינויים האחרונים ממתינים לסנכרון.':'ההרגלים וההתקדמות מסונכרנים.');if(pending)schedule();
 }catch(e){if(e.message==='expired'){token='';emit('expired','החיבור לגוגל הסתיים. אפשר להתחבר שוב.');}else{const messages={drive_permission:'גוגל לא אישרה גישה לתיקיית האפליקציה. אפשר לנסות להתחבר שוב.',rate_limit:'גוגל מבקשת להמתין מעט. ננסה שוב בהמשך.',invalid_cloud_data:'לא ניתן לקרוא את נתוני הענן. הנתונים במכשיר נשארו שמורים.',invalid_sync_document:'נתוני הענן אינם בפורמט צפוי. הנתונים המקומיים נשמרו.',too_many_devices:'נמצאו יותר מדי קובצי מכשירים. הסנכרון נעצר כדי לשמור על הנתונים.'};emit(navigator.onLine?'error':'offline',messages[e.message]||'הסנכרון לא הושלם. השינויים שמורים במכשיר וננסה שוב.');} }
 }
 async function sync(){if(busy||!token||stopped)return;busy=true;try{if(navigator.locks)await navigator.locks.request('bechol-zot-google-sync',{ifAvailable:true},lock=>lock?perform():undefined);else await perform();}finally{busy=false;}}
 async function connected(response){try{if(response.error||!response.access_token||!google.accounts.oauth2.hasGrantedAllScopes(response,'https://www.googleapis.com/auth/drive.appdata'))throw Error('consent');token=response.access_token;expires=Date.now()+Number(response.expires_in||3600)*1000;
  const profile=await(await request('https://openidconnect.googleapis.com/v1/userinfo')).json();if(!profile.sub||!profile.email)throw Error('profile');
  if(meta.owner&&meta.owner!==profile.sub&&!confirm('נבחר חשבון גוגל אחר. למזג את ההרגלים וההתקדמות שמופיעים במכשיר עם החשבון החדש?')){token='';emit('disconnected','החיבור לחשבון האחר בוטל.');return;}
  if(meta.owner!==profile.sub){meta.fileId='';meta.lastSync=null;}meta.owner=profile.sub;meta.email=profile.email;write();stopped=false;await sync();
 }catch{token='';emit('error','החיבור לגוגל לא הושלם. הנתונים שלך נשארו במכשיר.');}}
 async function init(){if(!options.clientId){emit('unconfigured','החיבור לגוגל עדיין בהגדרה. הנתונים שמורים במכשיר.');return;}
 try{if(!root.google?.accounts?.oauth2){await new Promise((resolve,reject)=>{const script=document.createElement('script');script.src='https://accounts.google.com/gsi/client';script.async=true;script.onload=resolve;script.onerror=reject;document.head.append(script);});}
 client=google.accounts.oauth2.initTokenClient({client_id:options.clientId,scope:SCOPE,include_granted_scopes:false,callback:connected,error_callback:()=>emit('disconnected','חלון גוגל נסגר. אפשר לנסות שוב כשנוח.')});emit('disconnected','חיבור אחד, והצעדים שלך איתך בכל מכשיר.');
 }catch{emit('error','לא ניתן לטעון את גוגל כרגע. אפשר להמשיך בלי חיבור.');}}
 function connect(){if(!client){init();return;}stopped=false;client.requestAccessToken({prompt:'select_account'});}
 function disconnect(){stopped=true;token='';expires=0;clearTimeout(timer);emit('disconnected','הסנכרון במכשיר הזה נותק. הנתונים המקומיים נשמרו.');}
 function panelHTML(esc){const linked=!!token,ready=!!client,working=status.phase==='syncing';const when=status.lastSync?new Intl.DateTimeFormat('he-IL',{dateStyle:'short',timeStyle:'short'}).format(new Date(status.lastSync)):'';return `<h3>ההרגלים שלך, בכל מכשיר</h3><p>חיבור לגוגל מסנכרן הרגלים והתקדמות בתיקיית אפליקציה פרטית ב־Google Drive. אין גישה לקבצים האחרים שלך.</p>${status.email?`<p class="sync-account" dir="ltr">${esc(status.email)}</p>`:''}<p class="sync-message" role="status">${esc(status.message)}</p>${when?`<p class="note">סנכרון אחרון: ${esc(when)}</p>`:''}${linked?`<button class="primary" data-action="sync-now" ${working?'disabled':''}>${working?'מסנכרנים…':'סנכרון עכשיו'}</button><button class="text-button" data-action="sync-disconnect">ניתוק מהמכשיר הזה</button>`:`<button class="primary" data-action="sync-connect" ${!ready?'disabled':''}>חיבור עם Google</button>`}<p class="note">יש להתחבר לאותו חשבון בטלפון ובמחשב. בגוגל החיבור מזוהה בשם Serenity. בזמן חיבור, הסנכרון מתעדכן אוטומטית. גוגל עשויה לבקש התחברות מחדש עם פתיחת היישום או לאחר שפג החיבור.</p>`;}
 root.addEventListener('online',()=>{if(token)sync();else if(!client)init();});document.addEventListener('visibilitychange',()=>{if(!document.hidden&&token)sync();});setInterval(()=>{if(!document.hidden&&token)sync();},60000);
 root.addEventListener('storage',e=>{if(e.key===META){const stored=read();if(stored?.owner!==meta.owner){disconnect();return;}if(stored?.doc){try{meta.doc=core.merge(meta.doc,stored.doc);options.onRemote(options.validate(core.stateOf(meta.doc)));}catch{}}}});
 init();return{capture,connect,disconnect,sync,panelHTML,status:()=>status};
};
})(globalThis);
