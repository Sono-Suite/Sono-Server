'use strict';
const { AuditLog } = require('./models');
async function audit(action, {actorId = null, targetUserId = null, commentId = null, details = null} = {}, transaction) {
    return AuditLog.create({ action, actorId, targetUserId, commentId, details: details ? JSON.stringify(details) : null }, {transaction});
}
module.exports = {audit};
