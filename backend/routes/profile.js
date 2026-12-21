const express = require('express');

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

        await attachPhoto(result.rows[0], res);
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

        await attachPhoto(result.rows[0], res);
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

// HSK-Profile-Storage-1
// The existing certificate generator already uses @napi-rs/canvas.
// Only a bounded JPEG thumbnail is accepted. Discard all original metadata.
async function profileJpeg(value) {
    if (typeof value !== 'string' || value.length > 88000 || !/^\/9j\/[A-Za-z0-9+/]*={0,2}$/.test(value)) return null;
    const b = Buffer.from(value, 'base64');
    if (b.length < 100 || b.length > 65536 || b.toString('base64') !== value ||
        b.readUInt16BE(b.length - 2) !== 0xffd9) return null;
    // Check the frame size before invoking a decoder.
    let ok = false;
    for (let i = 2; i + 4 < b.length;) {
        if (b[i] !== 0xff) return null;
        const code = b[i + 1], size = b.readUInt16BE(i + 2);
        if (size < 2 || i + 2 + size > b.length) return null;
        if (code === 0xc0 || code === 0xc2) {
            if (size < 8 || b[i + 4] !== 8 || b.readUInt16BE(i + 5) !== 384 ||
                b.readUInt16BE(i + 7) !== 384) return null;
            ok = true;
            break;
        }
        if (![0xdb, 0xc4, 0xdd, 0xfe].includes(code) && !(code >= 0xe0 && code <= 0xef)) return null;
        i += 2 + size;
    }
    if (!ok) return null;
    const { loadImage, createCanvas } = require('@napi-rs/canvas');
    const image = await loadImage(b).catch(() => null);
    if (!image || image.width !== 384 || image.height !== 384) return null;
    const canvas = createCanvas(384, 384);
    canvas.getContext('2d').drawImage(image, 0, 0);
    return canvas.encode('jpeg', 86);
}

async function attachPhoto(user, res) {
    res.set('Cache-Control', 'private, no-store');
    try {
        const photo = await pool.query(
            'SELECT jpeg FROM hsk6.profile_photos WHERE user_id = $1', [user.user_id]);
        if (photo.rows[0]) user.profile_image = 'data:image/jpeg;base64,' + photo.rows[0].jpeg.toString('base64');
    } catch (e) {
        // The table is created on the first upload, so keep legacy paths until then.
        if (e.code !== '42P01') {
            user.photo_unavailable = true;
            console.error('Profile image read failed', e.code || 'DB');
        }
    }
}

async function preparePhotos() {
    const db = await pool.connect();
    try {
        await db.query('BEGIN');
        await db.query('SELECT pg_advisory_xact_lock(718386162)');
        await db.query(`CREATE TABLE IF NOT EXISTS hsk6.profile_photos (
            user_id bigint PRIMARY KEY REFERENCES public.users(user_id) ON DELETE CASCADE,
            jpeg bytea NOT NULL CHECK (octet_length(jpeg) BETWEEN 1 AND 262144),
            updated_at timestamptz NOT NULL DEFAULT now()
        )`);
        await db.query('REVOKE ALL ON hsk6.profile_photos FROM PUBLIC');
        await db.query('COMMIT');
    } catch (e) {
        await db.query('ROLLBACK').catch(() => {});
        throw e;
    } finally { db.release(); }
}

router.post('/photo', verifyToken, async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    try {
        if (!req.is('application/json')) return res.status(415).json({message:'Refresh the profile page and choose the picture again.'});
        const userId = req.user.user_id;
        const jpeg = await profileJpeg(req.body?.photo);
        if (!jpeg) return res.status(400).json({message:'Invalid photo. Choose another JPG, PNG or WEBP file.'});
        const save = () => pool.query(`
            INSERT INTO hsk6.profile_photos (user_id, jpeg)
            SELECT user_id, $2::bytea FROM public.users WHERE user_id = $1 AND status = 'active'
            ON CONFLICT (user_id) DO UPDATE SET jpeg = EXCLUDED.jpeg, updated_at = now()
            RETURNING user_id`, [userId, jpeg]);
        let saved;
        try { saved = await save(); }
        catch (e) {
            if (e.code !== '42P01') throw e;
            await preparePhotos();
            saved = await save();
        }
        if (!saved.rows.length) return res.status(403).json({message:'Active account required.'});
        return res.json({message:'Photo saved.', profile_image:'data:image/jpeg;base64,' + jpeg.toString('base64')});
    } catch (e) {
        console.error('Profile image save failed', e.code || 'IMAGE');
        return res.status(500).json({message:['42501','3F000','42P01'].includes(e.code)
            ? 'Profile photo storage is unavailable. Check the hsk6 database permissions.'
            : 'Photo could not be saved. Please try again.'});
    }
});

module.exports = router;