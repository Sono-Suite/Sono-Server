'use strict';
// Run once with the server stopped, AFTER backing up SQLite.
const {sequelize, User, AuditLog} = require('./models');
async function main() {
    await sequelize.authenticate();
    const qi = sequelize.getQueryInterface();
    const columns = await qi.describeTable(User.getTableName());
    if (!columns.isSuspended) {
        await qi.addColumn(User.getTableName(), 'isSuspended', {
            type: require('sequelize').DataTypes.BOOLEAN,
            allowNull: false,
            defaultValue: false
        });
        console.log('Added Users.isSuspended');
    }
    await AuditLog.sync();
    console.log('Security migration complete');
}
main().catch(e => { console.error(e); process.exitCode = 1; }).finally(() => sequelize.close());
