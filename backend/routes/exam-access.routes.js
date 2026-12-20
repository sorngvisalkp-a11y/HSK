
const express = require('express');
const router = express.Router();

const pool = require('../db');

const {
    verifyToken,
    allowRoles
} = require('../middleware/authMiddleware');

const ADMIN_ROLES = ['admin', 'super_admin'];
const VALID_LEVELS = [1, 2, 3, 4, 5, 6];

// ============================================
// 1. STUDENT REQUEST EXAM PERMISSION
// ============================================

router.post('/request', verifyToken, async (req, res) => {
    try {
        const userId = req.user.user_id;
        const level = Number(req.body.level);

        if (!VALID_LEVELS.includes(level)) {
            return res.status(400).json({
                success: false,
                message: 'Invalid HSK level.'
            });
        }

        // One exam attempt per student per level
        const attempt = await pool.query(
            `SELECT id
             FROM hsk6.attempts
             WHERE user_id = $1 AND level = $2`,
            [userId, level]
        );

        if (attempt.rows.length) {
            return res.status(409).json({
                success: false,
                message: 'You have already used your exam attempt.'
            });
        }

        // Check existing request
        const existing = await pool.query(
            `SELECT id, status
             FROM hsk6.exam_access_requests
             WHERE user_id = $1
               AND level = $2
               AND status IN ('pending', 'approved')
             LIMIT 1`,
            [userId, level]
        );

        if (existing.rows.length) {
            return res.status(409).json({
                success: false,
                message: 'An active request already exists.',
                request: existing.rows[0]
            });
        }

        const result = await pool.query(
            `INSERT INTO hsk6.exam_access_requests
                (user_id, level, status, requested_at)
             VALUES ($1, $2, 'pending', NOW())
             RETURNING *`,
            [userId, level]
        );

        return res.status(201).json({
            success: true,
            message: 'Exam permission request submitted.',
            request: result.rows[0]
        });

    } catch (error) {
        console.error('EXAM REQUEST ERROR:', error);

        return res.status(500).json({
            success: false,
            message: 'Unable to submit exam request.'
        });
    }
});

// ============================================
// 2. STUDENT VIEW OWN REQUESTS
// ============================================

router.get('/my-requests', verifyToken, async (req, res) => {
    try {
        const result = await pool.query(
            `SELECT *
             FROM hsk6.exam_access_requests
             WHERE user_id = $1
             ORDER BY requested_at DESC`,
            [req.user.user_id]
        );

        return res.json({
            success: true,
            requests: result.rows
        });

    } catch (error) {
        console.error(error);

        return res.status(500).json({
            success: false,
            message: 'Unable to load requests.'
        });
    }
});

// ============================================
// 3. ADMIN VIEW ALL REQUESTS
// ============================================

router.get(
    '/admin/requests',
    verifyToken,
    allowRoles(...ADMIN_ROLES),
    async (req, res) => {
        try {
            const result = await pool.query(
                `SELECT
                    r.id,
                    r.user_id,
                    u.hsk_id,
                    u.full_name,
                    u.email,
                    r.level,
                    r.status,
                    r.requested_at,
                    r.reviewed_by,
                    r.reviewed_at,
                    r.admin_note
                 FROM hsk6.exam_access_requests r
                 JOIN public.users u
                   ON u.user_id = r.user_id
                 ORDER BY
                    CASE WHEN r.status = 'pending'
                         THEN 1 ELSE 2 END,
                    r.requested_at DESC`
            );

            return res.json({
                success: true,
                total: result.rows.length,
                requests: result.rows
            });

        } catch (error) {
            console.error(error);

            return res.status(500).json({
                success: false,
                message: 'Unable to load requests.'
            });
        }
    }
);

// ============================================
// 4. ADMIN APPROVE / REJECT / REVOKE
// ============================================

router.patch(
    '/admin/:requestId',
    verifyToken,
    allowRoles(...ADMIN_ROLES),
    async (req, res) => {
        try {
            const requestId = Number(req.params.requestId);
            const { status, admin_note } = req.body;

            if (!Number.isSafeInteger(requestId) || requestId <= 0) {
                return res.status(400).json({
                    success: false,
                    message: 'Invalid request ID.'
                });
            }

            if (!['approved', 'rejected', 'revoked'].includes(status)) {
                return res.status(400).json({
                    success: false,
                    message: 'Invalid status.'
                });
            }

            const previousStatus =
                status === 'revoked' ? 'approved' : 'pending';

            const result = await pool.query(
                `UPDATE hsk6.exam_access_requests
                 SET
                    status = $1,
                    reviewed_by = $2,
                    reviewed_at = NOW(),
                    admin_note = $3
                 WHERE id = $4
                   AND status = $5
                 RETURNING *`,
                [
                    status,
                    req.user.user_id,
                    admin_note || null,
                    requestId,
                    previousStatus
                ]
            );

            if (!result.rows.length) {
                return res.status(409).json({
                    success: false,
                    message: 'Request not found or already reviewed.'
                });
            }

            return res.json({
                success: true,
                message: `Exam request ${status} successfully.`,
                request: result.rows[0]
            });

        } catch (error) {
            console.error(error);

            return res.status(500).json({
                success: false,
                message: 'Unable to update exam permission.'
            });
        }
    }
);

// ============================================
// 5. STUDENT CHECK EXAM PERMISSION
// ============================================

router.get('/:level/status', verifyToken, async (req, res) => {
    try {
        const userId = req.user.user_id;
        const level = Number(req.params.level);

        if (!VALID_LEVELS.includes(level)) {
            return res.status(400).json({
                success: false,
                message: 'Invalid HSK level.'
            });
        }

        const result = await pool.query(
            `SELECT
                r.*,
                a.id AS attempt_id,
                a.finished_at
             FROM hsk6.exam_access_requests r
             LEFT JOIN hsk6.attempts a
               ON a.user_id = r.user_id
              AND a.level = r.level
             WHERE r.user_id = $1
               AND r.level = $2
             ORDER BY r.requested_at DESC
             LIMIT 1`,
            [userId, level]
        );

        if (!result.rows.length) {
            return res.json({
                success: true,
                has_request: false,
                can_start: false
            });
        }

        const request = result.rows[0];

        const canStart =
            request.status === 'approved' &&
            request.attempt_id === null;

        return res.json({
            success: true,
            has_request: true,
            status: request.status,
            can_start: canStart,
            request
        });

    } catch (error) {
        console.error(error);

        return res.status(500).json({
            success: false,
            message: 'Unable to check permission.'
        });
    }
});

// ============================================
// 6. STUDENT START EXAM - ONE ATTEMPT ONLY
// ============================================

router.post('/:level/start', verifyToken, async (req, res) => {
    const client = await pool.connect();
    let transactionStarted = false;

    try {
        const userId = req.user.user_id;
        const level = Number(req.params.level);

        if (!VALID_LEVELS.includes(level)) {
            return res.status(400).json({
                success: false,
                message: 'Invalid HSK level.'
            });
        }

        await client.query('BEGIN');
        transactionStarted = true;

        // Lock approved permission
        const permission = await client.query(
            `SELECT id
             FROM hsk6.exam_access_requests
             WHERE user_id = $1
               AND level = $2
               AND status = 'approved'
             FOR UPDATE`,
            [userId, level]
        );

        if (!permission.rows.length) {
            await client.query('ROLLBACK');
            transactionStarted = false;

            return res.status(403).json({
                success: false,
                message: 'Admin approval is required.'
            });
        }

        // Check previous attempt
        const existing = await client.query(
            `SELECT *
             FROM hsk6.attempts
             WHERE user_id = $1
               AND level = $2
             LIMIT 1`,
            [userId, level]
        );

        if (existing.rows.length) {
            const attempt = existing.rows[0];

            if (attempt.finished_at !== null) {
                await client.query('ROLLBACK');
                transactionStarted = false;

                return res.status(409).json({
                    success: false,
                    message: 'You have already completed this exam.',
                    attempt
                });
            }

            if (
                !attempt.ends_at ||
                new Date(attempt.ends_at).getTime() <= Date.now()
            ) {
                await client.query('ROLLBACK');
                transactionStarted = false;

                return res.status(409).json({
                    success: false,
                    message: 'Exam time has expired.',
                    attempt
                });
            }

            await client.query('COMMIT');
            transactionStarted = false;

            return res.json({
                success: true,
                resumed: true,
                attempt
            });
        }

        // Get enabled exam paper
        const paper = await client.query(
            `SELECT minutes
             FROM hsk6.papers
             WHERE level = $1
               AND enabled = TRUE
             LIMIT 1`,
            [level]
        );

        if (!paper.rows.length) {
            await client.query('ROLLBACK');
            transactionStarted = false;

            return res.status(403).json({
                success: false,
                message: 'Exam is disabled by Admin.'
            });
        }

        const duration = Number(paper.rows[0].minutes);

        if (!Number.isInteger(duration) || duration <= 0) {
            throw new Error('Invalid exam duration.');
        }

        // Create only one attempt
        const result = await client.query(
            `INSERT INTO hsk6.attempts
                (
                    user_id,
                    level,
                    started_at,
                    ends_at,
                    work,
                    revision
                )
             VALUES (
                    $1,
                    $2,
                    NOW(),
                    NOW() + ($3 * INTERVAL '1 minute'),
                    '{}'::jsonb,
                    1
                )
             RETURNING *`,
            [userId, level, duration]
        );

        await client.query('COMMIT');
        transactionStarted = false;

        return res.status(201).json({
            success: true,
            resumed: false,
            duration_minutes: duration,
            attempt: result.rows[0]
        });

    } catch (error) {
        if (transactionStarted) {
            await client.query('ROLLBACK');
        }

        console.error('START EXAM ERROR:', error);

        return res.status(500).json({
            success: false,
            message: 'Unable to start exam.'
        });

    } finally {
        client.release();
    }
});

module.exports = router;
