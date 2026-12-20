
const express = require('express');
const router = express.Router();
const pool = require('../db');

// GET HSK LEVELS
router.get('/', async (req, res) => {
    try {
        const result = await pool.query(`
            SELECT
                level_id,
                level_name,
                description,
                status
            FROM hsk_levels
            ORDER BY level_id ASC
        `);

        res.json(result.rows);

    } catch (error) {
        console.error('HSK Levels API Error:', error);

        res.status(500).json({
            success: false,
            message: 'Failed to load HSK levels'
        });
    }
});

module.exports = router;

// ==========================================
// HSK LEVEL ADMIN MANAGEMENT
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
                    message: 'Administrator access required.'
                });
            }

            next();

        } catch (error) {

            console.error(error.message);

            res.status(500).json({
                success: false,
                message: 'Authentication failed.'
            });

        }

    }

    const adminSecurity = [
        verifyToken,
        allowRoles('admin'),
        checkAdmin
    ];

    // GET ALL HSK LEVELS

    adminRouter.get(
        '/admin/list',
        ...adminSecurity,
        async (req, res) => {

            try {

                const result = await database.query(`
                    SELECT
                        level_id,
                        level_name,
                        description,
                        status
                    FROM public.hsk_levels
                    ORDER BY level_id ASC
                `);

                res.json({
                    success: true,
                    total: result.rows.length,
                    levels: result.rows
                });

            } catch (error) {

                console.error(error.message);

                res.status(500).json({
                    success: false,
                    message: 'Could not load HSK levels.'
                });

            }

        }
    );

    // UPDATE HSK LEVEL DESCRIPTION

    adminRouter.put(
        '/admin/:id',
        ...adminSecurity,
        async (req, res) => {

            try {

                const id = Number(req.params.id);
                const description =
                    req.body?.description;

                if (
                    !Number.isInteger(id) ||
                    id < 1 ||
                    id > 2147483647 ||
                    typeof description !== 'string' ||
                    !description.trim() ||
                    description.length > 5000
                ) {
                    return res.status(400).json({
                        success: false,
                        message: 'Invalid level information.'
                    });
                }

                const result = await database.query(`
                    UPDATE public.hsk_levels
                    SET description = $1
                    WHERE level_id = $2
                    RETURNING
                        level_id,
                        level_name,
                        description,
                        status
                `, [description.trim(), id]);

                if (!result.rows.length) {

                    return res.status(404).json({
                        success: false,
                        message: 'HSK level not found.'
                    });

                }

                res.json({
                    success: true,
                    message: 'HSK level updated successfully.',
                    level: result.rows[0]
                });

            } catch (error) {

                console.error(error.message);

                res.status(500).json({
                    success: false,
                    message: 'Could not update HSK level.'
                });

            }

        }
    );

})();

