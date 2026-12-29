import type { Env } from './handlers';
import type { DiscordEmbed } from './types';

const services = ['claude','chatgpt'] as const;
type Service = typeof services[number];
type Fees = { standard:number; premium:number; business:number };
type Entry = { claude:string; chatgpt:string; tier:'standard'|'premium'|'-'; amount:number };
type Input = { month:string; total:number; other:number; fees:Fees; entries:Entry[] };
type Member = { name:string; tier:string; paid:boolean };
type Settlement = { month:string; fees:Fees; members:Record<Service,Member[]>; updated:string; exceptions:number };
type Notice = { cycle:string; channel:string; message:string; embed:DiscordEmbed; fees:Partial<Fees>; seats:Partial<Fees> };

class Invalid extends Error {}
function requireValue(ok:unknown, message:string):asserts ok {
  if(!ok) throw new Invalid(message);
}
function amount(value:unknown){
  return typeof value==='number' && Number.isSafeInteger(value) && value>=0 && value<=1e10;
}
function monthValid(m:string){
  return typeof m==='string' && /^20\d\d-(0[1-9]|1[012])$/.test(m);
}
function alias(value:unknown):asserts value is string {
  requireValue(typeof value==='string' && value.length<=64 && value===value.trim() &&
    !/[\x00-\x1f\x7f]/.test(value),'워크스페이스 이름을 확인하세요.');
}

// Bank names, screenshots and individual bank amounts never enter the saved record.
export function reconcile(input:Input):Settlement {
  requireValue(input && monthValid(input.month) && amount(input.total) && amount(input.other),'월과 합계를 확인하세요.');
  const {standard,premium,business}=input.fees??{};
  requireValue([standard,premium,business].every(amount),'회비를 확인하세요.');
  requireValue(Array.isArray(input.entries)&&input.entries.length>0&&input.entries.length<=200,'명부를 확인하세요.');
  const members:Record<Service,Member[]>={claude:[],chatgpt:[]};
  let sum=input.other,exceptions=input.other?1:0;
  for(const row of input.entries){
    requireValue(row && amount(row.amount),'입금액 오류');
    alias(row.claude);alias(row.chatgpt);
    requireValue(['standard','premium','-'].includes(row.tier)&&!!row.claude===(row.tier!=='-'),'좌석을 연결하세요.');
    const a=row.tier==='-'?0:input.fees[row.tier], b=row.chatgpt?business:0;
    const full=row.amount===a+b;
    if(!full)exceptions++;
    sum+=row.amount;
    for(const s of services){
      const name=row[s];
      if(!name)continue;
      requireValue(!members[s].some(m=>m.name===name),'워크스페이스 이름이 중복됩니다.');
      const due=s==='claude'?a:b;
      // A single exact payment can only be assigned if the two dues differ.
      const paid=full || due===0 || (a>0&&b>0&&a!==b&&row.amount===due);
      members[s].push({name,tier:s==='claude'?row.tier:'business',paid});
    }
  }
  requireValue(sum===input.total,'월 합계가 일치하지 않습니다.');
  requireValue(services.every(s=>members[s].length>0),'두 구독의 명부를 모두 연결하세요.');
  return {month:input.month,fees:{standard,premium,business},members,exceptions,updated:new Date().toISOString()};
}

export function status(list:Member[]){
  const paid=list.filter(m=>m.paid);
  const title='✅ 입금 확인 '+paid.length+' / '+list.length;
  const text=[title,...paid.map(m=>'• '+m.name.replace(/[@*_`<>~|]/g,' '))].join('\n');
  return text.length<=1024?text:title;
}
async function notices(kv:KVNamespace,month:string){
  const keys=await kv.list({prefix:'notice:'+month+':',limit:25});
  requireValue(keys.list_complete,'공지 수가 많습니다. 등록 내역을 확인하세요.');
  const records=await Promise.all(keys.keys.map(k=>kv.get<Notice>(k.name,'json')));
  return records.filter((v):v is Notice=>!!v);
}
function checkNotice(n:Notice,r:Settlement):Service{
  const s=n.cycle.split(':')[0] as Service;
  requireValue(services.includes(s)&&n.cycle.startsWith(s+':'+r.month+'-')&&
    /^\d{1,22}$/.test(n.channel)&&/^\d{1,22}$/.test(n.message),'공지 참조 오류');
  for(const tier of (s==='claude'?['standard','premium']:['business']) as (keyof Fees)[]){
    const count=r.members[s].filter(m=>m.tier===tier).length;
    requireValue(n.seats[tier]===count&&(!count||n.fees[tier]===r.fees[tier]),s+' 공지의 회비 또는 좌석 수와 다릅니다.');
  }
  return s;
}
async function publish(env:Env,r:Settlement,refs:Notice[]){
  const report:Record<Service,{updated:number;failed:number}>={claude:{updated:0,failed:0},chatgpt:{updated:0,failed:0}};
  for(const ref of refs){
    const service=checkNotice(ref,r);
    const embed={...ref.embed,fields:ref.embed.fields?.map(f=>f.name==='현재 입금 현황'?{...f,value:status(r.members[service])}:f)};
    try{
      const res=await fetch('https://discord.com/api/v10/channels/'+ref.channel+'/messages/'+ref.message,{
        method:'PATCH',headers:{Authorization:'Bot '+env.DISCORD_BOT_TOKEN,'Content-Type':'application/json'},
        body:JSON.stringify({embeds:[embed],components:[],allowed_mentions:{parse:[]}})
      });
      if(!res.ok)throw Error();
      report[service].updated++;
    }catch{report[service].failed++}
  }
  return report;
}
const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Referrer-Policy':'no-referrer'};
async function authorized(req:Request,secret?:string){
  if(!secret||secret.length<24)return false;
  const digest=(str:string)=>crypto.subtle.digest('SHA-256',new TextEncoder().encode(str));
  const [given,expected]=await Promise.all([digest(req.headers.get('Authorization')||''),digest('Basic '+btoa('admin:'+secret))]);
  return crypto.subtle.timingSafeEqual(given,expected);
}
export async function admin(req:Request,env:Env):Promise<Response>{
  const url=new URL(req.url);
  if(url.protocol!=='https:'&&!['localhost','127.0.0.1'].includes(url.hostname))return new Response(null,{status:403});
  if(!await authorized(req,env.CONSOLE_PASSWORD))
    return new Response('관리자 인증 필요',{status:401,headers:{...headers,'WWW-Authenticate':'Basic realm="Billing"'}});
  const json=(data:unknown,code=200)=>Response.json(data,{status:code,headers});
  try{
    if(req.method==='GET'&&['/admin','/admin/'].includes(url.pathname)){
      const asset=await env.ASSETS.fetch(new Request(new URL('/console.html',url)));
      return new Response(asset.body,{status:asset.status,headers:{...headers,'Content-Type':'text/html; charset=utf-8'}});
    }
    if(req.method!=='POST'||req.headers.get('Origin')!==url.origin||
      req.headers.get('Content-Type')!=='application/json')return json({error:'요청 거부'},403);
    const raw=await req.text();
    requireValue(raw.length<=64000,'입력 용량 초과');
    const data=JSON.parse(raw);
    requireValue(monthValid(data?.month),'조회 월 오류');
    const kv=env.DEPOSITS_KV,key='settlement:'+data.month;
    const refs=await notices(kv,data.month);
    if(url.pathname==='/admin/fees'){
      const fees:Partial<Fees>={};
      for(const ref of refs){
        for(const tier of ['standard','premium','business'] as const){
          if(!ref.seats[tier])continue;
          requireValue(fees[tier]===undefined||fees[tier]===ref.fees[tier],'공지 간 회비가 다릅니다.');
          fees[tier]=ref.fees[tier];
        }
      }
      return json({fees});
    }
    let result:Settlement;
    if(url.pathname==='/admin/save'){
      result=reconcile(data);
      refs.forEach(n=>checkNotice(n,result));
      await kv.put(key,JSON.stringify(result));
    }else if(url.pathname==='/admin/retry'){
      const prior=await kv.get<Settlement>(key,'json');
      requireValue(prior,'저장된 결과가 없습니다.');
      result=prior;
      refs.forEach(n=>checkNotice(n,result));
    }else return json({error:'경로 오류'},404);
    const report=await publish(env,result,refs);
    return json({saved:true,exceptions:result.exceptions,updated:result.updated,report});
  }catch(e){
    return e instanceof Invalid?json({error:e.message},422):json({error:'요청 형식 또는 KV 저장 상태를 확인하세요.'},500);
  }
}
export async function confirmedStatus(kv:KVNamespace,cycle:string){
  const [service,date]=cycle.split(':') as [Service,string];
  const month=date.slice(0,7);
  const saved=await kv.get<Settlement>('settlement:'+month,'json');
  if(!saved||!(await notices(kv,month)).some(n=>n.cycle===cycle))return '아직 대조된 공지가 없습니다.';
  return status(saved.members[service]);
}
