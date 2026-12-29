import test from 'node:test';
import assert from 'node:assert/strict';
import {timingSafeEqual, randomUUID} from 'node:crypto';
import {handleInteraction} from './src/handlers';
import {admin,reconcile,confirmedStatus} from './src/settlement';

Object.assign(crypto.subtle,{timingSafeEqual});
const input={month:'2027-01',fees:{standard:100,premium:500,business:120},total:840,other:0,entries:[
  {claude:'A',chatgpt:'A2',tier:'standard',amount:220},
  {claude:'B',chatgpt:'',tier:'premium',amount:500},
  {claude:'',chatgpt:'C',tier:'-',amount:120}
]} as const;
function setup(){
 const map=new Map<string,string>();
 const secret=randomUUID();
 const env:any={CONSOLE_PASSWORD:secret,DEPOSITS_KV:{
   list:async({prefix}:any)=>({keys:[...map.keys()].filter(k=>k.startsWith(prefix)).map(name=>({name})),list_complete:true}),
   get:async(k:string)=>JSON.parse(map.get(k)??'null'),put:async(k:string,v:string)=>map.set(k,v)
 }};
 const request=(path='save',data:any=input,origin='https://local.test')=>admin(new Request('https://local.test/admin/'+path,{
   method:'POST',headers:{Authorization:'Basic '+btoa('admin:'+secret),Origin:origin,'Content-Type':'application/json'},body:JSON.stringify(data)
 }),env);
 for(const message of ['11','12','13']){
  const claude=message!=='13';
  map.set('notice:2027-01:'+message,JSON.stringify({message,channel:'123',cycle:claude?'claude:2027-01-30':'chatgpt:2027-01-27',
   embed:{fields:[{name:'현재 입금 현황',value:'old'}]},fees:input.fees,
   seats:claude?{standard:1,premium:1}:{business:2}}));
 }
 return {map,env,request};
}
test('reject unauthenticated and cross-origin writes',async()=>{
 const {request,env}=setup();
 assert.equal((await admin(new Request('https://local.test/admin'),env)).status,401);
 assert.equal((await request('save',input,'https://another.test')).status,403);
});
test('retired buttons cannot write',async()=>{
 const {env,map}=setup();
 const before=[...map];
 for(const id of ['mark_paid','unmark_paid','mark_paid:claude:2027-01-30:3']){
   const result=await handleInteraction({type:3,user:{id:'1',username:'A'},data:{custom_id:id}} as any,env);
   assert.match(await result.text(),/종료/);
 }
 assert.deepEqual([...map],before);
});
test('ambiguous, split dues and exceptions',()=>{
 const data:any=structuredClone(input);
 data.entries[0].amount=100;data.total=720;
 const saved=reconcile(data);
 assert.equal(saved.members.claude[0].paid,true);assert.equal(saved.members.chatgpt[0].paid,false);
 data.fees.business=100;
 assert.equal(reconcile(data).members.claude[0].paid,false);
 data.entries[0].amount=0;data.total=620;
 assert.equal(reconcile(data).members.chatgpt[0].paid,false);
});
test('reject wrong totals, duplicate users, stale prices before KV',async()=>{
 const {map,request}=setup();
 for(const change of [{total:5},{fees:{...input.fees,standard:90}},{entries:[...input.entries,input.entries[0]],total:1060}]){
  assert.equal((await request('save',{...input,...change})).status,422);
 }
 assert.ok(!map.has('settlement:2027-01'));
});
test('store, edit D-7 + D-3 and ChatGPT, retry without posting new messages',async(t)=>{
 const {map,request,env}=setup();
 const calls:any[]=[];
 t.mock.method(globalThis,'fetch',async(url:string,opts:any)=>{
  assert.equal(opts.method,'PATCH');calls.push(JSON.parse(opts.body));
  return new Response(null,{status:calls.length===1?429:200});
 });
 const result:any=await (await request()).json();
 assert.equal(result.report.claude.failed,1);
 const raw=map.get('settlement:2027-01')!;
 assert.ok(raw&&!raw.includes('amount'));
 assert.equal(calls.length,3);assert.deepEqual(calls[0].components,[]);
 assert.match(calls[2].embeds[0].fields[0].value,/A2/);
 assert.doesNotMatch(calls[0].embeds[0].fields[0].value,/A2/);
 const retry:any=await (await request('retry',{month:input.month})).json();
 assert.equal(retry.report.claude.updated,2);
 assert.equal(raw,map.get('settlement:2027-01'));
 assert.match(await confirmedStatus(env.DEPOSITS_KV,'claude:2027-01-30'),/2 \/ 2/);
});
test('KV only while no channel or registered notice',async()=>{
 const {map,request}=setup();map.clear();
 const result:any=await (await request()).json();
 assert.equal(result.report.chatgpt.updated,0);
 assert.ok(map.has('settlement:2027-01'));
});
