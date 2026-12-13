const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const app=fs.readFileSync(path.join(__dirname,'..','dist','app.js'),'utf8');

// validate() runs while saved data is loaded, so every constant it reads must be defined first.
// Otherwise loading throws, the app falls back to the starter habits and the next save overwrites the real data.
test('constants used by validate() are defined before saved data loads',()=>{
 const load=app.indexOf('state=saved?validate(');
 assert.ok(load>0,'saved-data load not found');
 const start=app.indexOf('function validate(s){'),end=app.indexOf('\nfunction ',start+1);
 const body=app.slice(start,end);
 // Names validate() declares itself (locals, destructuring, arrow and function parameters) are not outside constants.
 const local=new Set(['s']);
 const add=list=>list.split(',').map(x=>x.trim().split('=')[0].trim()).filter(Boolean).forEach(x=>local.add(x));
 for(const m of body.matchAll(/(?:const|let|var)\s+([A-Za-z_$][\w$]*)/g))local.add(m[1]);
 for(const m of body.matchAll(/(?:const|let|var)\s*[\[{]([^\]}]*)[\]}]/g))add(m[1]);
 for(const m of body.matchAll(/([A-Za-z_$][\w$]*)=>/g))local.add(m[1]);
 for(const m of body.matchAll(/\(([^()]*)\)=>/g))add(m[1]);
 const consts=[...app.matchAll(/\bconst ([A-Za-z_$][\w$]*)=/g)].map(m=>[m[1],m.index]);
 for(const [name,at] of consts){
  if(local.has(name)||(at>start&&at<end))continue;
  if(new RegExp(`(?<![\\w$.])${name.replace(/\$/g,'\\$')}\\b`).test(body))assert.ok(at<load,`${name} is used by validate() but defined after saved data loads`);
 }
});

test('a reminder time survives validation and a bad one is dropped',()=>{
 assert.match(app,/clean\.remind=h\.remind/);
 const re=new RegExp(app.match(/const REMIND_RE=\/(.+?)\/;/)[1]);
 for(const ok of ['00:00','08:05','20:00','23:59'])assert.ok(re.test(ok),ok);
 for(const bad of ['24:00','8:00','20:60','','20:00x'])assert.ok(!re.test(bad),bad);
});
