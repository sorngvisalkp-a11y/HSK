'use strict';

// HSK Test Center • Admin-only, single-answer QCM.
// In backend/server.js, after express.json() and before /api/lessons:
// app.use('/api/lessons/admin/exercises', require('./routes/lessonExercises'));
const express = require('express');
const pool = require('../db');
const { verifyToken, allowRoles } = require('../middleware/authMiddleware');
const router = express.Router();
const labels = ['A', 'B', 'C', 'D'];
const questionKeys = ['question_zh', 'question_pinyin', 'question_en', 'question_km',
    'explanation_en', 'explanation_km', 'points', 'sort_order', 'correct_answer'];
const optionKeys = ['option_zh', 'option_pinyin', 'option_en', 'option_km'];

class Problem extends Error {
    constructor(status, message) {
        super(message);
        this.status = status;
    }
}
function check(condition, message, status = 400) {
    if (!condition) throw new Problem(status, message);
}
function id(value) {
    const s = String(value ?? '');
    check(/^[1-9]\d{0,18}$/.test(s) && BigInt(s) <= 9223372036854775807n, 'Invalid ID.');
    return s; // Keep PostgreSQL bigint identifiers as strings.
}
function clean(value, name) {
    if (value == null) return null;
    check(typeof value === 'string' && !value.includes('\0'), 'Invalid ' + name + '.');
    return value.trim() || null;
}
function normalize(body) {
    check(body && typeof body === 'object' && !Array.isArray(body), 'Send a JSON object.');
    check(body.exercise_type === undefined || body.exercise_type === 'multiple_choice', 'Only multiple_choice is supported.');
    const q = {};
    for (const key of questionKeys.slice(0, 6)) q[key] = clean(body[key], key);
    check(q.question_km, 'Enter the question in Khmer.');
    q.points = String(body.points ?? 1).trim();
    check(['string','number'].includes(typeof (body.points ?? 1)) &&
        /^\d+(?:\.\d+)?$/.test(q.points) && Number.isFinite(Number(q.points)), 'Points must be zero or greater.');
    const order = body.sort_order;
    check(order == null || (['number','string'].includes(typeof order) && /^[1-9]\d{0,9}$/.test(String(order))
        && Number(order) <= 2147483647), 'Sort order must be a positive integer.');
    q.sort_order = order == null ? null : Number(order);
    q.correct_answer = body.correct_answer;
    check(labels.includes(q.correct_answer), 'Choose exactly one correct answer, A to D.');
    check(Array.isArray(body.options) && body.options.length === 4, 'Provide four options in order A to D.');
    q.options = body.options.map((raw, i) => {
        const label = labels[i];
        check(raw && typeof raw === 'object' && !Array.isArray(raw) &&
            (raw.option_label == null || raw.option_label === label), 'Options must be in order A to D.');
        const item = { option_label: label, is_correct: label === q.correct_answer };
        for (const key of optionKeys) item[key] = clean(raw[key], key);
        check(optionKeys.some(k => item[k]), 'Enter text for option ' + label + '.');
        check(raw.is_correct === undefined || raw.is_correct === item.is_correct, 'Inconsistent correct answer.');
        return item;
    });
    return q;
}

router.use((req, res, next) => { res.set('Cache-Control', 'private, no-store'); next(); });
router.use(verifyToken, allowRoles('admin', 'super_admin'));
function route(action) {
    return async (req, res) => {
        let db, transaction = false, discard = false;
        try {
            db = await pool.connect();
            await db.query('BEGIN');
            transaction = true;
            const admin = await db.query(
                "SELECT role, status FROM users WHERE user_id = $1 FOR SHARE", [id(req.user.user_id)]
            );
            const account = admin.rows[0];
            check(account && account.status === 'active' && ['admin', 'super_admin'].includes(account.role),
                  'An active administrator account is required.', 403);
            const result = await action(db, req);
            await db.query('COMMIT');
            transaction = false;
            res.status(req.method === 'POST' ? 201 : 200).json({ success: true, ...result });
        } catch (err) {
            if (transaction) {
                try { await db.query('ROLLBACK'); } catch { discard = true; }
            }
            if (err instanceof Problem) return res.status(err.status).json({ success: false, message: err.message });
            console.error('Lesson QCM:', err.code || err.name, err.constraint || '');
            if (['23505', '23503', '40001', '40P01'].includes(err.code)) {
                return res.status(409).json({ success: false, message: 'Data changed or already exists. Reload and check before retrying.' });
            }
            if (['23514', '23502', '22003', '22001'].includes(err.code)) {
                return res.status(422).json({ success: false, message: 'Database validation failed. Check the values and database constraints.' });
            }
            res.status(500).json({ success: false, message: 'QCM request failed. Check the backend terminal.' });
        } finally {
            if (db) db.release(discard);
        }
    };
}

async function getLesson(db, lessonId, write) {
    const row = (await db.query(
        'SELECT lesson_id, level_id, lesson_number, title, status FROM lessons WHERE lesson_id = $1' +
        (write ? ' FOR UPDATE' : ' FOR SHARE'), [lessonId]
    )).rows[0];
    check(row, 'Lesson not found.', 404);
    return row;
}
async function list(db, lessonId, exerciseId) {
    const params = exerciseId ? [lessonId, exerciseId] : [lessonId];
    const rows = (await db.query(`
        SELECT e.exercise_id, e.lesson_id, e.exercise_type, e.question_zh, e.question_pinyin,
               e.question_en, e.question_km, e.explanation_en, e.explanation_km, e.points,
               e.sort_order, e.status, e.correct_answer, o.option_id, o.option_label,
               o.option_zh, o.option_pinyin, o.option_en, o.option_km, o.is_correct, o.sort_order AS option_order
          FROM lesson_exercises e LEFT JOIN lesson_exercise_options o ON o.exercise_id = e.exercise_id
         WHERE e.lesson_id = $1 AND e.exercise_type = 'multiple_choice'
           ${exerciseId ? 'AND e.exercise_id = $2' : ''}
         ORDER BY e.sort_order, e.exercise_id, o.sort_order, o.option_id`, params)).rows;
    const grouped = new Map();
    for (const row of rows) {
        if (!grouped.has(row.exercise_id)) {
            const item = { options: [] };
            for (const key of ['exercise_id','lesson_id','exercise_type','status', ...questionKeys]) item[key] = row[key];
            grouped.set(row.exercise_id, item);
        }
        if (row.option_id != null) {
            const option = { sort_order: row.option_order };
            for (const key of ['option_id','option_label','is_correct', ...optionKeys]) option[key] = row[key];
            grouped.get(row.exercise_id).options.push(option);
        }
    }
    const exercises = [...grouped.values()];
    for (const item of exercises) {
        // Preserve older formats. Only edit A-D questions with an unambiguous answer key.
        const correct = item.options.filter(o => o.is_correct);
        item.editable = item.options.length === 4 && labels.every(label => item.options.some(o => o.option_label === label))
            && correct.length === 1 && (!item.correct_answer || item.correct_answer === correct[0].option_label);
    }
    return exercises;
}

router.get('/', route(async db => ({
    lessons: (await db.query(`SELECT lesson_id, level_id, lesson_number, title, status FROM lessons
        ORDER BY level_id, lesson_number, lesson_id`)).rows
})));
router.get('/:lessonId', route(async (db, req) => {
    const lessonId = id(req.params.lessonId);
    const lesson = await getLesson(db, lessonId, false);
    return { lesson, exercises: await list(db, lessonId) };
}));

async function save(db, req) {
    const lessonId = id(req.params.lessonId);
    let exerciseId = req.method === 'PUT' ? id(req.params.exerciseId) : null;
    const q = normalize(req.body);
    await getLesson(db, lessonId, true);
    let original;
    if (exerciseId) {
        original = (await list(db, lessonId, exerciseId))[0];
        check(original, 'QCM not found in this lesson.', 404);
        check(original.editable, 'This question requires a different editor.', 409);
        if (req.body.original !== undefined) {
            const same = (x,y,keys) => keys.every(k => x && x[k] === y[k]);
            const prev = req.body.original;
            check(same(prev, original, ['exercise_id','lesson_id','status',...questionKeys])
                && Array.isArray(prev.options) && prev.options.length === 4 && original.options.every((o,i) =>
                    same(prev.options[i],o,['option_id','option_label','sort_order','is_correct',...optionKeys])),
                'This question changed. Reload it before editing.', 409);
        }
        q.sort_order ??= original.sort_order;
    } else if (q.sort_order == null) {
        const last = (await db.query('SELECT MAX(sort_order) AS last_order FROM lesson_exercises WHERE lesson_id = $1', [lessonId])).rows[0];
        q.sort_order = Number(last.last_order || 0) + 1;
    }
    const values = questionKeys.map(k => q[k]);
    if (!original) {
        const created = await db.query(`
            INSERT INTO lesson_exercises
                (lesson_id, exercise_type, question_zh, question_pinyin, question_en, question_km,
                 explanation_en, explanation_km, points, sort_order, correct_answer, status)
            VALUES ($1, 'multiple_choice', $2, $3, $4, $5, $6, $7, $8, $9, $10, 'active')
            RETURNING exercise_id`, [lessonId, ...values]);
        exerciseId = created.rows[0].exercise_id;
    } else {
        const result = await db.query(`
            UPDATE lesson_exercises SET question_zh=$1, question_pinyin=$2, question_en=$3, question_km=$4,
                explanation_en=$5, explanation_km=$6, points=$7, sort_order=$8, correct_answer=$9
            WHERE lesson_id=$10 AND exercise_id=$11 AND exercise_type='multiple_choice' RETURNING exercise_id`,
            [...values, lessonId, exerciseId]);
        check(result.rows.length === 1, 'Question changed. Reload first.', 409);
    }
    for (const [i,o] of q.options.entries()) {
        const fields = optionKeys.map(k => o[k]);
        if (!original) {
            await db.query(`INSERT INTO lesson_exercise_options
                (exercise_id, option_label, option_zh, option_pinyin, option_en, option_km, is_correct, sort_order)
                VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`, [exerciseId, o.option_label, ...fields, o.is_correct, i + 1]);
        } else {
            const current = original.options.find(item => item.option_label === o.option_label);
            const result = await db.query(`UPDATE lesson_exercise_options
                SET option_zh=$1, option_pinyin=$2, option_en=$3, option_km=$4, is_correct=$5
                WHERE exercise_id=$6 AND option_id=$7 AND option_label=$8 RETURNING option_id`,
                [...fields, o.is_correct, exerciseId, current.option_id, o.option_label]);
            check(result.rows.length === 1, 'Option changed. Reload first.', 409);
        }
    }
    return { exercise: (await list(db, lessonId, exerciseId))[0] };
}
router.post('/:lessonId', route(save));
router.put('/:lessonId/:exerciseId', route(save));
module.exports = router;
