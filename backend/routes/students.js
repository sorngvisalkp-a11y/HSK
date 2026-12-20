
const express = require('express');
const bcrypt = require('bcryptjs');
const pool = require('../db');

const {
    verifyToken,
    allowRoles
} = require('../middleware/authMiddleware');

const router = express.Router();

const columns = `
    user_id, hsk_id,
    full_name,
    email,
    role AS user_role,
    status,
    created_at
`;

// =====================================
// ADMIN SECURITY
// =====================================

router.use(
    verifyToken,
    allowRoles('admin'),
    async (req, res, next) => {
        try {
            const { rows } = await pool.query(`
                SELECT user_id
                FROM public.users
                WHERE user_id = $1
                AND LOWER(role) = 'admin'
                AND LOWER(status) = 'active'
            `, [req.user.user_id]);

            if (!rows.length) {
                return res.status(403).json({
                    message: 'Active administrator required.'
                });
            }

            next();

        } catch (error) {
            return res.status(500).json({
                message: 'Could not verify administrator.'
            });
        }
    }
);

// =====================================
// ERROR HANDLER
// =====================================

function fail(res, error) {
    console.error('STUDENTS API:', error.code || error.name);

    if (error.code === '23505') {
        return res.status(409).json({
            message: 'Email already exists.'
        });
    }

    if (['23514', '22P02', '22001', '23502'].includes(error.code)) {
        return res.status(400).json({
            message: 'Invalid database values.'
        });
    }

    return res.status(500).json({
        message: 'Student operation failed.'
    });
}

function validId(id) {
    return /^[1-9]\d{0,18}$/.test(id) &&
        BigInt(id) <= 9223372036854775807n;
}

function details(body) {
    const name = typeof body?.full_name === 'string'
        ? body.full_name.trim()
        : '';

    const email = typeof body?.email === 'string'
        ? body.email.trim().toLowerCase()
        : '';

    return {
        name,
        email,
        valid: !!name &&
            name.length <= 100 &&
            email.length <= 150 &&
            /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
    };
}

// =====================================
// 01. GET ALL STUDENTS
// =====================================

router.get('/', async (req, res) => {
    try {
        const { rows } = await pool.query(`
            SELECT ${columns}
            FROM public.users
            WHERE LOWER(role) = 'student'
            ORDER BY created_at DESC NULLS LAST,
                     user_id DESC
        `);

        return res.json({
            success: true,
            total: rows.length,
            students: rows
        });

    } catch (error) {
        fail(res, error);
    }
});

// =====================================
// 02. ADD NEW STUDENT
// =====================================

router.post('/', async (req, res) => {
    const { name, email, valid } = details(req.body);
    const password = req.body?.password;

    if (
        !valid ||
        typeof password !== 'string' ||
        password.length < 8 ||
        Buffer.byteLength(password, 'utf8') > 72
    ) {
        return res.status(400).json({
            message: 'Enter valid information and password.'
        });
    }

    try {
        const existing = await pool.query(`
            SELECT user_id
            FROM public.users
            WHERE LOWER(email) = $1
        `, [email]);

        if (existing.rowCount) {
            return res.status(409).json({
                message: 'Email already exists.'
            });
        }

        const passwordHash = await bcrypt.hash(password, 10);

        const { rows } = await pool.query(`
            INSERT INTO public.users (
                full_name,
                email,
                password_hash,
                role,
                status
            )
            VALUES ($1, $2, $3, 'student', 'active')
            RETURNING ${columns}
        `, [name, email, passwordHash]);

        return res.status(201).json({
            success: true,
            student: rows[0]
        });

    } catch (error) {
        fail(res, error);
    }
});

// =====================================
// 03. EDIT STUDENT
// =====================================

router.put('/:id', async (req, res) => {
    const id = req.params.id;
    const { name, email, valid } = details(req.body);

    if (!validId(id) || !valid) {
        return res.status(400).json({
            message: 'Invalid student information.'
        });
    }

    try {
        const existing = await pool.query(`
            SELECT user_id
            FROM public.users
            WHERE LOWER(email) = $1
            AND user_id <> $2
        `, [email, id]);

        if (existing.rowCount) {
            return res.status(409).json({
                message: 'Email already exists.'
            });
        }

        const { rows } = await pool.query(`
            UPDATE public.users
            SET
                full_name = $1,
                email = $2,
                updated_at = NOW()
            WHERE user_id = $3
            AND LOWER(role) = 'student'
            RETURNING ${columns}
        `, [name, email, id]);

        if (!rows.length) {
            return res.status(404).json({
                message: 'Student not found.'
            });
        }

        return res.json({
            success: true,
            student: rows[0]
        });

    } catch (error) {
        fail(res, error);
    }
});

// =====================================
// 04. ACTIVATE / DEACTIVATE STUDENT
// =====================================

router.patch('/:id/status', async (req, res) => {
    const id = req.params.id;
    const status = req.body?.status;

    if (
        !validId(id) ||
        !['active', 'inactive'].includes(status)
    ) {
        return res.status(400).json({
            message: 'Invalid student ID or status.'
        });
    }

    try {
        const { rows } = await pool.query(`
            UPDATE public.users
            SET
                status = $1,
                updated_at = NOW()
            WHERE user_id = $2
            AND LOWER(role) = 'student'
            RETURNING ${columns}
        `, [status, id]);

        if (!rows.length) {
            return res.status(404).json({
                message: 'Student not found.'
            });
        }

        return res.json({
            success: true,
            student: rows[0]
        });

    } catch (error) {
        fail(res, error);
    }
});

router.get('/me', async (req, res) => {
            try {
                const { rows } = await pool.query(
                    "SELECT user_id, hsk_id FROM public.users WHERE user_id = $1 AND LOWER(role) = 'admin' AND LOWER(status) = 'active'",
                    [req.user.user_id]
                );

                if (!rows.length) {
                    return res.status(403).json({
                        message: 'Active administrator required.'
                    });
                }

                return res.json({
                    success: true,
                    user: rows[0]
                });

            } catch (error) {
                return res.status(500).json({
                    message: 'Could not load administrator ID.'
                });
            }
        });

module.exports = router;
