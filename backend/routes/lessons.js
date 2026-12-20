
const express = require('express');
const router = express.Router();

const pool = require('../db');
const { verifyToken } = require('../middleware/authMiddleware');

router.use(verifyToken);

// GET: All published lessons
router.get('/', async (req, res) => {
    try {
        const levelId = req.query.level_id
            ? Number(req.query.level_id)
            : null;

        if (
            levelId !== null &&
            (!Number.isSafeInteger(levelId) || levelId <= 0)
        ) {
            return res.status(400).json({
                message: 'Invalid level_id'
            });
        }

        const result = await pool.query(
            `SELECT
                lesson_id,
                level_id,
                lesson_number,
                title,
                description,
                objectives,
                estimated_minutes,
                status
             FROM public.lessons
             WHERE status = 'published'
             AND ($1::integer IS NULL OR level_id = $1)
             ORDER BY level_id, lesson_number`,
            [levelId]
        );

        res.json({
            success: true,
            total: result.rows.length,
            lessons: result.rows
        });

    } catch (error) {
        console.error('Lessons API:', error);

        res.status(500).json({
            success: false,
            message: 'Failed to load lessons'
        });
    }
});

// GET: Full lesson content
router.get('/:lessonId', async (req, res) => {
    try {
        const lessonId = Number(req.params.lessonId);

        if (!Number.isSafeInteger(lessonId) || lessonId <= 0) {
            return res.status(400).json({
                message: 'Invalid lesson ID'
            });
        }

        const lessonResult = await pool.query(
            `SELECT *
             FROM public.lessons
             WHERE lesson_id = $1
             AND status = 'published'`,
            [lessonId]
        );

        if (lessonResult.rows.length === 0) {
            return res.status(404).json({
                message: 'Lesson not found'
            });
        }

        const [
            sections,
            vocabulary,
            grammar,
            examples,
            exercises,
            options
        ] = await Promise.all([

            pool.query(
                `SELECT *
                 FROM lesson_sections
                 WHERE lesson_id = $1
                 ORDER BY sort_order`,
                [lessonId]
            ),

            pool.query(
                `SELECT *
                 FROM lesson_vocabulary
                 WHERE lesson_id = $1
                 ORDER BY sort_order`,
                [lessonId]
            ),

            pool.query(
                `SELECT *
                 FROM lesson_grammar
                 WHERE lesson_id = $1
                 ORDER BY sort_order`,
                [lessonId]
            ),

            pool.query(
                `SELECT ge.*
                 FROM lesson_grammar_examples ge
                 JOIN lesson_grammar g
                 ON g.grammar_id = ge.grammar_id
                 WHERE g.lesson_id = $1
                 ORDER BY g.sort_order, ge.sort_order`,
                [lessonId]
            ),

            pool.query(
                `SELECT
                    exercise_id,
                    lesson_id,
                    exercise_type,
                    question_zh,
                    question_pinyin,
                    question_en,
                    question_km,
                    points,
                    sort_order
                 FROM lesson_exercises
                 WHERE lesson_id = $1
                 ORDER BY sort_order`,
                [lessonId]
            ),

            pool.query(
                `SELECT
                    o.option_id,
                    o.exercise_id,
                    o.option_label,
                    o.option_zh,
                    o.option_pinyin,
                    o.option_en,
                    o.option_km,
                    o.sort_order
                 FROM lesson_exercise_options o
                 JOIN lesson_exercises e
                 ON e.exercise_id = o.exercise_id
                 WHERE e.lesson_id = $1
                 ORDER BY e.sort_order, o.sort_order`,
                [lessonId]
            )
        ]);

        const grammarData = grammar.rows.map(g => ({
            ...g,
            examples: examples.rows.filter(
                e => e.grammar_id === g.grammar_id
            )
        }));

        const exerciseData = exercises.rows.map(e => ({
            ...e,
            options: options.rows.filter(
                o => o.exercise_id === e.exercise_id
            )
        }));

        res.json({
            success: true,
            lesson: lessonResult.rows[0],
            sections: sections.rows,
            vocabulary: vocabulary.rows,
            grammar: grammarData,
            exercises: exerciseData
        });

    } catch (error) {
        console.error('Lesson Detail API:', error);

        res.status(500).json({
            success: false,
            message: 'Failed to load lesson content'
        });
    }
});

module.exports = router;

// ==========================================
// ADMIN LESSON MANAGEMENT
// ==========================================

(() => {

    const adminRouter = module.exports;
    const database = require('../db');

    const {
        verifyToken,
        allowRoles
    } = require('../middleware/authMiddleware');

    async function checkAdmin(req, res, next) {

        try {

            const result = await database.query(`
                SELECT user_id
                FROM public.users
                WHERE user_id = $1
                AND LOWER(role) = 'admin'
                AND LOWER(status) = 'active'
            `, [req.user.user_id]);

            if (!result.rows.length) {
                return res.status(403).json({
                    success: false,
                    message: 'Admin access required.'
                });
            }

            next();

        } catch (error) {

            res.status(500).json({
                success: false,
                message: 'Authentication failed.'
            });

        }

    }

    const security = [
        verifyToken,
        allowRoles('admin'),
        checkAdmin
    ];

    function validNumber(value, max) {

        return Number.isInteger(value) &&
            value >= 1 &&
            value <= max;

    }

    function lessonData(body) {

        const level_id = Number(body?.level_id);
        const lesson_number = Number(body?.lesson_number);
        const estimated_minutes =
            Number(body?.estimated_minutes);

        const title = String(body?.title || '').trim();
        const description =
            String(body?.description || '').trim();

        const objectives =
            String(body?.objectives || '').trim();

        if (
            !validNumber(level_id, 6) ||
            !validNumber(lesson_number, 30) ||
            !validNumber(estimated_minutes, 1440) ||
            !title ||
            title.length > 255 ||
            description.length > 20000 ||
            objectives.length > 20000
        ) {
            return null;
        }

        return [
            level_id,
            lesson_number,
            title,
            description,
            objectives,
            estimated_minutes
        ];

    }

    function handleError(res, error) {

        console.error('LESSONS API:', error.code);

        if (error.code === '23505') {

            return res.status(409).json({
                success: false,
                message: 'Lesson number already exists.'
            });

        }

        if (
            ['23503', '23514', '22001', '22P02']
                .includes(error.code)
        ) {

            return res.status(400).json({
                success: false,
                message: 'Invalid lesson information.'
            });

        }

        return res.status(500).json({
            success: false,
            message: 'Lesson operation failed.'
        });

    }

    // ======================================
    // 01. GET ALL LESSONS
    // ======================================

    adminRouter.get(
        '/admin/list',
        ...security,
        async (req, res) => {

            try {

                const levelId = Number(req.query.level_id);

                if (!validNumber(levelId, 6)) {

                    return res.status(400).json({
                        success: false,
                        message: 'Invalid HSK level.'
                    });

                }

                const result = await database.query(`
                    SELECT
                        lesson_id,
                        level_id,
                        lesson_number,
                        title,
                        description,
                        objectives,
                        estimated_minutes,
                        status,
                        created_at,
                        updated_at
                    FROM public.lessons
                    WHERE level_id = $1
                    ORDER BY lesson_number ASC
                `, [levelId]);

                res.json({
                    success: true,
                    total: result.rows.length,
                    lessons: result.rows
                });

            } catch (error) {

                handleError(res, error);

            }

        }
    );

    // ======================================
    // 02. ADD NEW LESSON
    // ======================================

    adminRouter.post(
        '/admin/create',
        ...security,
        async (req, res) => {

            try {

                const values = lessonData(req.body);

                if (!values) {

                    return res.status(400).json({
                        success: false,
                        message: 'Invalid lesson information.'
                    });

                }

                const result = await database.query(`
                    INSERT INTO public.lessons (
                        level_id,
                        lesson_number,
                        title,
                        description,
                        objectives,
                        estimated_minutes,
                        status
                    )
                    VALUES (
                        $1, $2, $3,
                        $4, $5, $6,
                        'draft'
                    )
                    RETURNING *
                `, values);

                res.status(201).json({
                    success: true,
                    message: 'Lesson created successfully.',
                    lesson: result.rows[0]
                });

            } catch (error) {

                handleError(res, error);

            }

        }
    );

    // ======================================
    // 03. EDIT LESSON
    // ======================================

    adminRouter.put(
        '/admin/:id',
        ...security,
        async (req, res) => {

            try {

                const id = req.params.id;
                const values = lessonData(req.body);

                if (
                    !/^[1-9]\d{0,18}$/.test(id) ||
                    BigInt(id) > 9223372036854775807n ||
                    !values
                ) {

                    return res.status(400).json({
                        success: false,
                        message: 'Invalid lesson information.'
                    });

                }

                const result = await database.query(`
                    UPDATE public.lessons
                    SET
                        lesson_number = $2,
                        title = $3,
                        description = $4,
                        objectives = $5,
                        estimated_minutes = $6,
                        updated_at = NOW()
                    WHERE lesson_id = $7
                    AND level_id = $1
                    RETURNING *
                `, [...values, id]);

                if (!result.rows.length) {

                    return res.status(404).json({
                        success: false,
                        message: 'Lesson not found.'
                    });

                }

                res.json({
                    success: true,
                    message: 'Lesson updated successfully.',
                    lesson: result.rows[0]
                });

            } catch (error) {

                handleError(res, error);

            }

        }
    );

})();

// ==========================================
// ADMIN VOCABULARY MANAGEMENT
// ==========================================

(() => {

    const router = module.exports;
    const db = require('../db');

    const {
        verifyToken,
        allowRoles
    } = require('../middleware/authMiddleware');

    // ADMIN SECURITY

    async function checkAdmin(req, res, next) {

        try {

            const result = await db.query(`
                SELECT user_id
                FROM public.users
                WHERE user_id = $1
                AND LOWER(role) = 'admin'
                AND LOWER(status) = 'active'
            `, [req.user.user_id]);

            if (!result.rows.length) {

                return res.status(403).json({
                    success: false,
                    message: 'Admin access required.'
                });

            }

            next();

        } catch (error) {

            res.status(500).json({
                success: false,
                message: 'Authentication failed.'
            });

        }

    }

    const security = [
        verifyToken,
        allowRoles('admin'),
        checkAdmin
    ];

    function validId(id) {

        return /^[1-9]\d{0,18}$/.test(String(id))
            && BigInt(id) <= 9223372036854775807n;

    }

    // VOCABULARY FIELDS

    const fields = [
        'word_zh',
        'pinyin',
        'meaning_en',
        'meaning_km',
        'part_of_speech',
        'example_zh',
        'example_pinyin',
        'example_en',
        'example_km',
        'audio_url'
    ];

    function getValues(body) {

        const values = fields.map(field => {

            const value = body?.[field];

            return typeof value === 'string'
                ? value.trim()
                : '';

        });

        if (values.slice(0, 4).some(value => !value)) {
            return null;
        }

        if (values.some(value => value.length > 10000)) {
            return null;
        }

        const audio = values[9];

        if (
            audio &&
            !/^https?:\/\/[^\s]+$/i.test(audio) &&
            !/^\/(?:uploads|assets)\/[^\s]+$/i.test(audio)
        ) {
            return null;
        }

        const sortOrder = Number(body?.sort_order ?? 1);

        if (
            !Number.isInteger(sortOrder) ||
            sortOrder < 1 ||
            sortOrder > 10000
        ) {
            return null;
        }

        return [
            ...values.map(value => value || null),
            sortOrder
        ];

    }

    function fail(res, error) {

        console.error(
            'VOCABULARY API:',
            error.code
        );

        const invalid = [
            '23502',
            '23503',
            '23505',
            '23514',
            '22001',
            '22P02'
        ].includes(error.code);

        return res.status(invalid ? 400 : 500).json({
            success: false,
            message: 'Vocabulary operation failed.'
        });

    }

    // ======================================
    // 01. GET VOCABULARY BY LESSON
    // ======================================

    router.get(
        '/admin/vocabulary/:lessonId',
        ...security,

        async (req, res) => {

            const id = req.params.lessonId;

            if (!validId(id)) {

                return res.status(400).json({
                    success: false,
                    message: 'Invalid lesson ID.'
                });

            }

            try {

                const result = await db.query(`
                    SELECT *
                    FROM public.lesson_vocabulary
                    WHERE lesson_id = $1
                    ORDER BY sort_order ASC,
                             vocabulary_id ASC
                `, [id]);

                res.json({
                    success: true,
                    total: result.rows.length,
                    vocabulary: result.rows
                });

            } catch (error) {

                fail(res, error);

            }

        }
    );

    // ======================================
    // 02. ADD NEW VOCABULARY
    // ======================================

    router.post(
        '/admin/vocabulary/:lessonId',
        ...security,

        async (req, res) => {

            const id = req.params.lessonId;
            const values = getValues(req.body);

            if (!validId(id) || !values) {

                return res.status(400).json({
                    success: false,
                    message: 'Invalid vocabulary information.'
                });

            }

            try {

                const result = await db.query(`
                    INSERT INTO public.lesson_vocabulary (
                        lesson_id,
                        word_zh,
                        pinyin,
                        meaning_en,
                        meaning_km,
                        part_of_speech,
                        example_zh,
                        example_pinyin,
                        example_en,
                        example_km,
                        audio_url,
                        sort_order
                    )
                    VALUES (
                        $1, $2, $3, $4,
                        $5, $6, $7, $8,
                        $9, $10, $11, $12
                    )
                    RETURNING *
                `, [id, ...values]);

                res.status(201).json({
                    success: true,
                    message: 'Vocabulary added.',
                    vocabulary: result.rows[0]
                });

            } catch (error) {

                fail(res, error);

            }

        }
    );

    // ======================================
    // 03. EDIT VOCABULARY
    // ======================================

    router.put(
        '/admin/vocabulary/:lessonId/:id',
        ...security,

        async (req, res) => {

            const lessonId = req.params.lessonId;
            const id = req.params.id;
            const values = getValues(req.body);

            if (
                !validId(lessonId) ||
                !validId(id) ||
                !values
            ) {

                return res.status(400).json({
                    success: false,
                    message: 'Invalid vocabulary information.'
                });

            }

            try {

                const result = await db.query(`
                    UPDATE public.lesson_vocabulary
                    SET
                        word_zh = $1,
                        pinyin = $2,
                        meaning_en = $3,
                        meaning_km = $4,
                        part_of_speech = $5,
                        example_zh = $6,
                        example_pinyin = $7,
                        example_en = $8,
                        example_km = $9,
                        audio_url = $10,
                        sort_order = $11

                    WHERE vocabulary_id = $12
                    AND lesson_id = $13

                    RETURNING *
                `, [
                    ...values,
                    id,
                    lessonId
                ]);

                if (!result.rows.length) {

                    return res.status(404).json({
                        success: false,
                        message: 'Vocabulary not found.'
                    });

                }

                res.json({
                    success: true,
                    message: 'Vocabulary updated.',
                    vocabulary: result.rows[0]
                });

            } catch (error) {

                fail(res, error);

            }

        }
    );

})();

// ==========================================
// ADMIN GRAMMAR & EXAMPLES MANAGEMENT
// ==========================================

(() => {

    const router = module.exports;
    const db = require('../db');

    const {
        verifyToken,
        allowRoles
    } = require('../middleware/authMiddleware');

    // ======================================
    // ADMIN SECURITY
    // ======================================

    async function checkAdmin(req, res, next) {

        try {

            const result = await db.query(`
                SELECT user_id
                FROM public.users
                WHERE user_id = $1
                AND LOWER(role) = 'admin'
                AND LOWER(status) = 'active'
            `, [req.user.user_id]);

            if (!result.rows.length) {

                return res.status(403).json({
                    success: false,
                    message: 'Admin access required.'
                });

            }

            next();

        } catch (error) {

            res.status(500).json({
                success: false,
                message: 'Authentication failed.'
            });

        }

    }

    const security = [
        verifyToken,
        allowRoles('admin'),
        checkAdmin
    ];

    function validId(id) {

        return /^[1-9]\d{0,18}$/.test(String(id))
            && BigInt(id) <= 9223372036854775807n;

    }

    function invalid(res) {

        return res.status(400).json({
            success: false,
            message: 'Invalid grammar information.'
        });

    }

    function notFound(res) {

        return res.status(404).json({
            success: false,
            message: 'Record not found.'
        });

    }

    function fail(res, error) {

        console.error(
            'GRAMMAR API:',
            error.code || error.name
        );

        const badRequest = [
            '23502',
            '23503',
            '23505',
            '23514',
            '22001',
            '22P02'
        ].includes(error.code);

        return res.status(
            badRequest ? 400 : 500
        ).json({
            success: false,
            message: 'Grammar operation failed.'
        });

    }

    function getValues(body, fields, required) {

        const values = fields.map(field => {

            const value = body?.[field];

            return typeof value === 'string'
                ? value.trim()
                : '';

        });

        if (
            required.some(field =>
                !values[fields.indexOf(field)]
            )
        ) {
            return null;
        }

        if (values.some(value => value.length > 20000)) {
            return null;
        }

        const order = Number(body?.sort_order ?? 1);

        if (
            !Number.isInteger(order) ||
            order < 1 ||
            order > 10000
        ) {
            return null;
        }

        return [
            ...values.map(value => value || null),
            order
        ];

    }

    const grammarFields = [
        'grammar_title_zh',
        'grammar_title_en',
        'grammar_title_km',
        'grammar_pattern',
        'explanation_zh',
        'explanation_en',
        'explanation_km'
    ];

    const exampleFields = [
        'sentence_zh',
        'sentence_pinyin',
        'sentence_en',
        'sentence_km'
    ];

    // ======================================
    // 01. GET GRAMMAR & EXAMPLES
    // ======================================

    router.get(
        '/admin/grammar/:lessonId',
        ...security,

        async (req, res) => {

            const lessonId = req.params.lessonId;

            if (!validId(lessonId)) {
                return invalid(res);
            }

            try {

                const result = await db.query(`
                    SELECT
                        g.*,

                        COALESCE(
                            (
                                SELECT jsonb_agg(
                                    to_jsonb(e) ||
                                    jsonb_build_object(
                                        'example_id',
                                        e.example_id::text,
                                        'grammar_id',
                                        e.grammar_id::text
                                    )
                                    ORDER BY
                                        e.sort_order,
                                        e.example_id
                                )
                                FROM public.lesson_grammar_examples e
                                WHERE e.grammar_id = g.grammar_id
                            ),
                            '[]'::jsonb
                        ) AS examples

                    FROM public.lesson_grammar g

                    WHERE g.lesson_id = $1

                    ORDER BY
                        g.sort_order,
                        g.grammar_id

                `, [lessonId]);

                res.json({
                    success: true,
                    total: result.rows.length,
                    grammar: result.rows
                });

            } catch (error) {

                fail(res, error);

            }

        }
    );

    // ======================================
    // 02. ADD NEW GRAMMAR
    // ======================================

    router.post(
        '/admin/grammar/:lessonId',
        ...security,

        async (req, res) => {

            const lessonId = req.params.lessonId;

            const values = getValues(
                req.body,
                grammarFields,
                [
                    'grammar_title_zh',
                    'grammar_pattern'
                ]
            );

            if (!validId(lessonId) || !values) {

                return invalid(res);

            }

            try {

                const result = await db.query(`
                    INSERT INTO public.lesson_grammar (
                        lesson_id,
                        grammar_title_zh,
                        grammar_title_en,
                        grammar_title_km,
                        grammar_pattern,
                        explanation_zh,
                        explanation_en,
                        explanation_km,
                        sort_order
                    )

                    VALUES (
                        $1, $2, $3,
                        $4, $5, $6,
                        $7, $8, $9
                    )

                    RETURNING *

                `, [lessonId, ...values]);

                res.status(201).json({
                    success: true,
                    message: 'Grammar saved successfully.',
                    grammar: result.rows[0]
                });

            } catch (error) {

                fail(res, error);

            }

        }
    );

    // ======================================
    // 03. EDIT GRAMMAR
    // ======================================

    router.put(
        '/admin/grammar/:lessonId/:grammarId',
        ...security,

        async (req, res) => {

            const {
                lessonId,
                grammarId
            } = req.params;

            const values = getValues(
                req.body,
                grammarFields,
                [
                    'grammar_title_zh',
                    'grammar_pattern'
                ]
            );

            if (
                !validId(lessonId) ||
                !validId(grammarId) ||
                !values
            ) {

                return invalid(res);

            }

            try {

                const result = await db.query(`
                    UPDATE public.lesson_grammar

                    SET
                        grammar_title_zh = $1,
                        grammar_title_en = $2,
                        grammar_title_km = $3,
                        grammar_pattern = $4,
                        explanation_zh = $5,
                        explanation_en = $6,
                        explanation_km = $7,
                        sort_order = $8

                    WHERE grammar_id = $9
                    AND lesson_id = $10

                    RETURNING *

                `, [
                    ...values,
                    grammarId,
                    lessonId
                ]);

                if (!result.rows.length) {

                    return notFound(res);

                }

                res.json({
                    success: true,
                    message: 'Grammar updated successfully.',
                    grammar: result.rows[0]
                });

            } catch (error) {

                fail(res, error);

            }

        }
    );

    // ======================================
    // 04. ADD GRAMMAR EXAMPLE
    // ======================================

    router.post(
        '/admin/grammar/:lessonId/:grammarId/examples',
        ...security,

        async (req, res) => {

            const {
                lessonId,
                grammarId
            } = req.params;

            const values = getValues(
                req.body,
                exampleFields,
                [
                    'sentence_zh',
                    'sentence_pinyin'
                ]
            );

            if (
                !validId(lessonId) ||
                !validId(grammarId) ||
                !values
            ) {

                return invalid(res);

            }

            try {

                const result = await db.query(`
                    INSERT INTO
                        public.lesson_grammar_examples (

                            grammar_id,
                            sentence_zh,
                            sentence_pinyin,
                            sentence_en,
                            sentence_km,
                            sort_order

                        )

                    SELECT
                        grammar_id,
                        $1,
                        $2,
                        $3,
                        $4,
                        $5

                    FROM public.lesson_grammar

                    WHERE grammar_id = $6
                    AND lesson_id = $7

                    RETURNING *

                `, [
                    ...values,
                    grammarId,
                    lessonId
                ]);

                if (!result.rows.length) {

                    return notFound(res);

                }

                res.status(201).json({
                    success: true,
                    message: 'Example saved successfully.',
                    example: result.rows[0]
                });

            } catch (error) {

                fail(res, error);

            }

        }
    );

    // ======================================
    // 05. EDIT GRAMMAR EXAMPLE
    // ======================================

    router.put(
        '/admin/grammar/:lessonId/:grammarId/examples/:exampleId',
        ...security,

        async (req, res) => {

            const {
                lessonId,
                grammarId,
                exampleId
            } = req.params;

            const values = getValues(
                req.body,
                exampleFields,
                [
                    'sentence_zh',
                    'sentence_pinyin'
                ]
            );

            if (
                !validId(lessonId) ||
                !validId(grammarId) ||
                !validId(exampleId) ||
                !values
            ) {

                return invalid(res);

            }

            try {

                const result = await db.query(`
                    UPDATE public.lesson_grammar_examples e

                    SET
                        sentence_zh = $1,
                        sentence_pinyin = $2,
                        sentence_en = $3,
                        sentence_km = $4,
                        sort_order = $5

                    FROM public.lesson_grammar g

                    WHERE e.example_id = $6
                    AND e.grammar_id = $7
                    AND g.grammar_id = e.grammar_id
                    AND g.lesson_id = $8

                    RETURNING e.*

                `, [
                    ...values,
                    exampleId,
                    grammarId,
                    lessonId
                ]);

                if (!result.rows.length) {

                    return notFound(res);

                }

                res.json({
                    success: true,
                    message: 'Example updated successfully.',
                    example: result.rows[0]
                });

            } catch (error) {

                fail(res, error);

            }

        }
    );

})();

// ==========================================
// ADMIN LESSON SECTIONS MANAGEMENT
// ==========================================

(() => {

    const router = module.exports;
    const db = require('../db');

    const {
        verifyToken,
        allowRoles
    } = require('../middleware/authMiddleware');

    // ======================================
    // ADMIN SECURITY
    // ======================================

    async function checkAdmin(req, res, next) {

        try {

            const result = await db.query(`
                SELECT user_id
                FROM public.users
                WHERE user_id = $1
                AND LOWER(role) = 'admin'
                AND LOWER(status) = 'active'
            `, [req.user.user_id]);

            if (!result.rows.length) {

                return res.status(403).json({
                    success: false,
                    message: 'Admin access required.'
                });

            }

            next();

        } catch (error) {

            res.status(500).json({
                success: false,
                message: 'Authentication failed.'
            });

        }

    }

    const security = [
        verifyToken,
        allowRoles('admin'),
        checkAdmin
    ];

    // ======================================
    // ALLOWED SECTION TYPES
    // ======================================

    const sectionTypes = [

        'introduction',
        'vocabulary',
        'grammar',
        'dialogue',
        'listening',
        'reading',
        'writing',
        'summary'

    ];

    function validId(id) {

        return /^[1-9]\d{0,18}$/.test(String(id))
            && BigInt(id) <= 9223372036854775807n;

    }

    function validMedia(url) {

        if (!url) return true;

        if (/^\/(?:assets|uploads)\/[^\s]+$/i.test(url)) {
            return true;
        }

        try {

            const parsed = new URL(url);

            return ['http:', 'https:']
                .includes(parsed.protocol);

        } catch {

            return false;

        }

    }

    function getValues(body) {

        const fields = [

            'section_type',
            'title',
            'content_zh',
            'content_pinyin',
            'content_en',
            'content_km',
            'media_url'

        ];

        const values = fields.map(field => {

            const value = body?.[field];

            return typeof value === 'string'
                ? value.trim()
                : '';

        });

        const order = Number(body?.sort_order ?? 1);

        if (

            !sectionTypes.includes(values[0]) ||

            !values[1] ||

            values[1].length > 255 ||

            values.some(value => value.length > 50000) ||

            !validMedia(values[6]) ||

            !Number.isInteger(order) ||

            order < 1 ||

            order > 10000

        ) {

            return null;

        }

        return [
            ...values.map(value => value || null),
            order
        ];

    }

    function invalid(res) {

        return res.status(400).json({
            success: false,
            message: 'Invalid section information.'
        });

    }

    function fail(res, error) {

        console.error(
            'LESSON SECTIONS API:',
            error.code || error.name
        );

        const badRequest = [

            '23502',
            '23503',
            '23505',
            '23514',
            '22001',
            '22P02'

        ].includes(error.code);

        return res.status(
            badRequest ? 400 : 500
        ).json({
            success: false,
            message: 'Section operation failed.'
        });

    }

    // ======================================
    // 01. GET ALL LESSON SECTIONS
    // ======================================

    router.get(
        '/admin/sections/:lessonId',
        ...security,

        async (req, res) => {

            const lessonId = req.params.lessonId;

            if (!validId(lessonId)) {
                return invalid(res);
            }

            try {

                const result = await db.query(`

                    SELECT
                        section_id,
                        lesson_id,
                        section_type,
                        title,
                        content_zh,
                        content_pinyin,
                        content_en,
                        content_km,
                        media_url,
                        sort_order,
                        created_at

                    FROM public.lesson_sections

                    WHERE lesson_id = $1

                    ORDER BY
                        sort_order ASC,
                        section_id ASC

                `, [lessonId]);

                res.json({
                    success: true,
                    total: result.rows.length,
                    sections: result.rows
                });

            } catch (error) {

                fail(res, error);

            }

        }
    );

    // ======================================
    // 02. ADD NEW LESSON SECTION
    // ======================================

    router.post(
        '/admin/sections/:lessonId',
        ...security,

        async (req, res) => {

            const lessonId = req.params.lessonId;
            const values = getValues(req.body);

            if (!validId(lessonId) || !values) {

                return invalid(res);

            }

            try {

                const result = await db.query(`

                    INSERT INTO public.lesson_sections (

                        lesson_id,
                        section_type,
                        title,
                        content_zh,
                        content_pinyin,
                        content_en,
                        content_km,
                        media_url,
                        sort_order

                    )

                    VALUES (

                        $1, $2, $3,
                        $4, $5, $6,
                        $7, $8, $9

                    )

                    RETURNING *

                `, [lessonId, ...values]);

                res.status(201).json({

                    success: true,

                    message:
                        'Lesson section saved successfully.',

                    section: result.rows[0]

                });

            } catch (error) {

                fail(res, error);

            }

        }
    );

    // ======================================
    // 03. EDIT LESSON SECTION
    // ======================================

    router.put(
        '/admin/sections/:lessonId/:sectionId',
        ...security,

        async (req, res) => {

            const {
                lessonId,
                sectionId
            } = req.params;

            const values = getValues(req.body);

            if (

                !validId(lessonId) ||

                !validId(sectionId) ||

                !values

            ) {

                return invalid(res);

            }

            try {

                const result = await db.query(`

                    UPDATE public.lesson_sections

                    SET

                        section_type = $1,
                        title = $2,
                        content_zh = $3,
                        content_pinyin = $4,
                        content_en = $5,
                        content_km = $6,
                        media_url = $7,
                        sort_order = $8

                    WHERE section_id = $9

                    AND lesson_id = $10

                    RETURNING *

                `, [
                    ...values,
                    sectionId,
                    lessonId
                ]);

                if (!result.rows.length) {

                    return res.status(404).json({

                        success: false,
                        message: 'Section not found.'

                    });

                }

                res.json({

                    success: true,

                    message:
                        'Lesson section updated successfully.',

                    section: result.rows[0]

                });

            } catch (error) {

                fail(res, error);

            }

        }
    );

})();

