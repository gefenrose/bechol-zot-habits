const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const context={};vm.createContext(context);vm.runInContext(fs.readFileSync('dist/sync-core.js','utf8'),context);const c=context.BecholSyncCore;
const habit=(title='לקרוא')=>({id:'read',title,created:'2026-10-24',archived:false});
const state=(logs={},habits=[habit()])=>({version:1,habits,logs});
const plain=x=>JSON.parse(JSON.stringify(x));
test('independent offline completions from two devices are both preserved',()=>{
 const base=c.capture(c.empty(),state(),'a',()=>true);
 const phone=c.capture(base,state({'2026-10-24':{read:'tiny'}}),'a');
 const computer=c.capture(base,state({'2026-10-23':{read:'full'}}),'b');
 const merged=c.stateOf(c.merge(phone,computer));
 assert.deepEqual(plain(merged.logs),{'2026-10-24':{read:'tiny'},'2026-10-23':{read:'full'}});
 assert.deepEqual(plain(c.merge(phone,computer)),plain(c.merge(computer,phone)));
});
test('undo remains a tombstone and does not reappear from a stale device',()=>{
 let doc=c.capture(c.empty(),state({'2026-10-24':{read:'full'}}),'a');
 const stale=plain(doc);doc=c.capture(doc,state(),'a');
 assert.deepEqual(plain(c.stateOf(c.merge(stale,doc)).logs),{});
});
test('new-device starter defaults do not overwrite an edited cloud habit',()=>{
 const remote=c.capture(c.empty(),state({},[habit('ההרגל האישי שלי')]),'old');
 const fresh=c.capture(c.empty(),state(),'fresh',()=>true);
 assert.equal(c.stateOf(c.merge(remote,fresh)).habits[0].title,'ההרגל האישי שלי');
});
test('archiving and backup replacement preserve deletion intent',()=>{
 const base=c.capture(c.empty(),state(),'a');
 const archived=c.capture(base,state({},[{...habit(),archived:true}]),'a');
 assert.equal(c.stateOf(c.merge(base,archived)).habits[0].archived,true);
 const removed=c.capture(archived,state({},[]),'a');
 assert.equal(c.stateOf(c.merge(base,removed)).habits.length,0);
});
test('malformed records fail closed',()=>{
 assert.throws(()=>c.check({schema:1,habits:{read:{stamp:'yesterday',value:habit()}},logs:{}}));
 assert.throws(()=>c.check({schema:1,habits:{},logs:{'2026-10-24/read':{stamp:c.ZERO,value:'surprise'}}}));
});
test('repeated downloads are idempotent and do not duplicate habits',()=>{
 const doc=c.capture(c.empty(),state({'2026-10-24':{read:'full'}}),'a');
 const merged=c.merge(doc,doc,doc);
 assert.equal(c.stateOf(merged).habits.length,1);
 assert.deepEqual(plain(merged),plain(doc));
});
