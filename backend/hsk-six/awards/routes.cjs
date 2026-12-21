'use strict';
const {randomBytes}=require('node:crypto');
const schema=require('node:fs').readFileSync(require('node:path').join(__dirname,'schema.sql'),'utf8');
module.exports=function mount({router,route,id,expect,pool}){
 const table='hsk6.certificate_decisions';
 async function init(db){
   if(!(await db.query('SELECT to_regclass($1) AS rel',[table])).rows[0].rel){
     await db.query('SELECT pg_advisory_xact_lock(718386129)');
     if(!(await db.query('SELECT to_regclass($1) AS rel',[table])).rows[0].rel){
       for(const stmt of schema.split(';'))if(stmt.trim())await db.query(stmt);
     }
   }
 }
 // Pending is derived directly from finalized scores, including earlier submissions.
 const source=`FROM hsk6.attempts a JOIN public.users u ON u.user_id=a.user_id
   LEFT JOIN hsk6.certificate_decisions c ON c.attempt_id=a.id AND c.user_id=a.user_id
   WHERE lower(trim(u.role::text))='student' AND (a.finished_at IS NOT NULL OR a.ends_at<=now())`;
 router.get('/awards',route(async({admin,userId,db})=>{
   await init(db);
   const {rows}=await db.query(`SELECT a.id::text AS attempt_id, a.level,a.score,
      COALESCE(a.finished_at,a.ends_at) AS finished_at, u.hsk_id,u.full_name,
      c.serial,c.name_on_pdf,c.name_zh,c.reviewed_at,
      CASE WHEN a.score < 60 OR a.score IS NULL THEN 'failed'
        ELSE COALESCE(c.decision,'pending') END AS status
      ${source} AND (($2::boolean AND a.score>=60) OR (NOT $2::boolean AND a.user_id=$1))
      ORDER BY (c.decision IS NULL) DESC, a.id DESC`,[userId,admin]);
   return {admin,rows};
 }));
 // HSK-certificate-name-v1
 // The shared handler authenticates the active account and opens a transaction.
 router.post('/awards/edit-name',route(async({admin,userId,body,one})=>{
   expect(admin===true,403,'HSK_ADMIN');
   const key=id(body.attempt_id);
   expect(typeof body.name_on_pdf==='string'&&typeof body.name_zh==='string',400,'HSK_NAME');
   const clean=s=>s.normalize('NFC').replace(/\u200b/g,' ').trim().replace(/ +/g,' ');
   const en=clean(body.name_on_pdf),cn=clean(body.name_zh);
   expect(en.length<=120&&/\p{L}/u.test(en)&&/^[\p{L}\p{M} .’'·‐‑-]+$/u.test(en)
     &&/^[\p{Script=Han}· ]{0,18}$/u.test(cn)&&(!cn||/\p{Script=Han}/u.test(cn)),400,'HSK_NAME');
   const existing=await one(`SELECT c.serial,c.name_on_pdf,c.name_zh,c.level,c.student_code,
     to_char(c.reviewed_at AT TIME ZONE 'Asia/Phnom_Penh','YYYY-MM-DD') AS issued
     FROM hsk6.certificate_decisions c
     JOIN hsk6.attempts a ON a.id=c.attempt_id AND a.user_id=c.user_id
       AND a.level=c.level AND a.score=c.score
     WHERE c.attempt_id=$1 AND c.decision='approved' AND a.score>=60
       AND (a.finished_at IS NOT NULL OR a.ends_at<=now())
     FOR UPDATE OF c,a`,[key]);
   expect(existing&&existing.serial===body.serial&&existing.name_on_pdf===body.previous_name
     &&existing.name_zh===body.previous_zh,409,'HSK_CERT_CHANGED');
   // HSK-Muol-Sync-2 — allow Save to refresh an earlier PDF even for an unchanged name.
   const pdf=await require('./print.cjs')({en:en.toUpperCase(),cn,n:existing.level,
     date:existing.issued,id:existing.serial,student:existing.student_code,qr:existing.serial});
   expect(Buffer.isBuffer(pdf)&&pdf.subarray(0,5).toString()==='%PDF-',500,'HSK_PDF');
   const updated=await one(`UPDATE hsk6.certificate_decisions
     SET name_on_pdf=$2,name_zh=$3,pdf=$4
     WHERE attempt_id=$1 AND serial=$5 AND decision='approved'
     RETURNING serial`,[key,en,cn,pdf,existing.serial]);
   expect(updated,409,'HSK_CERT_CHANGED');
   console.info('HSK certificate name update',{attempt:key,admin:userId});
   return {changed:true,serial:updated.serial};
 }));

 router.post('/awards/review',route(async({admin,userId,db,one,body})=>{
   expect(admin,403,'HSK_ADMIN');
   await init(db);
   const key=id(body.attempt_id),action=body.action;
   expect(['approve','reject','revoke'].includes(action),400,'HSK_DECISION');
   const a=await one(`SELECT a.user_id::text,a.score,a.level,u.hsk_id,u.full_name,c.decision,
     to_char(now() AT TIME ZONE 'Asia/Phnom_Penh','YYYY-MM-DD') AS today
     ${source} AND a.id=$1 AND a.score>=60 FOR UPDATE OF a`,[key]);
   expect(a,404,'HSK_NOT_ELIGIBLE');
   if(action==='revoke'){
     const row=await one(`UPDATE hsk6.certificate_decisions SET decision='revoked',revoked_by=$2,revoked_at=now()
       WHERE attempt_id=$1 AND decision='approved' RETURNING decision`,[key,userId]);
     expect(row,409,'HSK_REVIEWED');return row;
   }
   expect(!a.decision,409,'HSK_REVIEWED');
   const approved=action==='approve',en=String(a.full_name||'').trim(),student=String(a.hsk_id||'').trim();
   const cn=approved?String(body.name_zh||'').trim():'';
   expect(!approved || (en && student && en.length<=120 && /^[\p{Script=Han}· ]{0,18}$/u.test(cn)),400,'HSK_NAME');
   const serial=approved?'HSK-'+a.level+'-'+randomBytes(9).toString('hex').toUpperCase():null;
   const pdf=approved?await require('./print.cjs')({en:en.toUpperCase(),cn,n:a.level,date:a.today,
     id:serial,student,qr:serial}):null;
   const result=await one(`INSERT INTO hsk6.certificate_decisions
       (attempt_id,user_id,reviewed_by,decision,serial,name_on_pdf,name_zh,student_code,level,score,pdf)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
       ON CONFLICT (attempt_id) DO NOTHING RETURNING decision,serial`,
       [key,a.user_id,userId,approved?'approved':'rejected',serial,en,cn,student,a.level,a.score,pdf]);
   expect(result,409,'HSK_REVIEWED');
   return result;
 }));
 // Already behind the HSK router's verifyToken. Recheck account and ownership at download time.
 router.get('/awards/:attempt/pdf',async(req,res)=>{
   try{
     const user=id(req.user?.user_id??req.user?.id),key=id(req.params.attempt);
     const r=await pool.query(`SELECT c.serial,c.pdf FROM hsk6.certificate_decisions c
       JOIN hsk6.attempts a ON a.id=c.attempt_id AND a.user_id=c.user_id AND a.level=c.level AND a.score=c.score
       JOIN public.users u ON u.user_id=$1 AND u.status='active'
       WHERE c.attempt_id=$2 AND c.decision='approved' AND a.score>=60
       AND (a.finished_at IS NOT NULL OR a.ends_at<=now())
       AND ((u.user_id=c.user_id AND lower(trim(u.role::text))='student')
        OR lower(trim(u.role::text)) IN ('admin','super_admin'))`,[user,key]);
     const row=r.rows[0];
     if(!row)return res.sendStatus(404);
     res.set('Cache-Control','private, no-store').attachment(row.serial+'.pdf').type('application/pdf').send(Buffer.from(row.pdf));
   }catch(e){if(e.publicStatus||e.code==='42P01')return res.sendStatus(404);
     console.error('Certificate download',e.code||e.message);res.sendStatus(500)}
 });
};
