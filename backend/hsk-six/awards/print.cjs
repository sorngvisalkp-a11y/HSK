'use strict';
const fs=require('node:fs'),path=require('node:path');
const {createCanvas,loadImage,GlobalFonts,Path2D}=require('@napi-rs/canvas');
const QR=require('qrcode'),{PDFDocument}=require('pdf-lib');
const digits='〇一二三四五六七八九',images={};
let loaded;
async function assets(){
 const html=await fs.promises.readFile(path.join(__dirname,'../HSK-Certificate-Templates.html'),'utf8');
 const art=JSON.parse(html.match(/const art=(\{[^\n]+?\}); const examples=/)[1]);
 // Decode raster PNGs explicitly. Embedded metadata can be misidentified as SVG by loadImage.
 const {PNG}=require(require.resolve('pngjs',{paths:[__dirname,path.dirname(require.resolve('qrcode'))]}));
 for(const key of ['stamp','sign','canal']){
  const bytes=Buffer.from(art[key].split(',')[1],'base64');
  if(!art[key].startsWith('data:image/png;')){images[key]=await loadImage(bytes);continue}
  const {data,width,height}=PNG.sync.read(bytes);
  const canvas=createCanvas(width,height),ctx=canvas.getContext('2d'),pixels=ctx.createImageData(width,height);
  pixels.data.set(data);ctx.putImageData(pixels,0,0);images[key]=canvas;
 }
 for(const f of html.matchAll(/@font-face\{font-family:(\w+);font-weight:(\d+);[^\n]*?base64,([\w+\/=]+)/g)){
   if(!GlobalFonts.register(Buffer.from(f[3],'base64'),'Center'+f[1]+f[2]))throw Error('Missing font '+f[1]);
 }
}
module.exports=async function certificate(r){
 await (loaded ||= assets().catch(e=>{loaded=null;throw e}));
 const c=createCanvas(3508,2480),g=c.getContext('2d');
 paint(r);
 const pdf=await PDFDocument.create();
 pdf.setTitle('HSK Test Center | '+r.id);
 pdf.setAuthor('HSK Test Center');
 const image=await pdf.embedJpg(await c.encode('jpeg',95));
 pdf.addPage([841.89,595.28]).drawImage(image,{x:0,y:0,width:841.89,height:595.28});
 return Buffer.from(await pdf.save());
function zh(n){return n<10?digits[n]:(n>=20?digits[Math.floor(n/10)]:'')+'十'+(n%10?digits[n%10]:'')}
function dateCN(date){const [y,m,d]=date.split('-');return y.replace(/\d/g,n=>digits[n])+'年'+zh(+m)+'月'+zh(+d)+'日'}
function dateEN(date){let [y,m,d]=date.split('-');return +d+' '+['JANUARY','FEBRUARY','MARCH','APRIL','MAY','JUNE','JULY','AUGUST','SEPTEMBER','OCTOBER','NOVEMBER','DECEMBER'][m-1]+' '+y}
function paint(r){
 
 const live=true,n=r.n,navy='#0c4685',gold='#92601a',ink='#172e49',mid=742.5;
 g.setTransform(c.width/1485,0,0,c.height/1050,0,0);
 g.fillStyle='white';g.fillRect(0,0,1485,1050);
 g.drawImage(images.canal,22,727,1441,302);
 g.strokeStyle='#0e407d';g.lineWidth=10;g.strokeRect(17,17,1451,1016);
 g.strokeStyle='#c79947';g.lineWidth=1.8;g.strokeRect(29,29,1427,992);
 for(const [x,y,a,b] of [[0,0,1,1],[1485,0,-1,1],[0,1050,1,-1],[1485,1050,-1,-1]]){
  g.save();g.translate(x,y);g.scale(a,b);g.strokeStyle='#0e407d';g.lineWidth=4;
  g.stroke(new Path2D('M134 21V40H40V134H22M28 55H55V28M40 85H85V40'));g.restore()
 }
 function T(s,x,y,size,ff='Song',w='400',color=ink,space=0,limit=1320,style='normal'){
  g.save();g.font=style+' '+w+' '+size+'px '+'Center'+ff+w+', CenterSong700, CenterKhmer700, CenterCormorant700, serif';
  g.letterSpacing=space+'px';g.textAlign='center';g.fillStyle=color;g.textBaseline='alphabetic';
  let m=g.measureText(s);g.fillText(s,x+space/2,y+(m.actualBoundingBoxAscent-m.actualBoundingBoxDescent)/2,limit);g.restore();
 }
 function line(x,y,xx,color=gold,w=1.6){g.strokeStyle=color;g.lineWidth=w;g.beginPath();g.moveTo(x,y);g.lineTo(xx,y);g.stroke()}
 T('证书编号   '+(live?r.id:'—'),340,82,17,'Metro',700,gold,.7,385);
 T('HSK TEST CENTER',mid,81,27,'Cormorant',700,navy,5.1);
 T('HSK '+n+'   ·   '+r.student,1146,82,17,'Metro',700,gold,1.5,380);
 T('结业证书',mid,172,102,'Brush',400,navy,22);
 T('CERTIFICATE OF COMPLETION',mid,250,26,'Cormorant',700,gold,3.5);
 for(let dir of [-1,1]){
  let a=mid+dir*257,b=mid+dir*365,gradient=g.createLinearGradient(a,250,b,250);
  gradient.addColorStop(0,gold);gradient.addColorStop(1,'#ffffff00');line(a,250,b,gradient);
 }
 T('兹证明',625,316,24,'Song',400,ink,2);T('·',687,317,25,'Cormorant',700,gold);
 T('This is to certify that',817,318,27,'Cormorant',400,ink,.32,260,'italic');
 const cn=r.cn,en=r.en;
 if(cn&&en){T(cn,570,389,59,'Song',700,navy,7,352);g.fillStyle='#caab77';g.fillRect(766,366,1.35,45);T(en,1003,390,35,'Cormorant',700,navy,4.4,425)}
 else T(en||cn||'—',mid,389,cn?59:51,cn?'Song':'Cormorant',700,navy,5,1000);
 if(live){
 T('已通过本中心的 HSK '+digits[n]+'级汉语考试。',mid,470,32,'Song',400,ink,.65);
 T('has passed the HSK Level '+n+' Chinese language examination at this center.',mid,517,30,'Cormorant',400,ink,.3,1200,'italic');
  const q=QR.create(r.qr,{errorCorrectionLevel:'M'}).modules;
  g.save();g.resetTransform();g.fillStyle='#061d34';
  const u=Math.floor(156*c.width/1485/(q.size+8)),qx=Math.round(387.5*c.width/1485-q.size*u/2),qy=Math.round(634*c.height/1050-q.size*u/2);
  for(let i=0;i<q.size;i++)for(let j=0;j<q.size;j++)if(q.get(i,j))g.fillRect(qx+j*u,qy+i*u,u,u);
  g.restore();
  g.save();g.globalCompositeOperation='multiply';g.drawImage(images.stamp,mid-66.5,570,133,133);g.drawImage(images.sign,1037,568,121,128);g.restore();
  line(993.5,706,1201.5);
  for(const [x,cnLabel,enLabel] of [[387.5,'证书核验','CERTIFICATE ID'],[mid,dateCN(r.date),dateEN(r.date)],[1097.5,'中心负责人','CENTER OWNER']]){
    T(cnLabel,x,728,20,'Song',700,ink,x===mid?.4:2,270);T(enLabel,x,757,15.8,'Metro',700,gold,1.7)
  }
 }
}

};
