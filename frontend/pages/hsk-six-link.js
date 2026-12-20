(()=>{
 'use strict';
 if(document.getElementById('hsk-six-link'))return;
 const dest='/pages/hsk-six.html';
 const link=document.createElement('a');link.id='hsk-six-link';link.href=dest;link.textContent='HSK 1–6 · ប្រឡង';
 link.style.cssText='display:inline-block;padding:10px 16px;background:#105bc4;color:white;border-radius:10px;font:600 15px/1.7 "Noto Sans Khmer",sans-serif;text-decoration:none;margin:10px 0;box-shadow:0 3px 12px #11345522';
 const file=location.pathname.split('/').pop();
 if(file==='admin-dashboard.html'){
  link.href=dest+'?from=admin';
  const nav=document.querySelector('[data-page="exams"]');
  link.textContent='HSK 1–6 · គ្រប់គ្រងវិញ្ញាសា';
  if(nav){nav.after(link);return}
 }else if(file==='dashboard.html'){
  link.href=dest+'?from=student';
  const target=document.getElementById('examsList')||document.querySelector('#exams');
  if(target){target.before(link);return}
 }else if(file==='lesson.html'){
  link.href=dest+'?from=student';
  // Observe the normal completion flag without rewriting any lesson or progress data.
  let done='',waiting=false;
  const token=()=>{for(const k of ['hsk_token','token','authToken','accessToken','jwt']){const v=localStorage.getItem(k)||sessionStorage.getItem(k);if(v?.trim())return v.trim().replace(/^Bearer\s+/i,'')}return ''};
  const panel=document.createElement('div');
  panel.style.cssText='background:white;color:#173854;border:1px solid #c1d5ef;padding:10px 16px;border-radius:12px;position:fixed;right:12px;bottom:14px;box-shadow:0 5px 21px #16385620;z-index:10000;max-width:92vw;font-family:"Noto Sans Khmer",sans-serif';
  const msg=document.createElement('div');msg.setAttribute('role','status');
  const retry=document.createElement('button');retry.textContent='ព្យាយាមម្ដងទៀត';retry.onclick=()=>{done='';sync()};
  const close=document.createElement('button');close.textContent='×';close.style.margin='0 8px';close.onclick=()=>panel.remove();
  panel.append(msg,link,retry,close);
  async function sync(){
   try{
    if(waiting||typeof testSubmitted==='undefined'||!testSubmitted||typeof lesson==='undefined'||!lesson)return;
    const lessonId=String(lesson.lesson_id??lesson.id??new URLSearchParams(location.search).get('id')??'');
    if(!/^\d+$/.test(lessonId)||lessonId===done)return;
    waiting=true;done=lessonId;
    const optionIds=Object.values(typeof selectedAnswers==='object'?selectedAnswers:{}).filter(v=>v!=null&&v!=='').map(String);
    msg.textContent='កំពុងរក្សាទុកការបញ្ចប់មេរៀន…';retry.hidden=link.hidden=true;link.style.display='none';document.body.append(panel);
    const r=await fetch('/api/hsk6/complete',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token()},body:JSON.stringify({lessonId,optionIds}),keepalive:true});
    if(!r.ok)throw Error();
    msg.textContent='បានកត់ត្រាការបញ្ចប់មេរៀន។';link.hidden=false;link.style.display='inline-block';
   }catch{msg.textContent='មិនអាចរក្សាទុកបាន។ ពិនិត្យគណនី និងចម្លើយមេរៀន។';retry.hidden=false}
   finally{waiting=false}
  }
  document.addEventListener('click',()=>setTimeout(sync,0));setInterval(sync,1300);
  return
 }
 link.style.cssText+=';position:fixed;right:16px;bottom:12px;z-index:9900';document.body.append(link);
})();
