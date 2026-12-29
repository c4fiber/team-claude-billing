// Only a reconciled snapshot leaves the browser. Never serialize the local roster.
function payload(){
 const month=$('month').value, total=won($('total').value),other=won($('other').value)??0
 const fees=Object.fromEntries(['standard','premium','business'].map(k=>[k,won($(k).value)]))
 if(!month||!window.scanLocked||!$('complete').checked||$('complete').disabled||total===null)
  throw Error('조회 월과 캡처 합계, 전체 명단을 먼저 확인하세요.')
 if(other)throw Error('기타 회비가 있습니다. 앱에서 멤버 배정을 먼저 확인하세요.')
 if(new Set(rows.map(r=>r.bank)).size!==rows.length||rows.some(r=>!r.bank||r.tier==='?'||!r.value))
  throw Error('이름 중복, 누락 또는 구독 미연결을 확인하세요.')
 for(const key of Object.keys(fees)){
  if(fees[key]==null&&rows.some(r=>key==='business'?r.chatgpt:r.tier===key))throw Error('좌석별 회비를 입력하세요.')
  fees[key]??=0
 }
 const entries=rows.map(r=>({claude:r.claude,chatgpt:r.chatgpt,tier:r.tier,amount:won(r.value)}))
 if(entries.reduce((n,r)=>n+r.amount,0)!==total)throw Error('합계가 일치하지 않습니다.')
 return {month,fees,total,other,entries}
}
async function send(action){
 const text=$('syncStatus')
 try{
  const data=action==='retry'?{month:$('month').value}:payload()
  if(!data.month)throw Error('조회 월을 선택하세요.')
  $('fields').inert=true;$('scan').disabled=true;$('pictures').disabled=true
  text.textContent='처리 중…'
  const response=await fetch('/admin/'+action,{method:'POST',credentials:'same-origin',
    headers:{'Content-Type':'application/json'},body:JSON.stringify(data)})
  if(response.status===401)throw Error('다시 로그인하세요.')
  const body=await response.json()
  if(!response.ok)throw Error(body.error)
  const describe=([service,r])=>service+' · '+(r.updated+r.failed===0?'등록된 공지 없음':r.updated+'건 반영'+(r.failed?' / '+r.failed+'건 재시도 필요':''))
  text.textContent=[data.month+' KV 저장됨 · 확인 필요 '+body.exceptions+'건',...Object.entries(body.report).map(describe)].join('\n')
 }catch(e){text.textContent='처리 확인 필요 · '+e.message}
 finally{$('fields').inert=false;$('scan').disabled=false;$('pictures').disabled=false}
}
$('complete').addEventListener('change',()=>{if($('complete').checked)send('save')})
$('syncAgain').onclick=()=>send('save')
$('retrySync').onclick=()=>send('retry')
$('month').addEventListener('change',async()=>{
 const month=$('month').value
 if(!month)return
 for(const k of ['standard','premium','business'])$(k).value=''
 $('syncStatus').textContent='공지 회비 조회 중…'
 try{
  const res=await fetch('/admin/fees',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({month})})
  const data=await res.json()
  if(month!==$('month').value)return
  if(!res.ok)throw Error(data.error)
  for(const [k,v] of Object.entries(data.fees))$(k).value=v
  $('syncStatus').textContent='저장된 공지 회비를 적용했습니다. 없는 항목은 직접 입력하거나 회비 파일을 불러오세요.'
  update()
 }catch(e){$('syncStatus').textContent='회비 조회 실패 · '+e.message}
})
window.onReconciled=async()=>{
 if(!$('month').value||rows.some(r=>r.tier==='?')||won($('other').value)){
  $('syncStatus').textContent='조회 월, 명부 연결과 기타 금액을 확인한 후 체크하세요.'
  return
 }
 $('complete').checked=true
 update()
 await send('save')
}
