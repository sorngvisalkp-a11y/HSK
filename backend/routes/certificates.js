
const express = require('express');
const pool = require('../db');

const {
    verifyToken,
    allowRoles
} = require('../middleware/authMiddleware');

const router = express.Router();

// GET ALL CERTIFICATES (ADMIN ONLY)

router.get(
    '/',
    verifyToken,
    allowRoles('admin'),
    async (req, res) => {
        try {
            const result = await pool.query(`
                SELECT
                    c.certificate_id,
                    c.result_id,
                    c.user_id,
                    c.certificate_code,
                    c.status,
                    c.reviewed_at,
                    c.issued_at,
                    c.created_at,
                    u.full_name AS student_name,
                    u.full_name,
                    u.email
                FROM public.certificates c
                LEFT JOIN public.users u
                    ON c.user_id = u.user_id
                ORDER BY c.created_at DESC
            `);

            return res.json({
                success: true,
                total: result.rows.length,
                certificates: result.rows
            });

        } catch (error) {
            console.error('CERTIFICATES ERROR:', error);

            return res.status(500).json({
                success: false,
                message: 'Failed to load certificates'
            });
        }
    }
);

module.exports = router;
