
const express = require('express');
const router = express.Router();
const { verifyToken } = require('../middleware/authMiddleware');
const pool = require('../db');

// GET ALL EXAMS
router.get('/', verifyToken, async (req, res) => {
    try {
        const isAdmin = req.user.user_role === 'admin';

        let sql = `
            SELECT
                exam_id,
                level_id,
                title,
                description,
                version,
                duration_minutes,
                total_score,
                passing_score,
                status,
                created_at
            FROM exams
        `;

        if (!isAdmin) {
            sql += ` WHERE status = 'published'`;
        }

        sql += ` ORDER BY created_at DESC`;

        const result = await pool.query(sql);
        res.json(result.rows);

    } catch (error) {
        console.error('Get exams error:', error);
        res.status(500).json({
            message: 'Failed to load exams'
        });
    }
});

// GET EXAM DETAILS
router.get('/:examId', verifyToken, async (req, res) => {
    try {
        const examId = Number(req.params.examId);

        if (!Number.isInteger(examId) || examId <= 0) {
            return res.status(400).json({
                message: 'Invalid exam ID'
            });
        }

        const isAdmin = req.user.user_role === 'admin';

        let examSQL = `
            SELECT *
            FROM exams
            WHERE exam_id = $1
        `;

        if (!isAdmin) {
            examSQL += ` AND status = 'published'`;
        }

        const examResult = await pool.query(examSQL, [examId]);

        if (!examResult.rows.length) {
            return res.status(404).json({
                message: 'Exam not found'
            });
        }

        const questionSQL = `
            SELECT
                q.question_id,
                eq.question_order,
                q.section,
                q.question_type,
                q.question_text,
                q.image_path,
                q.audio_path,
                eq.marks,

                COALESCE(
                    JSON_AGG(
                        JSON_BUILD_OBJECT(
                            'option_id', o.option_id,
                            'option_text', o.option_text
                        )
                        ORDER BY o.option_id
                    ) FILTER (
                        WHERE o.option_id IS NOT NULL
                    ),
                    '[]'::json
                ) AS options

            FROM exam_questions eq

            JOIN questions q
                ON eq.question_id = q.question_id

            LEFT JOIN options o
                ON q.question_id = o.question_id

            WHERE eq.exam_id = $1

            GROUP BY
                q.question_id,
                eq.question_order,
                q.section,
                q.question_type,
                q.question_text,
                q.image_path,
                q.audio_path,
                eq.marks

            ORDER BY eq.question_order
        `;

        const questionResult = await pool.query(
            questionSQL,
            [examId]
        );

        res.json({
            exam: examResult.rows[0],
            questions: questionResult.rows
        });

    } catch (error) {
        console.error('Exam details error:', error);
        res.status(500).json({
            message: 'Failed to load exam details'
        });
    }
});

module.exports = router;

