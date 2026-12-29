const {chromium}=require('playwright-core')
const assert=require('node:assert/strict')
const {pathToFileURL}=require('node:url')
;(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true})
 try{
  const p=await browser.newPage({viewport:{width:390,height:840}})
  const errors=[]
  p.on('pageerror',e=>errors.push(e.message))
  p.on('request',r=>{if(/^https?:/.test(r.url()))errors.push('network')})
  await p.goto(pathToFileURL(process.argv[2]).href)
  await p.setInputFiles('#pictures',process.argv[3])
  await p.evaluate(async()=>{
   const input=$('pictures'),img=await createImageBitmap(input.files[0]),dt=new DataTransfer()
   for(const [y,h] of [[0,1560],[1010,img.height-1010]]){
    const c=document.createElement('canvas');c.width=img.width;c.height=h
    c.getContext('2d').drawImage(img,0,-y)
    dt.items.add(new File([await new Promise(r=>c.toBlob(r))],y+'.png',{type:'image/png'}))
   }
   input.files=dt.files
  })
  await p.click('#scan');await p.waitForSelector('#scan:enabled')
  assert.deepEqual(await p.evaluate(()=>[rows.length,$('total').value,rows.reduce((n,r)=>n+Number(r.value),0),$('total').readOnly,Array.from(document.querySelectorAll('#amounts input')).every(x=>x.readOnly)]),[8,'70000',70000,true,true])
  assert.match(await p.locator('#progress').textContent(),/중복 2행/)
  await p.evaluate(()=>{const dt=new DataTransfer();dt.items.add($('pictures').files[0]);$('pictures').files=dt.files})
  p.on('dialog',d=>d.accept())
  await p.click('#scan');await p.waitForSelector('#scan:enabled')
  assert.equal(await p.evaluate(()=>$('total').readOnly),false)
  await p.evaluate(()=>{
   for(const r of rows)if(!r.value)r.value='0'
   rows.at(-1).value='40000';amounts();$('review').click()
  })
  assert.equal(await p.evaluate(()=>$('total').readOnly),true)
  assert.deepEqual(errors,[])
  console.log('PASS overlap, total, lock, mismatch, correction, offline')
 }finally{await browser.close()}
})()
