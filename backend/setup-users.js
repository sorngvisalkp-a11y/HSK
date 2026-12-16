
const pool = require('./db');

async function setupUsersTable() {
    try {
        await pool.query(`
            CREATE TABLE IF NOT EXISTS users (
                user_id SERIAL PRIMARY KEY,
                full_name VARCHAR(150) NOT NULL,
                email VARCHAR(255) UNIQUE NOT NULL,
                password_hash TEXT NOT NULL,
                user_role VARCHAR(20) NOT NULL DEFAULT 'student',
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            );
        `);

        console.log('Users table created successfully!');
    } catch (error) {
        console.error('Database Error:', error.message);
        process.exitCode = 1;
    } finally {
        await pool.end();
    }
}

setupUsersTable();

