function bytes(b64){return Uint8Array.from(atob(b64),v=>v.charCodeAt(0))}
async function engine(code){
 const url=URL.createObjectURL(new Blob(['const localFetch=self.fetch.bind(self);self.fetch=async(url,...args)=>String(url).startsWith("data:")?localFetch(url,...args):new Response(Uint8Array.from(atob("'+languages[code]+'"),c=>c.charCodeAt(0)));\n',bytes(binaries[0]),'\n;',bytes(binaries[1])],{type:'text/javascript'}))
 try{
  const w=await Tesseract.createWorker(code,1,{workerPath:url,workerBlobURL:false,cacheMethod:'none'})
  await w.setParameters({tessedit_pageseg_mode:'7',...(code==='eng'?{tessedit_char_whitelist:'0123456789,'}:{})})
  return w
 }finally{URL.revokeObjectURL(url)}
}
function bands(ctx,left,right){
 const w=right-left,h=ctx.canvas.height,d=ctx.getImageData(left,0,w,h).data
 const groups=[]
 for(let y=0;y<h;y++){
  let lo=w,hi=-1
  for(let x=0;x<w;x++){
   const i=4*(y*w+x)
   if(d[i]<106&&d[i+1]<106&&d[i+2]<106){lo=Math.min(lo,x);hi=x}
  }
  if(hi-lo<3)continue
  let g=groups.at(-1)
  if(!g||y-g.b>4){g={a:y,b:y,l:left+lo,r:left+hi};groups.push(g)}
  g.b=y;g.l=Math.min(g.l,left+lo);g.r=Math.max(g.r,left+hi)
 }
 return groups.filter(g=>g.b-g.a>11&&g.b-g.a<105)
}
function piece(canvas,g,cut=0){
 const c=document.createElement('canvas'),w=Math.max(1,g.r-g.l+1-cut),h=g.b-g.a+1
 c.width=w+32;c.height=h+32
 const ctx=c.getContext('2d')
 ctx.fillStyle='white';ctx.fillRect(0,0,c.width,c.height)
 ctx.drawImage(canvas,g.l,g.a,w,h,16,16,w,h)
 return c
}
async function scan(file,kor,eng){
 const bitmap=await createImageBitmap(file)
 const c=document.createElement('canvas')
 c.width=1600;c.height=Math.round(bitmap.height*1600/bitmap.width)
 if(c.height>16000){bitmap.close();throw Error('긴 화면은 나누어 선택하세요.')}
 const ctx=c.getContext('2d',{willReadFrequently:true})
 ctx.drawImage(bitmap,0,0,c.width,c.height);bitmap.close()
 const right=bands(ctx,1060,1590).filter(g=>g.a>54&&g.r>1440&&g.r<1590&&g.r-g.l>25)
 const left=bands(ctx,128,745)
 const middle=bands(ctx,460,1140).filter(g=>Math.abs((g.l+g.r)/2-800)<40&&g.r-g.l>58)
 const records=[]
 async function read(w,g,cut=0){
  const {data}=await w.recognize(piece(c,g,cut))
  return data.text.replace(/\s/g,'')
 }
 for(const g of right){
  const h=g.b-g.a
  const n=left.filter(x=>Math.abs((x.a+x.b-g.a-g.b)/2)<h*1.2&&x.r-x.l>h*1.2&&x.l>130&&x.l<490).sort((x,y)=>Math.abs(x.a-g.a+h*.55)-Math.abs(y.a-g.a+h*.55))[0]
  if(!n||g.a<70)continue
  const bank=await read(kor,n)
  const raw=await read(eng,g,Math.round(h*.92))
  records.push({bank,raw})
 }
 let total=null
 for(const g of middle.filter(g=>g.a<c.height*.65).sort((x,y)=>(y.b-y.a)-(x.b-x.a))){
  const text=await read(kor,g)
  if(/[0-9].*[원왼]$/.test(text)){total=await read(eng,g,Math.round((g.b-g.a)*.92));break}
 }
 return {records,total}
}
function combine(pages){
 const totals=new Set(), members=new Map(), issues=[]
 let overlaps=0
 function parse(v){try{return won(v)}catch{return null}}
 pages.forEach(({records,total},i)=>{
  if(parse(total)!=null)totals.add(parse(total))
  if(!records.length)issues.push((i+1)+'장에 인식된 행이 없습니다.')
  const local=new Set()
  for(const {bank,raw} of records){
   const name=bank.normalize('NFC').trim(),value=parse(raw)
   if(!name){issues.push((i+1)+'장 이름 인식 실패 · '+raw);continue}
   if(local.has(name))issues.push(name+' · 같은 화면에 동명이인, 앱에서 확인 필요')
   local.add(name)
   if(!members.has(name))members.set(name,new Set())
   const values=members.get(name)
   if(values.has(value))overlaps++
   values.add(value)
  }
 })
 const result=[]
 for(const [bank,values] of members){
  const conflict=values.size>1||values.has(null)
  if(conflict)issues.push(bank+' · 금액 확인 '+[...values].map(v=>v??'판독 실패').join(' / '))
  result.push({bank,value:conflict?'':String([...values][0])})
 }
 if(totals.size!==1)issues.push(totals.size?'서로 다른 총액 · '+[...totals].join(' / '):'상단 총액을 확인하세요.')
 return {result,overlaps,issues,total:totals.size===1?String([...totals][0]):''}
}

function lockAmounts(lock){
 window.scanLocked=lock
 for(const x of document.querySelectorAll('#amounts input,#total,#other'))x.readOnly=lock
 $('add').disabled=lock
 for(const x of document.querySelectorAll('#roster button'))x.disabled=lock
}
async function runScan(){
 const files=Array.from($('pictures').files)
 if(!files.length){$('progress').textContent='같은 월의 캡처를 선택하세요.';return}
 if(rows.some(r=>r.value!=='')&&!confirm('기존 금액을 선택한 캡처 묶음으로 교체할까요?'))return
 const pages=[]
 let kor,eng
 const show=s=>$('progress').textContent=s
 $('scan').disabled=true;$('pictures').disabled=true;$('fields').inert=true
 try{
  show('오프라인 인식 준비 중…')
  kor=await engine('kor');eng=await engine('eng')
  for(const file of files){
   show((pages.length+1)+' / '+files.length+'장 인식 중…')
   pages.push(await scan(file,kor,eng))
  }
  const {result,overlaps,issues,total}=combine(pages)
  if(!result.length)throw Error('멤버 행을 찾지 못했습니다. 원본 밝은 화면을 선택하세요.')
  rows=rows.filter(r=>r.bank||r.claude||r.chatgpt).map(r=>({...r,value:''}))
  const known=rows.length>0
  for(const entry of result){
   const found=rows.filter(r=>r.bank===entry.bank)
   if(found.length===1)found[0].value=entry.value
   else if(found.length>1)issues.push(entry.bank+' · 명부 중복으로 배정 보류')
   else{
    if(known)issues.push(entry.bank+' · 명부에 없는 이름')
    rows.push({...entry,claude:'',chatgpt:'',tier:'?'})
   }
  }
  for(const r of rows)if(!result.some(x=>x.bank===r.bank))issues.push(r.bank+' · 캡처에서 누락')
  $('total').value=total;$('other').value=''
  const sum=rows.reduce((n,r)=>n+(won(r.value)??0),0)
  const manual=issues.length>0||total===''||Number(total)!==sum
  render();lockAmounts(!manual)
  $('settings').open=rows.some(r=>r.tier==='?')
  show(files.length+'장 · '+result.length+'명 · 중복 '+overlaps+'행 제외 · '+(manual?'불일치 확인 후 수정 가능':'총액 일치 · 입금액 잠금'))
  $('notice').textContent=issues.join(' / ')
  $('complete').disabled=manual
  $('review').hidden=!manual
  if(!manual&&window.onReconciled)await window.onReconciled()
 }catch(e){show('인식 실패 · '+e.message)}
 finally{kor?.terminate();eng?.terminate();$('fields').inert=false;$('scan').disabled=false;$('pictures').disabled=false}
}
$('scan').onclick=runScan
$('review').onclick=()=>{
 try{
 const sum=rows.reduce((n,r)=>n+(won(r.value)??0),won($('other').value)??0)
 if(won($('total').value)!==sum||rows.some(r=>!r.bank||won(r.value)===null)||new Set(rows.map(r=>r.bank)).size!==rows.length)throw Error('이름 중복·빈칸·총액을 확인하세요. 0원도 직접 입력하세요.')
 lockAmounts(true);$('notice').textContent='수정 합계 일치 · 금액 잠금';$('complete').disabled=false;$('review').hidden=true;$('progress').textContent='수정 확인 완료';update()
 }catch(e){alert(e.message)}
}
function resetScan(){
 lockAmounts(false);awaitingScan();$('rateNote').textContent='실제 공지와 일치하는 금액을 사용하세요.';$('pictures').value='';$('progress').textContent='';$('complete').disabled=true;$('review').hidden=true
}
$('feesFile').onchange=async()=>{
 const file=$('feesFile').files[0];if(!file)return
 try{
  const data=JSON.parse(await file.text())
  const keys=['standard','premium','business']
  if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(data.month)||!keys.every(k=>Number.isSafeInteger(data[k])&&data[k]>=0)||!['claude','chatgpt'].every(k=>data[k].due.startsWith(data.month+'-')))throw Error()
  if($('month').value&&$('month').value!==data.month)throw Error()
  const fixed=data.claude.locked===true&&data.chatgpt.locked===true
  if(!fixed&&!confirm('아직 고정되지 않은 환율이 있습니다. 공지 금액과 직접 비교할 미리보기로 불러올까요?'))return
  $('month').value=data.month
  for(const k of keys)$(k).value=data[k]
  $('rateNote').textContent=fixed?'두 회차 모두 고정 환율 기준 · 공지와 대조하세요.':'잠정 환율 포함 · 실청구 공지와 대조하세요.'
  $('complete').checked=false;update()
 }catch{alert('회비 파일 형식과 선택한 결제월을 확인하세요.')}finally{$('feesFile').value=''}
}

function awaitingScan(){
 window.scanLocked=true
 for(const input of document.querySelectorAll('#amounts input,#total,#other'))input.readOnly=true
 $('complete').disabled=true
}
awaitingScan()
