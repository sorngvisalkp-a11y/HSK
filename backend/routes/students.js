
const express = require('express');
const pool = require('../db');
const {
    verifyToken,
    allowRoles
} = require('../middleware/authMiddleware');

const router = express.Router();

// GET ALL STUDENTS
router.get('/', verifyToken, allowRoles('admin'), async (req, res) => {
    try {
        const result = await pool.query(`
            SELECT
                user_id,
                full_name,
                email,
                user_role,
                created_at,
                is_active
            FROM users
            WHERE user_role = 'student'
            ORDER BY created_at DESC
        `);

        res.json({
            success: true,
            total: result.rows.length,
            students: result.rows
        });

    } catch (error) {
        console.error('Students API Error:', error);

        res.status(500).json({
            success: false,
            message: 'Failed to load students'
        });
    }
});

module.exports = router;

