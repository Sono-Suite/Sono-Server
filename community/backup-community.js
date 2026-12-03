'use strict';

// Run from the project root: node community/backup-community.js
// SQLite-only, online consistent snapshot using SQLite's VACUUM INTO.
const fs = require('node:fs');
const path = require('node:path');
const sequelize = require('./database');
const { database } = require('../config');

async function main() {
    if (database.dialect !== 'sqlite') {
        throw new Error('This backup script supports SQLite only. Use native backups for your SQL database.');
    }
    const backupDir = path.resolve(__dirname, '..', 'backups');
    fs.mkdirSync(backupDir, { recursive: true, mode: 0o700 });
    const filename = `community-${new Date().toISOString().replace(/[:.]/g, '-')}.sqlite`;
    const output = path.join(backupDir, filename);
    // SQLite does not accept a bind parameter for VACUUM INTO; quote the path safely.
    const escaped = output.replace(/'/g, "''");
    try {
        await sequelize.authenticate();
        await sequelize.query(`VACUUM INTO '${escaped}'`);
        console.log(`[Community] Backup created: ${output}`);
    } finally {
        await sequelize.close();
    }
}

main().catch(error => {
    console.error('[Community] Backup failed:', error);
    process.exitCode = 1;
});
