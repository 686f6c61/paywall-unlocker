const puppeteer=require('puppeteer-core');
const fs=require('fs'),os=require('os'),path=require('path');
const bu=require('./browser');
(async()=>{
const url='https://www.elmundo.es/internacional/2026/12/23/6b2bf478fc6c83350a8b459d.html';
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'em3-'));
const b=await puppeteer.launch({executablePath:bu(),headless:true,userDataDir:profile,defaultViewport:{width:1280,height:900},args:bu.extensionArgs(path.resolve(__dirname,'..'))});
const p=await b.newPage();
await p.goto(url,{waitUntil:'domcontentloaded',timeout:60000});
await new Promise(r=>setTimeout(r,4000));
// ¿qué dice el JSON-LD? ¿articleBody?
const info=await p.evaluate(()=>{
  const ld=[...document.querySelectorAll('script[type="application/ld+json"]')].map(s=>s.textContent);
  let bodyLen=0, free=null, types=[];
  for(const t of ld){ try{ const d=JSON.parse(t); const items=Array.isArray(d)?d:[d,...(d['@graph']||[])]; for(const it of items){ types.push(it['@type']); if(typeof it.articleBody==='string') bodyLen=Math.max(bodyLen,it.articleBody.length); if(typeof it.isAccessibleForFree==='boolean') free=it.isAccessibleForFree; } }catch{} }
  const h=document.documentElement.outerHTML;
  return {types:[...new Set(types)], bodyLen, free, paywallInHtml:/paywall/i.test(h), censored:/censurad|para suscriptores|hazte suscriptor|suscríbete/i.test(document.body.innerText.slice(0,8000))};
});
console.log(JSON.stringify(info));
// probar el AMP directamente
const amp=await b.newPage();
const r=await amp.goto('https://amp.elmundo.es/internacional/2026/12/23/6b2bf478fc6c83350a8b459d.html',{waitUntil:'domcontentloaded',timeout:60000}).catch(e=>({status:()=>'ERR '+e.message.slice(0,40)}));
await new Promise(x=>setTimeout(x,2000));
const ampInfo=await amp.evaluate(()=>{ const c=document.querySelector('div.content'); return {ps:c?c.querySelectorAll('p').length:0, len:c?c.textContent.length:0, isAmp:document.documentElement.hasAttribute('amp')||document.documentElement.hasAttribute('⚡'), bodyStart:(c?.textContent||'').slice(0,80)}; });
console.log('amp', r.status(), JSON.stringify(ampInfo));
await b.close(); fs.rmSync(profile,{recursive:true,force:true});
})();
