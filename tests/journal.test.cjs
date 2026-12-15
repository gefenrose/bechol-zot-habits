const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const plain=x=>JSON.parse(JSON.stringify(x));
function core(){const ctx={};vm.createContext(ctx);vm.runInContext(fs.readFileSync('dist/sync-core.js','utf8'),ctx);return ctx.BecholSyncCore;}
function journal(){
 const store=new Map(),scope={window:{addEventListener:()=>{}},document:{addEventListener:()=>{}},localStorage:{getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v)},crypto:{randomUUID:()=>Math.random().toString(36).slice(2)},Intl,Date,Math,Number,String,JSON,Object,Array,Set,Map,Error};
 vm.createContext(scope);vm.runInContext(fs.readFileSync('dist/journal.js','utf8'),scope);
 const fromKey=k=>new Date(`${k}T12:00:00`);
 return scope.window.createBecholJournal({esc:String,icon:()=>'',fmt:k=>k,shift:k=>k,fromKey,openSheet(){},closeSheet(){},notify(){},render(){},today:()=>'2026-12-15'});
}
const task=(id,seq,extra={})=>({id,type:'task',text:id,status:'open',sig:'',log:'daily',date:'2026-12-15',created:'2026-12-15',seq,...extra});

test('entries keep their creation order whatever order sync delivers them in',()=>{
 const j=journal();
 const v=j.validate({version:1,entries:[task('c',30),task('a',10),task('b',20)],collections:[],calendar:{}});
 assert.deepEqual(plain(v.entries.map(e=>e.id)),['a','b','c']);
});
test('migrated shows < and scheduled shows > (right-to-left, forward is to the left)',()=>{
 const j=journal();j.restore({version:1,entries:[task('m',1,{status:'migrated'}),task('s',2,{status:'scheduled'})],collections:[],calendar:{}});
 const html=j.view();
 assert.match(html,/status-migrated[^]*?<span class="bj-symbol" dir="ltr">&lt;<\/span>/);
 assert.match(html,/status-scheduled[^]*?<span class="bj-symbol" dir="ltr">&gt;<\/span>/);
});
test('sync core: journal edits from two devices both survive, and a state without a journal changes nothing',()=>{
 const c=core(),habits={version:1,habits:[],logs:{}};
 const a=c.capture(c.empty(),{...habits,journal:{version:1,entries:[task('a',1)],collections:[],calendar:{}}},'a');
 const b=c.capture(c.empty(),{...habits,journal:{version:1,entries:[task('b',2)],collections:[],calendar:{'2026-12-01':'x'}}},'b');
 const merged=c.merge(a,b);
 assert.deepEqual(plain(c.stateOf(merged).journal.entries.map(e=>e.id).sort()),['a','b']);
 assert.deepEqual(plain(c.stateOf(c.capture(merged,habits,'a')).journal),plain(c.stateOf(merged).journal));
 assert.deepEqual(plain(c.merge(a,b)),plain(c.merge(b,a)));
});
test('sync core: a file from an older version without journal fields still merges',()=>{
 const c=core(),old={schema:1,habits:{},logs:{}};
 const a=c.capture(c.empty(),{version:1,habits:[],logs:{},journal:{version:1,entries:[task('a',1)],collections:[],calendar:{}}},'a');
 assert.deepEqual(plain(c.stateOf(c.merge(old,a)).journal.entries.map(e=>e.id)),['a']);
});
test('sync core: malformed journal registers fail closed',()=>{
 const c=core();
 assert.throws(()=>c.check({schema:1,habits:{},logs:{},jentries:{a:{stamp:c.ZERO,value:{id:'other'}}}}));
 assert.throws(()=>c.check({schema:1,habits:{},logs:{},jcal:{'not-a-date':{stamp:c.ZERO,value:'x'}}}));
 assert.throws(()=>c.check({schema:1,habits:{},logs:{},jentries:[]}));
});
