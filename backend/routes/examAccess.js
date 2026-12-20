
const express = require('express');
const router = express.Router();

const pool = require('../db');
const {
    verifyToken,
    allowRoles
} = require('../middleware/authMiddleware');

// ==========================================
// 1. STUDENT: REQUEST EXAM PERMISSION
// POST /api/exam-access/request
// ==========================================
router.post('/request', verifyToken, async (req, res) => {
    try {
        const userId = req.user.user_id;
        const level = Number(req.body.level);

        if (!Number.isInteger(level) || level < 1 || level > 6) {
            return res.status(400).json({
                success: false,
                message: 'HSK level must be between 1 and 6.'
            });
        }

        // Check whether student already attempted this level
        const attempt = await pool.query(
            `SELECT id
             FROM hsk6.attempts
             WHERE user_id = $1 AND level = $2`,
            [userId, level]
        );

        if (attempt.rows.length > 0) {
            return res.status(409).json({
                success: false,
                message: 'You have already used your exam attempt.'
            });
        }

        // Check existing pending or approved request
        const existing = await pool.query(
            `SELECT id, status
             FROM hsk6.exam_access_requests
             WHERE user_id = $1
               AND level = $2
               AND status IN ('pending', 'approved')
             LIMIT 1`,
            [userId, level]
        );

        if (existing.rows.length > 0) {
            return res.status(409).json({
                success: false,
                message: `Existing request status: ${existing.rows[0].status}.`,
                request: existing.rows[0]
            });
        }

        // Create new request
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

        if (error.code === '23505') {
            return res.status(409).json({
                success: false,
                message: 'An exam request already exists.'
            });
        }

        return res.status(500).json({
            success: false,
            message: 'Unable to submit exam request.'
        });
    }
});


// ==========================================
// 2. STUDENT: VIEW OWN REQUESTS
// GET /api/exam-access/my-requests
// ==========================================
router.get('/my-requests', verifyToken, async (req, res) => {
    try {
        const result = await pool.query(
            `SELECT
                id,
                level,
                status,
                requested_at,
                reviewed_at,
                admin_note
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
        console.error('MY REQUESTS ERROR:', error);

        return res.status(500).json({
            success: false,
            message: 'Unable to load requests.'
        });
    }
});


// ==========================================
// 3. ADMIN: VIEW ALL REQUESTS
// GET /api/exam-access/admin/requests
// ==========================================
router.get(
    '/admin/requests',
    verifyToken,
    allowRoles('admin', 'super_admin'),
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
                 ORDER BY r.requested_at DESC`
            );

            return res.json({
                success: true,
                requests: result.rows
            });

        } catch (error) {
            console.error('ADMIN REQUEST ERROR:', error);

            return res.status(500).json({
                success: false,
                message: 'Unable to load exam requests.'
            });
        }
    }
);


// ==========================================
// 4. ADMIN: APPROVE / REJECT / REVOKE
// PATCH /api/exam-access/admin/:requestId
// ==========================================
router.patch(
    '/admin/:requestId',
    verifyToken,
    allowRoles('admin', 'super_admin'),
    async (req, res) => {
        try {
            const requestId = Number(req.params.requestId);
            const { status, admin_note } = req.body;

            const allowedStatuses = [
                'approved',
                'rejected',
                'revoked'
            ];

            if (
                !Number.isSafeInteger(requestId) ||
                requestId <= 0 ||
                !allowedStatuses.includes(status)
            ) {
                return res.status(400).json({
                    success: false,
                    message: 'Invalid request ID or status.'
                });
            }

            const result = await pool.query(
                `UPDATE hsk6.exam_access_requests
                 SET status = $1,
                     reviewed_by = $2,
                     reviewed_at = NOW(),
                     admin_note = $3
                 WHERE id = $4
                   AND status = 'pending'
                 RETURNING *`,
                [
                    status,
                    req.user.user_id,
                    admin_note || null,
                    requestId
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
                message: `Request ${status} successfully.`,
                request: result.rows[0]
            });

        } catch (error) {
            console.error('REVIEW REQUEST ERROR:', error);

            if (error.code === '23505') {
                return res.status(409).json({
                    success: false,
                    message: 'Another active approval already exists.'
                });
            }

            return res.status(500).json({
                success: false,
                message: 'Unable to review request.'
            });
        }
    }
);


// ==========================================
// 5. STUDENT: CHECK EXAM APPROVAL STATUS
// GET /api/exam-access/:level/status
// ==========================================

router.get('/:level/status', verifyToken, async (req, res) => {
    try {
        const userId = req.user.user_id;
        const level = Number(req.params.level);

        if (!Number.isInteger(level) || level < 1 || level > 6) {
            return res.status(400).json({
                success: false,
                message: 'Invalid HSK level.'
            });
        }

        // Get latest permission request
        const requestResult = await pool.query(
            `SELECT
                id,
                level,
                status,
                requested_at,
                reviewed_at,
                admin_note
             FROM hsk6.exam_access_requests
             WHERE user_id = $1
               AND level = $2
             ORDER BY requested_at DESC, id DESC
             LIMIT 1`,
            [userId, level]
        );

        if (!requestResult.rows.length) {
            return res.json({
                success: true,
                has_request: false,
                status: null,
                can_start: false,
                message: 'No exam permission request found.'
            });
        }

        const request = requestResult.rows[0];

        // Check existing exam attempt
        const attemptResult = await pool.query(
            `SELECT
                id,
                finished_at,
                ends_at
             FROM hsk6.attempts
             WHERE user_id = $1
               AND level = $2
             LIMIT 1`,
            [userId, level]
        );

        const attempt = attemptResult.rows[0] || null;

        const approved = request.status === 'approved';

        const attemptAvailable =
            !attempt ||
            (
                attempt.finished_at === null &&
                new Date(attempt.ends_at) > new Date()
            );

        const canStart = approved && attemptAvailable;

        return res.json({
            success: true,
            has_request: true,
            request: request,
            status: request.status,
            can_start: canStart,
            attempt_exists: !!attempt,
            message: approved
                ? (canStart
                    ? 'Your exam permission is approved.'
                    : 'Your exam attempt has already been used or expired.')
                : 'Waiting for Admin approval.'
        });

    } catch (error) {
        console.error('CHECK EXAM STATUS ERROR:', error);

        return res.status(500).json({
            success: false,
            message: 'Unable to check exam permission status.'
        });
    }
});

// ==========================================
// 5. STUDENT: START / RESUME EXAM
// POST /api/exam-access/:level/start
// ==========================================
router.post('/:level/start', verifyToken, async (req, res) => {
    const client = await pool.connect();

    try {
        const userId = req.user.user_id;
        const level = Number(req.params.level);

        if (!Number.isInteger(level) || level < 1 || level > 6) {
            return res.status(400).json({
                success: false,
                message: 'Invalid HSK level.'
            });
        }

        await client.query('BEGIN');

        // Lock approved request during exam creation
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

            return res.status(403).json({
                success: false,
                message: 'Admin approval is required.'
            });
        }

        // Check existing attempt
        const existing = await client.query(
            `SELECT *
             FROM hsk6.attempts
             WHERE user_id = $1
               AND level = $2
             LIMIT 1`,
            [userId, level]
        );

        if (existing.rows.length > 0) {
            const attempt = existing.rows[0];

            if (attempt.finished_at !== null) {
                await client.query('ROLLBACK');

                return res.status(409).json({
                    success: false,
                    message: 'You have already completed this exam.'
                });
            }

            if (new Date(attempt.ends_at) <= new Date()) {
                await client.query('ROLLBACK');

                return res.status(409).json({
                    success: false,
                    message: 'Your exam time has expired.'
                });
            }

            await client.query('COMMIT');

            return res.json({
                success: true,
                resumed: true,
                message: 'Continuing your existing exam.',
                attempt
            });
        }

        // Get published exam
        const exam = await client.query(
            `SELECT exam_id, duration_minutes
             FROM public.exams
             WHERE level_id = $1
               AND status = 'published'
             ORDER BY version DESC, exam_id DESC
             LIMIT 1`,
            [level]
        );

        if (!exam.rows.length) {
            await client.query('ROLLBACK');

            return res.status(404).json({
                success: false,
                message: 'No published exam found for this level.'
            });
        }

        // Create only one attempt
        const result = await client.query(
            `INSERT INTO hsk6.attempts
                (user_id, level, started_at, ends_at, work, revision)
             VALUES (
                $1,
                $2,
                NOW(),
                NOW() + ($3 * INTERVAL '1 minute'),
                '{}'::jsonb,
                1
             )
             RETURNING *`,
            [
                userId,
                level,
                exam.rows[0].duration_minutes
            ]
        );

        await client.query('COMMIT');

        return res.status(201).json({
            success: true,
            resumed: false,
            message: 'Exam started successfully.',
            attempt: result.rows[0]
        });

    } catch (error) {
        await client.query('ROLLBACK');

        console.error('START EXAM ERROR:', error);

        if (error.code === '23505') {
            return res.status(409).json({
                success: false,
                message: 'Only one exam attempt is allowed per level.'
            });
        }

        return res.status(500).json({
            success: false,
            message: 'Unable to start exam.'
        });

    } finally {
        client.release();
    }
});

module.exports = router;
