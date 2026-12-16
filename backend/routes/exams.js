
const express = require('express');
const router = express.Router();
const { verifyToken } = require('../middleware/authMiddleware');
const pool = require('../db');

// GET All Exams
router.get('/', verifyToken, async (req, res) => {
    try {
        const isAdmin = req.user.user_role === 'admin';

        let sql = `
            SELECT
                exam_id,
                level_id,
                title,
                description,
                duration_minutes,
                total_score,
                pass_score,
                exam_status,
                created_at
            FROM exams
        `;

        if (!isAdmin) {
            sql += ` WHERE exam_status = 'published'`;
        }

        sql += ` ORDER BY created_at DESC`;

        const result = await pool.query(sql);

        res.json(result.rows);

    } catch (error) {
        console.error(error);
        res.status(500).json({
            message: 'Failed to load exams'
        });
    }
});

// GET Exam Details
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
            examSQL += ` AND exam_status = 'published'`;
        }

        const examResult = await pool.query(
            examSQL,
            [examId]
        );

        if (examResult.rows.length === 0) {
            return res.status(404).json({
                message: 'Exam not found'
            });
        }

        const questionResult = await pool.query(`
            SELECT
                q.question_id,
                eq.question_order,
                q.section,
                q.question_type,
                q.question_text,
                q.media_url,
                eq.points,

                COALESCE(
                    JSON_AGG(
                        JSON_BUILD_OBJECT(
                            'option_id', o.option_id,
                            'option_label', o.option_label,
                            'option_text', o.option_text
                        )
                        ORDER BY o.option_label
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
                q.media_url,
                eq.points

            ORDER BY eq.question_order
        `, [examId]);

        res.json({
            exam: examResult.rows[0],
            questions: questionResult.rows
        });

    } catch (error) {
        console.error(error);
        res.status(500).json({
            message: 'Failed to load exam details'
        });
    }
});

module.exports = router;
