
'use strict';

require('dotenv').config();

const express = require('express');
const cors = require('cors');
const path = require('path');

// ============================================
// IMPORT DATABASE
// ============================================

const pool = require('./db');

// ============================================
// IMPORT ROUTES
// ============================================

const authRoutes = require('./routes/auth');
const examRoutes = require('./routes/exams');
const examAccessRoutes = require('./routes/examAccess');
const hskSixRoutes = require('./hsk-six');

const profileRoutes = require('./routes/profile');
const studentRoutes = require('./routes/students');
const levelsRoutes = require('./routes/levels');
const lessonRoutes = require('./routes/lessons');
const certificateRoutes = require('./routes/certificates');
const resultRoutes = require('./routes/results');

const {
    verifyToken,
    allowRoles
} = require('./middleware/authMiddleware');

// ============================================
// INITIALIZE EXPRESS
// ============================================

const app = express();

const PORT = process.env.PORT || 5000;

// ============================================
// GLOBAL MIDDLEWARE
// ============================================

app.use(cors());

app.use(express.json({ limit: '10mb' }));

app.use(express.urlencoded({
    extended: true
}));

// ============================================
// STATIC FRONTEND
// ============================================

app.use(
    express.static(
        path.join(__dirname, '../frontend')
    )
);

// ============================================
// UPLOADS
// ============================================

app.use(
    '/uploads',
    express.static(
        path.join(__dirname, 'uploads')
    )
);

// ============================================
// LESSON EXERCISES
// ============================================

app.use(
    '/api/lessons/admin/exercises',
    require('./routes/lessonExercises')
);

// ============================================
// AUTHENTICATION API
// ============================================

app.use('/api/auth', authRoutes);

// ============================================
// EXAM API
// ============================================

app.use('/api/exams', examRoutes);

// ============================================
// EXAM ACCESS PERMISSION API
// IMPORTANT: MOUNT ONLY ONCE
// ============================================

app.use(
    '/api/exam-access',
    examAccessRoutes
);

// HSK 1–6 Examination API
app.use('/api/hsk6', hskSixRoutes);

// ============================================
// PROFILE API
// ============================================

app.use('/api/profile', profileRoutes);

// ============================================
// STUDENT MANAGEMENT API
// ============================================

app.use('/api/students', studentRoutes);

app.use('/api/admin/students', studentRoutes);

// ============================================
// LEVELS API
// ============================================

app.use('/api/levels', levelsRoutes);

// ============================================
// LESSONS API
// ============================================

app.use('/api/lessons', lessonRoutes);

// ============================================
// CERTIFICATE API
// ============================================

app.use('/api/certificates', certificateRoutes);

// ============================================
// RESULTS API
// ============================================

app.use('/api/results', resultRoutes);

// ============================================
// HOME API
// ============================================

app.get('/', (req, res) => {

    res.json({
        success: true,
        message: 'Welcome to HSK Test Center API',
        status: 'Running',
        version: '1.0.0'
    });

});

// ============================================
// DATABASE HEALTH CHECK
// ============================================

app.get('/api/health', async (req, res) => {

    try {

        const result = await pool.query(
            'SELECT NOW() AS server_time'
        );

        res.json({
            success: true,
            status: 'Connected',
            database: 'PostgreSQL / Supabase',
            server_time: result.rows[0].server_time
        });

    } catch (error) {

        console.error('DATABASE HEALTH ERROR:', error.message);

        res.status(500).json({
            success: false,
            status: 'Error',
            database: 'Disconnected'
        });

    }

});

// ============================================
// PROTECTED ADMIN API
// ============================================

app.get(
    '/api/admin',
    verifyToken,
    allowRoles('admin'),
    (req, res) => {

        res.json({
            success: true,
            message: 'Admin access granted',
            user: req.user
        });

    }
);

// ============================================
// 404 API HANDLER
// ============================================

app.use('/api', (req, res) => {

    res.status(404).json({
        success: false,
        message: 'API endpoint not found',
        path: req.originalUrl
    });

});

// ============================================
// GLOBAL ERROR HANDLER
// ============================================

app.use((error, req, res, next) => {

    console.error('SERVER ERROR:', error.message);

    res.status(error.status || 500).json({
        success: false,
        message: 'Internal server error'
    });

});

// ============================================
// START SERVER
// ============================================

app.listen(PORT, () => {

    console.log('====================================');
    console.log('       HSK TEST CENTER API');
    console.log('====================================');

    console.log(`Server: http://localhost:${PORT}`);

    console.log('Database: PostgreSQL');

    console.log('Exam Access: ENABLED');

    console.log('Student API: ENABLED');

    console.log('Admin API: ENABLED');

    console.log('====================================');

});
