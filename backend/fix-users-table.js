

require('dotenv').config();
const pool = require('./db');

async function fixUsersTable() {
    try {
        await pool.query(`
            ALTER TABLE users
            ADD COLUMN IF NOT EXISTS is_active
            BOOLEAN NOT NULL DEFAULT TRUE;
        `);

        console.log('Users table updated successfully!');

    } catch (error) {
        console.error(error.message);
        process.exitCode = 1;
    } finally {
        await pool.end();
    }
}

fixUsersTable();
