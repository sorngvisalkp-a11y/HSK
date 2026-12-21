
'use strict';

// =====================================================
// HSK TEST CENTER - COMPLETE HSK 1-6 BACKEND
// 3 EXAM ATTEMPTS PER STUDENT PER LEVEL
// Admin Approval + Student Learning + Exam Grading
// =====================================================

const express = require('express');
const router = express.Router();

const pool = require('../db');
const { verifyToken } = require('../middleware/authMiddleware');
const papers = require('./papers.json');

const VALID_LEVELS = [1, 2, 3, 4, 5, 6];
const MAX_ATTEMPTS = 3;

const plain = value =>
    value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value);

function expect(condition, status = 400, message = 'Invalid request') {
    if (!condition) {
        throw Object.assign(new Error(message), {
            publicStatus: status
        });
    }
}

function id(value) {
    const valueString = String(value ?? '');

    expect(
        /^[1-9]\d{0,18}$/.test(valueString) &&
        BigInt(valueString) <= 9223372036854775807n
    );

    return valueString;
}

function level(value) {
    expect(
        Number.isInteger(value) &&
        VALID_LEVELS.includes(value)
    );

    return value;
}

const normalize = value =>
    value.normalize('NFKC').replace(/[\s，。？！、,.!?]/gu, '');


// =====================================================
// 1. AUTOMATIC EXAM GRADING
// =====================================================

function grade(levelNumber, payload) {

    expect(
        plain(payload) &&
        plain(payload.answers) &&
        plain(payload.orders) &&
        plain(payload.flags)
    );

    const exam = papers[levelNumber - 1];

    expect(exam && Array.isArray(exam.bank), 500);

    const work = {
        answers: {},
        orders: {},
        flags: {},
        assisted: payload.assisted === true,
        at: payload.at
    };

    expect(
        Number.isInteger(work.at) &&
        work.at >= 0 &&
        work.at < 100
    );

    let score = 0;

    exam.bank.forEach((question, index) => {

        if (payload.flags[index] === true) {
            work.flags[index] = true;
        }

        let answer = payload.answers[index];

        if (question.kind === 'sort') {

            const sequence = payload.orders[index] ?? [];

            expect(
                Array.isArray(sequence) &&
                sequence.length <= question.tokens.length &&
                new Set(sequence).size === sequence.length &&
                sequence.every(
                    item =>
                        Number.isInteger(item) &&
                        item >= 0 &&
                        item < question.tokens.length
                )
            );

            work.orders[index] = sequence;

            if (!sequence.length) return;

            answer = question.zh +
                sequence.map(item => question.tokens[item]).join('');

        } else if (answer == null) {
            return;
        }

        if (question.kind) {

            expect(
                typeof answer === 'string' &&
                answer.length < 150 &&
                !answer.includes('\0')
            );

            const accepted = [
                question.a,
                ...(question.alts || [])
            ];

            if (
                accepted.some(
                    item => normalize(item) === normalize(answer)
                )
            ) {
                score++;
            }

        } else {

            expect(
                Number.isInteger(answer) &&
                answer >= 0 &&
                answer < question.opts.length
            );

            if (answer === question.a) score++;
        }

        work.answers[index] = answer;
    });

    return { work, score };
}


// =====================================================
// 2. SECURITY AND RESPONSE HEADERS
// =====================================================

router.use((req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    next();
});

router.use(verifyToken);


// =====================================================
// 3. COMMON DATABASE HANDLER
// =====================================================

function route(handler) {

    return async (req, res) => {

        let db;
        let transactionStarted = false;

        try {

            const verifiedId =
                req.user?.user_id ?? req.user?.id;

            expect(
                verifiedId != null &&
                /^[1-9]\d{0,18}$/.test(String(verifiedId)),
                401,
                'HSK_ID'
            );

            const userId = id(verifiedId);

            db = await pool.connect();

            await db.query('BEGIN');
            transactionStarted = true;

            const one = async (sql, params = []) => {
                const result = await db.query(sql, params);
                return result.rows[0] || null;
            };

            const user = await one(
                `SELECT user_id, role, status
                 FROM public.users
                 WHERE user_id = $1
                 FOR UPDATE`,
                [userId]
            );

            expect(user, 403, 'HSK_ACCOUNT');
            expect(user.status === 'active', 403, 'HSK_STATUS');

            const role = String(user.role || '')
                .trim()
                .toLowerCase();

            const admin = [
                'admin',
                'super_admin'
            ].includes(role);

            expect(
                admin || role === 'student',
                403,
                'HSK_ROLE'
            );

            const data = await handler({
                db,
                userId,
                admin,
                one,
                body: req.body || {}
            });

            await db.query('COMMIT');
            transactionStarted = false;

            return res.json({
                success: true,
                ...data
            });

        } catch (error) {

            if (db && transactionStarted) {
                await db.query('ROLLBACK').catch(() => {});
                transactionStarted = false;
            }

            if (!error.publicStatus) {
                console.error(
                    'HSK SIX BACKEND ERROR:',
                    error.code || error.message
                );
            }

            if (error.code === '23505') {
                return res.status(409).json({
                    success: false,
                    code: 'HSK_ATTEMPT_CONFLICT',
                    message: 'Exam attempt conflict. Please refresh and try again.'
                });
            }

            const code =
                error.publicStatus &&
                /^HSK_[A-Z_]+$/.test(error.message)
                    ? error.message
                    : error.code === '42501'
                        ? 'HSK_DATABASE'
                        : error.code === '42P01'
                            ? 'HSK_SCHEMA'
                            : undefined;

            return res.status(error.publicStatus || 500).json({
                success: false,
                code,
                message: error.publicStatus
                    ? error.message
                    : 'Check HSK database setup and backend logs.'
            });

        } finally {

            if (db) db.release();
        }
    };
}


// =====================================================
// 4. LESSON ELIGIBILITY
// =====================================================

const eligibility = `
    SELECT (SELECT count(*)::int FROM hsk6.course30 lc WHERE lc.user_id=$1 AND lc.lesson BETWEEN (p.level-1)*5 AND p.level*5-1) AS course_count, 
        p.level,
        p.level_id::text,
        p.enabled, p.minutes, COALESCE((to_jsonb(p)->>'direct_access')::boolean,false) AS direct_access,

EXISTS (
    SELECT 1
    FROM hsk6.exam_access_requests ar
    WHERE ar.user_id = $1
      AND ar.level = p.level
      AND ar.status = 'approved'
) AS approved,

        COUNT(DISTINCT l.lesson_id)::int AS total,

        COUNT(DISTINCT c.lesson_id)::int AS completed,

        MIN(l.title) AS sample

    FROM hsk6.papers p

    LEFT JOIN public.lessons l
        ON l.level_id = p.level_id
       AND l.status = 'published'

    LEFT JOIN hsk6.completed c
        ON c.lesson_id = l.lesson_id
       AND c.user_id = $1
`;


// =====================================================
// 5. OVERVIEW
// GET /api/hsk6/overview
// =====================================================

router.get('/overview', route(async ({
    db,
    userId,
    admin
}) => {

    const list = (
        await db.query(
            eligibility +
            ` GROUP BY p.level
              ORDER BY p.level`,
            [userId]
        )
    ).rows;

    const recent = (
        await db.query(
            `SELECT
                a.id::text,
                a.user_id::text,
                a.level,
                a.started_at,
                a.ends_at,
                a.finished_at,

                CASE
                    WHEN a.finished_at IS NOT NULL
                      OR a.ends_at <= clock_timestamp()
                    THEN a.score
                END AS score,

                (a.work->>'assisted') = 'true' AS assisted

             FROM hsk6.attempts a

             WHERE $2::boolean OR a.user_id = $1

             ORDER BY a.id DESC
             LIMIT 60`,
            [userId, admin]
        )
    ).rows;

    const usage = await db.query(
        `SELECT
            level,
            COUNT(*)::int AS attempts_used
         FROM hsk6.attempts
         WHERE user_id = $1
         GROUP BY level`,
        [userId]
    );

    const attempts = {};

    for (const item of usage.rows) {
        attempts[item.level] = {
            used: item.attempts_used,
            remaining: Math.max(
                0,
                MAX_ATTEMPTS - item.attempts_used
            ),
            maximum: MAX_ATTEMPTS
        };
    }

    return {
        admin,
        list,
        recent, attempts, maximum: MAX_ATTEMPTS, audioCounts: mp3Counts() };
}));


// =====================================================
// 6. ADMIN PUBLISH / DISABLE EXAM
// POST /api/hsk6/publish
// =====================================================

// Direct access requires an explicit administrator decision. Existing individual grants remain valid.
router.post('/publish',route(async({admin,body,db,one})=>{
    expect(admin,403,'HSK_ADMIN');
    const all=body.all===true,selected=all?VALID_LEVELS:[level(body.level)];
    expect(typeof body.enabled==='boolean'&&(!all||body.enabled===true&&body.direct===true));
    expect(!body.direct||body.direct===true&&body.enabled);
    const direct=body.direct===true;
    const column=await one(`SELECT 1 FROM information_schema.columns WHERE table_schema='hsk6'
       AND table_name='papers' AND column_name='direct_access'`);
    if(!column)await db.query('ALTER TABLE hsk6.papers ADD COLUMN IF NOT EXISTS direct_access boolean NOT NULL DEFAULT false');
    const changed=await db.query(`UPDATE hsk6.papers SET enabled=$1,direct_access=$2
        WHERE level=ANY($3::smallint[]) RETURNING level`,[body.enabled,direct,selected]);
    expect(changed.rows.length===selected.length,409,'HSK_PAPER');
    return {levels:selected,enabled:body.enabled,direct};
}));

// Record lesson completion
router.post('/complete', route(async ({
    userId,
    admin,
    body,
    one,
    db
}) => {

    expect(!admin, 403, 'HSK_STUDENT');

    const lessonId = id(body.lessonId);

    const lesson = await one(
        `SELECT lesson_id
         FROM public.lessons
         WHERE lesson_id = $1
           AND status = 'published'`,
        [lessonId]
    );

    expect(lesson, 404, 'HSK_LESSON');

    expect(
        Array.isArray(body.optionIds) &&
        body.optionIds.length <= 2000
    );

    const options = (
        await db.query(
            `SELECT
                e.exercise_id::text AS exercise,
                o.option_id::text AS choice

             FROM public.lesson_exercises e

             JOIN public.lesson_exercise_options o
                ON o.exercise_id = e.exercise_id

             WHERE e.lesson_id = $1
               AND e.status = 'active'
               AND e.exercise_type = 'multiple_choice'`,
            [lessonId]
        )
    ).rows;

    const selected = new Set(
        body.optionIds.map(id)
    );

    const seen = new Set(
        options
            .filter(option => selected.has(option.choice))
            .map(option => option.exercise)
    );

    expect(
        seen.size === new Set(
            options.map(option => option.exercise)
        ).size &&
        seen.size === selected.size,
        422,
        'Complete all active lesson questions'
    );

    await db.query(
        `INSERT INTO hsk6.completed
            (user_id, lesson_id)
         VALUES ($1, $2)
         ON CONFLICT DO NOTHING`,
        [userId, lessonId]
    );

    return {
        completed: true,
        lesson_id: lessonId
    };
}));


// =====================================================
// 8. EXAM VIEW
// =====================================================

async function view(attempt, one) {

    const exam = papers[attempt.level - 1];

    expect(exam, 500, 'HSK_PAPER_CONFIG');

    const now = await one(
        'SELECT clock_timestamp() AS time'
    );

    const finished = attempt.finished_at !== null;

    const bank = finished
        ? exam.bank
        : exam.bank.map(
            ({ a, why, alts, ...question }) => question
        );

    return {
        id: String(attempt.id),
        level: attempt.level,
        work: attempt.work,
        revision: attempt.revision,
        start: attempt.started_at,
        end: attempt.ends_at,
        finished: attempt.finished_at,
        score: finished ? attempt.score : null,
        now: now.time,
        parts: exam.parts,
        desc: exam.desc,
        bank
    };
}


// =====================================================
// 9. STUDENT OPEN / RESUME EXAM
// POST /api/hsk6/open
//
// RULES:
// - Admin approval OR completed lessons
// - Paper must be enabled
// - Maximum 3 attempts per student per level
// - Active exam can be resumed
// =====================================================

router.post('/open', route(async ({
    userId,
    admin,
    one,
    db,
    body
}) => {

    const examLevel = level(body.level);

    expect(!admin, 403, 'HSK_STUDENT');

    // ==========================================
    // A. RESUME EXISTING EXAM
    // ==========================================

    if (body.id != null) {

        const existing = await one(
            `SELECT *
             FROM hsk6.attempts
             WHERE id = $1
               AND user_id = $2
               AND level = $3
             FOR UPDATE`,
            [
                id(body.id),
                userId,
                examLevel
            ]
        );

        expect(existing, 404, 'HSK_ATTEMPT');

        const expired = await one(
            `UPDATE hsk6.attempts
             SET finished_at = ends_at
             WHERE id = $1
               AND finished_at IS NULL
               AND ends_at <= clock_timestamp()
             RETURNING *`,
            [existing.id]
        );

        const current = expired || existing;

        const usage = await one(
            `SELECT COUNT(*)::int AS total
             FROM hsk6.attempts
             WHERE user_id = $1
               AND level = $2`,
            [userId, examLevel]
        );

        const used = Number(usage.total || 0);

        return {
            ...(await view(current, one)),
            attempts_used: used,
            attempts_remaining: Math.max(0, MAX_ATTEMPTS - used),
            max_attempts: MAX_ATTEMPTS,
            resumed: !current.finished_at
        };
    }

    // ==========================================
    // B. CLOSE EXPIRED ATTEMPTS
    // ==========================================

    await db.query(
        `UPDATE hsk6.attempts
         SET finished_at = ends_at
         WHERE user_id = $1
           AND level = $2
           AND finished_at IS NULL
           AND ends_at <= clock_timestamp()`,
        [userId, examLevel]
    );

    // ==========================================
    // C. CHECK ACTIVE EXAM
    // ==========================================

    const active = await one(
        `SELECT *
         FROM hsk6.attempts
         WHERE user_id = $1
           AND level = $2
           AND finished_at IS NULL
           AND ends_at > clock_timestamp()
         ORDER BY id DESC
         LIMIT 1
         FOR UPDATE`,
        [userId, examLevel]
    );

    const usage = await one(
        `SELECT COUNT(*)::int AS total
         FROM hsk6.attempts
         WHERE user_id = $1
           AND level = $2`,
        [userId, examLevel]
    );

    const attemptsUsed = Number(usage.total || 0);

    if (active) {

        return {
            ...(await view(active, one)),
            attempts_used: attemptsUsed,
            attempts_remaining: Math.max(
                0,
                MAX_ATTEMPTS - attemptsUsed
            ),
            max_attempts: MAX_ATTEMPTS,
            resumed: true
        };
    }

    // ==========================================
    // D. CHECK MAXIMUM ATTEMPTS
    // ==========================================

    expect(
        attemptsUsed < MAX_ATTEMPTS,
        409,
        'HSK_ATTEMPTS_USED'
    );

    // ==========================================
    // E. CHECK ENABLED PAPER
    // ==========================================

    const paper = await one(
        `SELECT level, level_id, minutes, enabled
         FROM hsk6.papers
         WHERE level = $1
         FOR SHARE`,
        [examLevel]
    );

    expect(paper, 404, 'HSK_PAPER');

    

    // ==========================================
    // F. CHECK LESSON COMPLETION
    // ==========================================

    const gate = await one(
        eligibility +
        ` WHERE p.level = $2
          GROUP BY p.level`,
        [userId, examLevel]
    );

        const lessonsCompleted = (Number(gate?.course_count)===5 || (Number(gate?.total)>0 && Number(gate.completed)===Number(gate.total)));
    expect(gate?.approved===true || (paper.enabled===true &&
        (gate?.direct_access===true || lessonsCompleted)),403,'HSK_LOCKED');

const duration = Number(paper.minutes);

    expect(
        Number.isInteger(duration) &&
        duration > 0 &&
        duration <= 1440,
        500,
        'HSK_DURATION'
    );

    // ==========================================
    // I. CREATE NEW ATTEMPT
    // ==========================================

    const attempt = await one(
        `INSERT INTO hsk6.attempts
            (
                user_id,
                level,
                ends_at
            )
         VALUES (
                $1,
                $2,
                clock_timestamp() +
                ($3::int * INTERVAL '1 minute')
         )
         RETURNING *`,
        [
            userId,
            examLevel,
            duration
        ]
    );

    const usedNow = attemptsUsed + 1;

    return {
        ...(await view(attempt, one)),
        duration_minutes: duration,
        attempts_used: usedNow,
        attempts_remaining: MAX_ATTEMPTS - usedNow,
        max_attempts: MAX_ATTEMPTS,
        resumed: false
    };

}));


// =====================================================
// 10. SAVE ANSWERS / FINISH EXAM
// POST /api/hsk6/save
// =====================================================

router.post('/save', route(async ({
    userId,
    admin,
    body,
    one
}) => {

    expect(!admin, 403, 'HSK_STUDENT');

    const attemptId = id(body.id);

    const attempt = await one(
        `SELECT *
         FROM hsk6.attempts
         WHERE id = $1
           AND user_id = $2
         FOR UPDATE`,
        [attemptId, userId]
    );

    expect(attempt, 404, 'HSK_ATTEMPT');

    // Already finished
    if (attempt.finished_at !== null) {
        return view(attempt, one);
    }

    // Time expired
    const expired = await one(
        `UPDATE hsk6.attempts
         SET finished_at = ends_at
         WHERE id = $1
           AND ends_at <= clock_timestamp()
         RETURNING *`,
        [attempt.id]
    );

    if (expired) {
        return view(expired, one);
    }

    // Check revision
    expect(
        attempt.revision === body.revision,
        409,
        'Reload to recover the last saved version.'
    );

    const result = grade(
        attempt.level,
        body.work
    );

    result.work.assisted =
        result.work.assisted ||
        attempt.work?.assisted === true;

    const updated = await one(
        `UPDATE hsk6.attempts

         SET
            score = $1,
            work = $2,
            revision = revision + 1,

            finished_at =
                CASE
                    WHEN $3::boolean
                    THEN clock_timestamp()
                    ELSE NULL
                END

         WHERE id = $4
           AND ends_at > clock_timestamp()

         RETURNING *`,
        [
            result.score,
            JSON.stringify(result.work),
            body.finish === true,
            attempt.id
        ]
    );

    if (!updated) {

        const timedOut = await one(
            `UPDATE hsk6.attempts
             SET finished_at = ends_at
             WHERE id = $1
             RETURNING *`,
            [attempt.id]
        );

        return view(timedOut, one);
    }

    if (updated.finished_at !== null) {
        return view(updated, one);
    }

    return {
        saved: true,
        revision: updated.revision,
        finished: false
    };
}));


// =====================================================
// 11. EXPORT
// =====================================================

// HSK dashboard v1. Use the existing session and role checks. Never return work or answers.
router.get('/dashboard', route(async ({ db, admin, userId }) => {
  const target = 60; // Same practice target as hsk-six.js. No certificate or grade changes.
  if (admin) {
    const { rows: levels } = await db.query(`
      WITH activity AS (
        SELECT a.level, a.user_id, a.score,
               (a.finished_at IS NOT NULL OR a.ends_at <= now()) AS done
          FROM hsk6.attempts a JOIN public.users u ON u.user_id=a.user_id
         WHERE lower(trim(u.role::text))='student'
      )
      SELECT p.level, p.enabled, count(DISTINCT a.user_id)::int AS students,
             count(a.user_id)::int AS started, count(*) FILTER (WHERE a.done)::int AS finished,
             count(*) FILTER (WHERE a.done AND a.score >= $1)::int AS reached
        FROM hsk6.papers p LEFT JOIN activity a ON a.level=p.level
       GROUP BY p.level, p.enabled ORDER BY p.level`, [target]);
    const { rows: months } = await db.query(`
      WITH months AS (
        SELECT date_trunc('month',now() AT TIME ZONE 'Asia/Phnom_Penh') - i * interval '1 month' AS m
          FROM generate_series(5,0,-1) AS s(i)
      ), starts AS (
        SELECT date_trunc('month',a.started_at AT TIME ZONE 'Asia/Phnom_Penh') AS m
          FROM hsk6.attempts a JOIN public.users u ON u.user_id=a.user_id
         WHERE lower(trim(u.role::text))='student'
           AND a.started_at >= ((SELECT min(m) FROM months) AT TIME ZONE 'Asia/Phnom_Penh')
           AND a.started_at <= now()
      )
      SELECT to_char(months.m, 'Mon') AS label, count(starts.m)::int AS n
        FROM months LEFT JOIN starts USING (m) GROUP BY months.m ORDER BY months.m`);
    const { rows: recent } = await db.query(`
      SELECT u.hsk_id, u.full_name, a.level, a.started_at,
             CASE WHEN a.finished_at IS NOT NULL OR a.ends_at<=now() THEN a.score END AS score
        FROM hsk6.attempts a JOIN public.users u ON u.user_id=a.user_id
       WHERE lower(trim(u.role::text))='student' ORDER BY a.started_at DESC, a.id DESC LIMIT 20`);
    return {admin, target, levels, months, recent};
  }
  const {rows: levels} = await db.query(eligibility + ' GROUP BY p.level ORDER BY p.level', [userId]);
  const {rows: attempts} = await db.query(`
    SELECT level, started_at,
           CASE WHEN finished_at IS NOT NULL OR ends_at<=now() THEN score END AS score
      FROM hsk6.attempts WHERE user_id=$1 ORDER BY started_at DESC, id DESC`, [userId]);
  for (const p of levels) {
    const history = attempts.filter(a => a.level === p.level);
    p.active = history.some(a => a.score === null);
    p.used = history.length;
    p.finished = history.filter(a => a.score !== null).length;
    p.latest = history.find(a => a.score !== null)?.score ?? null;
    p.remaining = Math.max(0, MAX_ATTEMPTS - p.used);
    p.available = p.active || (p.remaining > 0 &&
      (p.approved || (p.enabled && (p.direct_access || (p.total>0 && p.completed===p.total)))));
    delete p.sample;
  }
  return {admin, levels};
}));

// HSK sample gallery v1
router.get('/certificate-templates',route(async ({admin})=>{
  expect(admin,403,'HSK_ADMIN');
  const preview=await require('node:fs/promises').readFile(require('node:path').join(__dirname,'HSK-Certificate-Templates.html'),'utf8');
  return {preview};
}));

// HSK Azure exam v2
const mp3Counts=require('./mandarin.cjs').mount({router,pool,papers,id});
require('./awards/routes.cjs')({router,route,id,expect,pool});
const course30=require('./course30.json');
router.get('/course30',route(async({db,userId,admin})=>{
 expect(!admin,403,'HSK_STUDENT');
 const r=await db.query('SELECT lesson FROM hsk6.course30 WHERE user_id=$1',[userId]);
 return {course:course30,done:r.rows.map(x=>Number(x.lesson))};
}));
router.post('/course30',route(async({db,userId,admin,body})=>{
 expect(!admin,403,'HSK_STUDENT');
 const {id,answers}=body;
 expect(Number.isInteger(id)&&id>=0&&id<30&&Array.isArray(answers),400,'HSK_LESSON');
 const item=course30[id], clean=s=>String(s).replace(/[，。！？、\s,.!?]/g,'');
 expect(item.questions.every((o,i)=>answers[i]===o[0])&&(!item.write||clean(answers[3])===clean(item.example)),422,'HSK_LESSON');
 await db.query('INSERT INTO hsk6.course30(user_id,lesson) VALUES($1,$2) ON CONFLICT DO NOTHING',[userId,id]);
 return {completed:true}
}));

module.exports = router;
