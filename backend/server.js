
const express = require('express');
const cors = require('cors');
const authRoutes = require('./routes/auth');
const examRoutes = require('./routes/exams');
const profileRoutes = require('./routes/profile');
const {
    verifyToken,
    allowRoles
} = require('./middleware/authMiddleware');
const pool = require('./db');

const app = express();
const PORT = 5000;

// Middleware
app.use(cors());
app.use(express.json());


app.use(express.static(require('path').join(__dirname, '../frontend')));
app.use(
    '/uploads',
    express.static(require('path').join(__dirname, 'uploads'))
);

app.use('/api/auth', authRoutes);
app.use('/api/exams', examRoutes);
app.use('/api/profile', profileRoutes);

// Home API
app.get('/', (req, res) => {
    res.json({
        message: 'Welcome to HSK Test Center API',
        status: 'Running'
    });
});

// Database Health Check
app.get('/api/health', async (req, res) => {
    try {
        const result = await pool.query(
            'SELECT NOW() AS server_time'
        );

        res.json({
            status: 'success',
            database: 'connected',
            server_time: result.rows[0].server_time
        });

    } catch (error) {
        res.status(500).json({
            status: 'error',
            database: 'disconnected'
        });
    }
});

// Get HSK Levels
app.get('/api/levels', async (req, res) => {
    try {
        const result = await pool.query(
            'SELECT * FROM hsk_levels ORDER BY level_number'
        );

        res.json(result.rows);

    } catch (error) {
        res.status(500).json({
            message: 'Failed to load HSK levels'
        });
    }
});


// Protected User Profile API
app.get('/api/profile', verifyToken, async (req, res) => {
    try {
        const result = await pool.query(
            `SELECT user_id, full_name, email, user_role
             FROM users
             WHERE user_id = $1`,
            [req.user.user_id]
        );

        if (result.rows.length === 0) {
            return res.status(404).json({
                message: 'User not found'
            });
        }

        res.json({
            message: 'User profile loaded successfully',
            user: result.rows[0]
        });

    } catch (error) {
        console.error('Profile error:', error);

        res.status(500).json({
            message: 'Failed to load user profile'
        });
    }
});

// Admin Protected API
app.get('/api/admin',
    verifyToken,
    allowRoles('admin'),
    (req, res) => {
        res.json({
            message: 'Admin access granted',
            user: req.user
        });
    }
);
// Start Server
app.listen(PORT, () => {
    console.log(`HSK Test Center API running at http://localhost:${PORT}`);
});
