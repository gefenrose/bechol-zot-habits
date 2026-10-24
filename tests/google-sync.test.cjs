const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const clone=x=>JSON.parse(JSON.stringify(x));
function setup(){
 const files=new Map();let next=0,allow=true;const contexts=[];
 async function fetch(url,init={}){
  const u=new URL(url);if(u.hostname==='openidconnect.googleapis.com')return Response.json({sub:'account-one',email:'test@example.com'});
  const auth=init.headers?.Authorization;if(!auth)return new Response('',{status:401});
  if(!allow)throw Error('network unavailable');
  if(u.pathname==='/drive/v3/files')return Response.json({files:[...files].map(([id,f])=>({id,appProperties:f.properties}))});
  if(u.pathname==='/upload/drive/v3/files'){
   const parts=init.body.split(/\r\n/);const values=parts.filter(p=>p.startsWith('{')).map(p=>JSON.parse(p));const id='file_'+ ++next;files.set(id,{properties:values[0].appProperties,doc:values[1]});return Response.json({id});
  }
  const id=u.pathname.split('/').at(-1);if(!files.has(id))return new Response('',{status:404});
  if(init.method==='PATCH'){files.get(id).doc=JSON.parse(init.body);return Response.json({id});}
  return Response.json(files.get(id).doc);
 }
 function device(initialMeta=null){let state={version:1,habits:[{id:'read',title:'read',created:'2026-10-24',archived:false}],logs:{}},callback;
  const store=new Map(initialMeta?[['bechol-zot-google-sync-v1',JSON.stringify(initialMeta)]]:[]),listeners={};const scope={console,crypto,fetch,Response,URLSearchParams,AbortSignal,confirm:()=>true,navigator:{onLine:true},setTimeout:()=>1,clearTimeout:()=>{},setInterval:()=>1,localStorage:{getItem:k=>store.get(k)||null,setItem:(k,v)=>store.set(k,v)},addEventListener:(e,f)=>listeners[e]=f,document:{hidden:false,addEventListener:()=>{}},google:{accounts:{oauth2:{hasGrantedAllScopes:()=>true,initTokenClient:cfg=>{callback=cfg.callback;return{requestAccessToken:()=>{}};}}}}};
  vm.createContext(scope);for(const file of ['sync-core.js','google-sync.js'])vm.runInContext(fs.readFileSync('dist/'+file,'utf8'),scope);
  const validate=s=>clone(s);let publishedHTML="",api;api=scope.createBecholGoogleSync({clientId:'test.apps.googleusercontent.com',getState:()=>state,validate,isSeed:()=>true,onRemote:s=>state=clone(s),onStatus:status=>{if(api&&status.phase==='connected')publishedHTML=api.panelHTML(String);}});
  const d={api,get:()=>clone(state),set:s=>{state=clone(s);api.capture(state);},login:()=>callback({access_token:'test-only-token',expires_in:3600}),status:()=>api.status(),published:()=>publishedHTML,scope};contexts.push(d);return d;
 }
 return {device,files,setOnline:online=>{allow=online;for(const c of contexts)c.scope.navigator.onLine=online;}};
}
test('two independent devices exchange completions through per-device Drive files',async()=>{
 const f=setup(),phone=f.device(),computer=f.device();await phone.login();await computer.login();
 let state=phone.get();state.logs={'2026-10-24':{read:'tiny'}};phone.set(state);await phone.api.sync();await computer.api.sync();
 assert.deepEqual(computer.get().logs,{'2026-10-24':{read:'tiny'}});assert.equal(f.files.size,2);
 state=computer.get();delete state.logs['2026-10-24'].read;computer.set(state);await computer.api.sync();await phone.api.sync();assert.deepEqual(phone.get().logs,{});
});
test('offline edits remain local and merge on the next successful connection',async()=>{
 const f=setup(),phone=f.device(),computer=f.device();await phone.login();await computer.login();f.setOnline(false);
 const s=phone.get();s.logs={'2026-10-24':{read:'full'}};phone.set(s);await phone.api.sync();assert.equal(phone.status().phase,'offline');assert.equal(phone.get().logs['2026-10-24'].read,'full');
 f.setOnline(true);await phone.api.sync();await computer.api.sync();assert.equal(computer.get().logs['2026-10-24'].read,'full');
});
test('tokens are kept in memory and are not written to local storage',async()=>{
 const f=setup(),phone=f.device();await phone.login();phone.api.disconnect();assert.equal(phone.status().phase,'disconnected');
 assert.equal(phone.scope.localStorage.getItem('bechol-zot-google-sync-v1').includes('test-only-token'),false);
});

test('corrupt sync metadata never clears the device habit data',()=>{
 const f=setup();const seed={version:1,habits:[{id:'read',title:'read',created:'2026-10-24',archived:false}],logs:{}};
 const phone=f.device({device:'a',lastState:JSON.stringify(seed),doc:{schema:2,habits:{},logs:{}}});
 assert.equal(phone.get().habits.length,1);
});

test('the manual sync button is enabled when the successful result is published',async()=>{
 const f=setup(),phone=f.device();await phone.login();
 assert.ok(phone.published().includes('>סנכרון עכשיו</button>'));
 assert.ok(!phone.published().includes('data-action="sync-now" disabled'));
});
