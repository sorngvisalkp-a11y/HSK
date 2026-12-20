const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');

const pool = require('../db');
const { verifyToken } = require('../middleware/authMiddleware');

const router = express.Router();

// ==========================================
// VERCEL ENVIRONMENT DETECTION
// ==========================================

const isVercel =
    process.env.VERCEL === '1' ||
    __dirname.startsWith('/var/task/');

// ==========================================
// UPLOAD DIRECTORY
// ==========================================

const uploadDir = path.join(__dirname, '..', 'uploads');

// Create upload directory only on local server
if (!isVercel) {
    fs.mkdirSync(uploadDir, { recursive: true });
}

// ==========================================
// MULTER STORAGE
// ==========================================

const storage = multer.diskStorage({
    destination: (req, file, cb) => {
        cb(null, uploadDir);
    },

    filename: (req, file, cb) => {
        const ext = path.extname(file.originalname).toLowerCase();

        cb(
            null,
            `profile-${req.user.user_id}-${Date.now()}${ext}`
        );
    }
});

// ==========================================
// UPLOAD CONFIGURATION
// ==========================================

const upload = multer({
    storage,

    limits: {
        fileSize: 5 * 1024 * 1024
    },

    fileFilter: (req, file, cb) => {
        const allowed = [
            'image/jpeg',
            'image/png',
            'image/webp'
        ];

        if (!allowed.includes(file.mimetype)) {
            return cb(
                new Error('Only JPG, PNG and WEBP are allowed.')
            );
        }

        cb(null, true);
    }
});

// ==========================================
// GET PROFILE
// GET /api/profile
// ==========================================

router.get('/', verifyToken, async (req, res) => {
    try {
        const result = await pool.query(`
            SELECT
                user_id,
                full_name,
                email,
                role AS user_role,
                status,
                profile_image
            FROM users
            WHERE user_id = $1
        `, [req.user.user_id]);

        if (result.rows.length === 0) {
            return res.status(404).json({
                message: 'User not found'
            });
        }

        res.json({
            message: 'Profile loaded successfully',
            user: result.rows[0]
        });

    } catch (error) {
        console.error('Profile error:', error);

        res.status(500).json({
            message: 'Failed to load profile'
        });
    }
});

// ==========================================
// UPDATE PROFILE
// PUT /api/profile/update
// ==========================================

router.put('/update', verifyToken, async (req, res) => {
    try {
        const fullName = String(
            req.body.full_name || ''
        ).trim();

        const email = String(
            req.body.email || ''
        ).trim();

        if (!fullName || !email) {
            return res.status(400).json({
                message: 'Full name and email are required'
            });
        }

        // Check duplicate email
        const existing = await pool.query(`
            SELECT user_id
            FROM users
            WHERE LOWER(email) = LOWER($1)
            AND user_id <> $2
        `, [
            email,
            req.user.user_id
        ]);

        if (existing.rows.length > 0) {
            return res.status(409).json({
                message: 'Email already exists'
            });
        }

        // Update user information
        const result = await pool.query(`
            UPDATE users
            SET
                full_name = $1,
                email = $2,
                updated_at = NOW()
            WHERE user_id = $3
            RETURNING
                user_id,
                full_name,
                email,
                role AS user_role,
                status,
                profile_image
        `, [
            fullName,
            email,
            req.user.user_id
        ]);

        if (result.rows.length === 0) {
            return res.status(404).json({
                message: 'User not found'
            });
        }

        res.json({
            message: 'Profile updated successfully',
            user: result.rows[0]
        });

    } catch (error) {
        console.error('Update profile error:', error);

        res.status(500).json({
            message: 'Failed to update profile'
        });
    }
});

// ==========================================
// UPLOAD PROFILE PHOTO
// POST /api/profile/photo
// ==========================================

router.post(
    '/photo',
    verifyToken,

    (req, res, next) => {

        // Prevent writing files on Vercel
        if (isVercel) {
            return res.status(503).json({
                message: 'Profile photo uploads are temporarily unavailable.'
            });
        }

        upload.single('profileImage')(req, res, (err) => {

            if (err) {
                return res.status(400).json({
                    message: err.message
                });
            }

            next();
        });
    },

    async (req, res) => {
        try {
            if (!req.file) {
                return res.status(400).json({
                    message: 'Please select a picture'
                });
            }

            const imagePath = `/uploads/${req.file.filename}`;

            // Save image path to PostgreSQL
            await pool.query(`
                UPDATE users
                SET
                    profile_image = $1,
                    updated_at = NOW()
                WHERE user_id = $2
            `, [
                imagePath,
                req.user.user_id
            ]);

            res.json({
                message: 'Profile picture uploaded successfully',
                profile_image: imagePath
            });

        } catch (error) {

            // Remove uploaded file if database update fails
            if (
                req.file &&
                req.file.path &&
                fs.existsSync(req.file.path)
            ) {
                try {
                    fs.unlinkSync(req.file.path);
                } catch (cleanupError) {
                    console.error(
                        'File cleanup error:',
                        cleanupError
                    );
                }
            }

            console.error('Photo upload error:', error);

            res.status(500).json({
                message: 'Failed to upload picture'
            });
        }
    }
);

// ==========================================
// EXPORT ROUTER
// ==========================================

module.exports = router;