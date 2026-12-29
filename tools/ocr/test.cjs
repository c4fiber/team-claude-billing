const {test}=require('node:test'), assert=require('node:assert/strict'),fs=require('node:fs')
const base=fs.readFileSync(__dirname+'/base.html','utf8')
const logic=base.match(/<script id="logic">([\s\S]*?)<\/script>/)[1]
const script=fs.readFileSync(__dirname+'/scan.js','utf8')
const combine=new Function(logic+script.slice(0,script.indexOf('async function runScan'))+';return combine')()
const page=(total,...pairs)=>({total,records:pairs.map(([bank,raw])=>({bank,raw}))})
test('overlap once even if commas differ',()=>{
 const result=combine([page('70,000',['A','30,000'],['B','0']),page(null,['B','0'],['C','40,000']),page('70000',['C','40000'])])
 assert.equal(result.overlaps,2);assert.equal(result.total,'70000')
 assert.deepEqual(result.issues,[])
 assert.equal(result.result.reduce((n,r)=>n+Number(r.value),0),70000)
})
test('conflicting row must not be added',()=>{
 const data=combine([page('100',['A','100']),page('100',['A','150'])])
 assert.equal(data.result[0].value,'');assert.equal(data.issues.length,1)
})
test('unknown total, conflicting totals, malformed amounts and homonyms',()=>{
 assert.equal(combine([page(null,['A','20'])]).issues.length,1)
 assert.equal(combine([page('20',['A','20']),page('30',['B','10'])]).total,'')
 assert.ok(combine([page('40',['A','20'],['A','20'])]).issues.length)
 assert.equal(combine([page('20',['A','2O'])]).result[0].value,'')
})
