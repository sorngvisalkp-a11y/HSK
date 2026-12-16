

require('dotenv').config();

const pool = require('./db');
const bcrypt = require('bcryptjs');

async function createAdmin() {
    try {
        const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
        const password = process.env.ADMIN_PASSWORD;

        if (!email || !password) {
            throw new Error('Admin email or password is missing in .env');
        }

        if (password.length < 12) {
            throw new Error('Admin password must be at least 12 characters.');
        }

        const passwordHash = await bcrypt.hash(password, 12);

        const result = await pool.query(
            `INSERT INTO users
                (full_name, email, password_hash, user_role)
             VALUES ($1, $2, $3, 'admin')
             ON CONFLICT (email)
             DO UPDATE SET
                full_name = EXCLUDED.full_name,
                password_hash = EXCLUDED.password_hash,
                user_role = 'admin'
             RETURNING user_id, full_name, email, user_role`,
            ['HSK Administrator', email, passwordHash]
        );

        console.log('Admin account created successfully!');
        console.log(result.rows[0]);

    } catch (error) {
        console.error('Admin creation failed:', error.message);
        process.exitCode = 1;
    } finally {
        await pool.end();
    }
}

createAdmin();
