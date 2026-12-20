
const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const pool = require('../db');

const router = express.Router();

// ==============================
// REGISTER STUDENT
// ==============================
router.post('/register', async (req, res) => {
    try {
        const { full_name, email, password } = req.body || {};

        if (!full_name || !email || !password) {
            return res.status(400).json({
                message: 'Please fill in all fields'
            });
        }

        const name = full_name.trim();
        const normalizedEmail = email.trim().toLowerCase();

        if (!name || !normalizedEmail) {
            return res.status(400).json({
                message: 'Invalid name or email'
            });
        }

        if (password.length < 8) {
            return res.status(400).json({
                message: 'Password must be at least 8 characters'
            });
        }

        // Check existing email
        const existingUser = await pool.query(
            'SELECT user_id FROM users WHERE email = $1',
            [normalizedEmail]
        );

        if (existingUser.rows.length > 0) {
            return res.status(409).json({
                message: 'Email already exists'
            });
        }

        // Hash password
        const passwordHash = await bcrypt.hash(password, 10);

        // Insert user using actual Supabase columns
        const result = await pool.query(
            `INSERT INTO users
                (full_name, email, password_hash, role, status)
             VALUES ($1, $2, $3, 'student', 'active')
             RETURNING
                user_id,
                full_name,
                email,
                role,
                status`,
            [name, normalizedEmail, passwordHash]
        );

        const user = result.rows[0];

        return res.status(201).json({
            message: 'Registration successful',
            user: {
                user_id: user.user_id,
                full_name: user.full_name,
                email: user.email,
                role: user.role,
                user_role: user.role,
                status: user.status
            }
        });

    } catch (error) {
        console.error('REGISTER ERROR:', error);

        if (error.code === '23505') {
            return res.status(409).json({
                message: 'Email already exists'
            });
        }

        return res.status(500).json({
            message: 'Registration failed'
        });
    }
});


// ==============================
// LOGIN STUDENT
// ==============================
router.post('/login', async (req, res) => {
    try {
        const { email, password } = req.body || {};

        if (!email || !password) {
            return res.status(400).json({
                message: 'Email and password are required'
            });
        }

        const normalizedEmail = email.trim().toLowerCase();

        // Get user from Supabase
        const result = await pool.query(
            `SELECT
                user_id,
                full_name,
                email,
                password_hash,
                role,
                status
             FROM users
             WHERE email = $1`,
            [normalizedEmail]
        );

        if (result.rows.length === 0) {
            return res.status(401).json({
                message: 'Invalid email or password'
            });
        }

        const user = result.rows[0];

        // Check account status
        if (user.status !== 'active') {
            return res.status(403).json({
                message: 'Account is inactive'
            });
        }

        // Verify password
        const isMatch = await bcrypt.compare(
            password,
            user.password_hash
        );

        if (!isMatch) {
            return res.status(401).json({
                message: 'Invalid email or password'
            });
        }

        // Check JWT secret
        if (!process.env.JWT_SECRET) {
            throw new Error('JWT_SECRET is not configured');
        }

        // Generate JWT token
        const token = jwt.sign(
            {
                user_id: user.user_id,
                user_role: user.role,
                role: user.role
            },
            process.env.JWT_SECRET,
            { expiresIn: '1d' }
        );

        return res.json({
            message: 'Login successful',
            token: token,
            user: {
                user_id: user.user_id,
                full_name: user.full_name,
                email: user.email,
                role: user.role,
                user_role: user.role,
                status: user.status
            }
        });

    } catch (error) {
        console.error('LOGIN ERROR:', error);

        return res.status(500).json({
            message: 'Login failed'
        });
    }
});

module.exports = router;

