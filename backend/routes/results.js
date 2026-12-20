
const express = require('express');
const pool = require('../db');

const {
    verifyToken,
    allowRoles
} = require('../middleware/authMiddleware');

const router = express.Router();

// GET FINALIZED EXAM RESULTS - ADMIN ONLY

router.get(
    '/',
    verifyToken,
    allowRoles('admin'),
    async (req, res) => {
        try {
            const result = await pool.query(`
                SELECT
                    r.result_id,
                    r.attempt_id,
                    r.listening_score,
                    r.reading_score,
                    r.writing_score,
                    r.total_score,
                    r.total_score AS score,
                    r.result_status,
                    r.result_status AS status,
                    r.finalized_at,
                    r.finalized_at AS created_at,

                    a.user_id,
                    a.exam_id,
                    a.submitted_at,

                    u.full_name,
                    u.full_name AS student_name,
                    u.email,

                    e.title AS exam_title,
                    e.level_id,

                    h.level_name,
                    h.level_name AS hsk_level

                FROM public.results r

                LEFT JOIN public.exam_attempts a
                    ON r.attempt_id = a.attempt_id

                LEFT JOIN public.users u
                    ON a.user_id = u.user_id

                LEFT JOIN public.exams e
                    ON a.exam_id = e.exam_id

                LEFT JOIN public.hsk_levels h
                    ON e.level_id = h.level_id

                WHERE r.finalized_at IS NOT NULL

                ORDER BY r.finalized_at DESC
            `);

            return res.status(200).json({
                success: true,
                total: result.rows.length,
                results: result.rows
            });

        } catch (error) {
            console.error('RESULTS API ERROR:', error);

            return res.status(500).json({
                success: false,
                message: 'Failed to load results'
            });
        }
    }
);

module.exports = router;
