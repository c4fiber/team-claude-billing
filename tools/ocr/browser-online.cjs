const {chromium}=require('playwright-core')
const assert=require('node:assert/strict')
;(async()=>{
const browser=await chromium.launch({channel:'chrome',headless:true})
try{
 assert.ok(process.env.CONSOLE_TEST,'local test password required')
 const p=await browser.newPage({httpCredentials:{username:'admin',password:process.env.CONSOLE_TEST},viewport:{width:390,height:844}})
 const requests=[]
 p.on('request',r=>{if(r.url().endsWith('/admin/save'))requests.push(r.postData())})
 p.on('pageerror',e=>console.log(e.message.slice(0,120)))
 await p.goto('http://127.0.0.1:8791/admin')
 await p.evaluate(()=>{
 const dt=new DataTransfer()
 const c=document.createElement('canvas');c.width=1848;c.height=1500
 const ctx=c.getContext('2d')
 ctx.fillStyle='white';ctx.fillRect(0,0,1848,1500)
 ctx.fillStyle='black';ctx.font='bold 60px sans-serif';ctx.textAlign='center';ctx.fillText('70,000원',924,350)
 ctx.font='40px sans-serif'
 for(const [i,n,v] of [[0,'김하늘','30,000원'],[1,'이여름','40,000원']]){
  ctx.textAlign='left';ctx.fillText(n,177,640+200*i)
  ctx.textAlign='right';ctx.fillText(v,1790,661+200*i)
 }
 return new Promise(r=>c.toBlob(b=>{dt.items.add(new File([b],'sample.png',{type:'image/png'}));$('pictures').files=dt.files;r()}))
 })
 await p.evaluate(()=>{
 rows=[{bank:'김하늘',tier:'-',claude:'',chatgpt:'member1',value:''},{bank:'이여름',tier:'standard',claude:'member2',chatgpt:'',value:''}];render()
 $('month').value='2027-01';$('standard').value='40000';$('business').value='30000'
 })
 await p.click('#scan');await p.waitForSelector('#scan:enabled')
 console.log(await p.evaluate(()=>[$('progress').textContent,$('syncStatus').textContent,$('notice').textContent]))
 assert.equal(requests.length,1)
 assert.ok(!requests[0].includes('김하늘')&&!requests[0].includes('이여름'))
 assert.match(await p.locator('#syncStatus').textContent(),/KV 저장됨/)
 await p.click('#retrySync');await p.waitForFunction(()=>$('syncStatus').textContent.includes('KV 저장됨'))
 console.log('PASS Worker + assets + browser OCR + local KV')
}finally{await browser.close()}
})()
