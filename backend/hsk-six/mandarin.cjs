'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const format='audio-24khz-96kbitrate-mono-mp3';
const xml=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
function clip(level,text){
 const pace=[-8,-17,-13,-10,-7,-4,0][level];
 const voices=['zh-CN-XiaoxiaoNeural','zh-CN-YunxiNeural'];
 const words=text.split('／').map(s=>s.trim()).filter(Boolean);
 if(!words.length||!Number.isInteger(pace))throw Error('Invalid audio item');
 const ssml='<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="zh-CN">'+
   words.map((s,i)=>'<voice name="'+voices[i%2]+'">'+(i?'<break time="380ms"/>':'')+
   '<prosody rate="'+(pace===0?'medium':pace+'%')+'">'+xml(s)+'</prosody></voice>').join('')+'</speak>';
 const file=crypto.createHash('sha256').update(format+ssml).digest('hex')+'.mp3';
 return {file,ssml,chars:words.join('').length};
}
function manifest(papers){
 if(papers.length!==6||papers.some(p=>p.bank.length!==100))throw Error('Expected 6 exams of 100 questions');
 const all=new Map(),demo=clip(0,'你好！欢迎参加汉语考试。／请仔细听，然后选择正确的答案。');
 all.set(demo.file,demo);
 const levels=papers.map((p,i)=>p.bank.map(x=>{
  if(x.g>=(i===0?4:3)&&x.kind!=='input')return null;
  const item=clip(i+1,x.zh);
  all.set(item.file,item);return item;
 }));
 return {levels,all,demo};
}
const dir=path.join(__dirname,'mp3');
function valid(b){return b.length>512 && (b.subarray(0,3).toString()==='ID3'||(b[0]===255&&(b[1]&224)===224))}
function exists(item){
 try{const s=fs.statSync(path.join(dir,item.file));return s.isFile()&&s.size>512}catch{return false}
}
async function synth(item,key,region,request=fetch){
 if(!key||!/^[a-z][a-z0-9]{2,39}$/.test(region||''))throw Error('Check Azure Speech key and region, e.g. southeastasia.');
 const url='https://'+region+'.tts.speech.microsoft.com/cognitiveservices/v1';
 for(let n=0;n<4;n++){
  const r=await request(url,{method:'POST',redirect:'error',signal:AbortSignal.timeout(45000),
   headers:{'Ocp-Apim-Subscription-Key':key,'Content-Type':'application/ssml+xml',
    'X-Microsoft-OutputFormat':format,'User-Agent':'HSKTestCenter'},body:item.ssml});
  if(r.ok){
   const data=Buffer.from(await r.arrayBuffer());
   if(!valid(data))throw Error('Azure returned invalid MP3');
   return data;
  }
  await r.body?.cancel();
  if((r.status!==429&&r.status<500)||n===3)throw Error('Azure HTTP '+r.status+' (401/403: check resource key and region, 429: quota or rate limit)');
  await new Promise(resolve=>setTimeout(resolve,Math.min(60,Number(r.headers.get('retry-after'))||2**(n+1))*1000));
 }
}
async function generate(papers,mode,env=process.env,request=fetch){
 const {levels,all,demo}=manifest(papers);
 const items=[...all.values()];
 const todo=(mode==='--demo'?[demo]:items).filter(x=>!exists(x));
 console.log(levels.flat().filter(Boolean).length+' audio questions. '+items.length+' unique MP3s including demo.');
 console.log('Missing in this run: '+todo.length+' clips, '+todo.reduce((n,x)=>n+x.chars,0)+' text characters (approximate).');
 if(mode==='--check')return;
 if(!['--all','--demo'].includes(mode))throw Error('Choose --check, --demo or --all');
 if(!todo.length)return;
 fs.mkdirSync(dir,{recursive:true});
 let n=0;
 for(const item of todo){
  const data=await synth(item,env.AZURE_SPEECH_KEY?.trim(),env.AZURE_SPEECH_REGION?.trim().toLowerCase(),request);
  const dest=path.join(dir,item.file),tmp=dest+'.'+process.pid+'.part';
  fs.writeFileSync(tmp,data);fs.renameSync(tmp,dest);
  console.log(Math.floor(++n*100/todo.length)+'%  '+n+'/'+todo.length);
  if(n<todo.length)await new Promise(r=>setTimeout(r,350));
 }
}
function mount({router,pool,papers,id}){
 const {demo,levels}=manifest(papers);
 let lastCheck=0,ready;
 function counts(){
  if(!ready||Date.now()-lastCheck>10000){
   ready=levels.map(row=>({ready:row.filter(x=>x&&exists(x)).length,total:row.filter(Boolean).length}));lastCheck=Date.now();
  }
  return ready;
 }
 router.get('/audio/:attempt/:index',async(req,res)=>{
  try{
   const uid=id(req.user?.user_id??req.user?.id),sample=req.params.attempt==='demo';
   const {rows}=await pool.query(`SELECT u.role,a.level FROM public.users u LEFT JOIN hsk6.attempts a
     ON a.user_id=u.user_id AND a.id=$2 AND a.finished_at IS NULL AND a.ends_at>clock_timestamp()
     WHERE u.user_id=$1 AND u.status='active' AND lower(trim(u.role::text)) IN ('student','admin','super_admin')`,
     [uid,sample?null:id(req.params.attempt)]);
   const row=rows[0],idx=req.params.index;
   if(!row||(!sample&&(!row.level||row.role.trim().toLowerCase()!=='student')))return res.sendStatus(403);
   const item=sample?(idx==='0'?demo:null):(/^\d{1,2}$/.test(idx)&&levels[row.level-1]?.[Number(idx)]);
   if(!item)return res.sendStatus(404);
   const data=await fs.promises.readFile(path.join(dir,item.file));
   if(!valid(data))return res.sendStatus(503);
   res.set('Cache-Control','private, no-store').type('audio/mpeg').send(data);
  }catch(e){res.sendStatus(e.code==='ENOENT'?404:e.publicStatus||500)}
 });
 return counts;
}
module.exports={mount,manifest,synth,generate,dir};
if(require.main===module)generate(require('./papers.json'),process.argv[2]).catch(e=>{console.error(e.message);process.exitCode=1});
