'use strict';
// Local-only administrator CLI. Do not expose this through an HTTP endpoint.
const {sequelize, User, LevelComment, CommunitySession, AuditLog} = require('./models');
const {audit} = require('./audit');
const {revokeAllSessions} = require('./auth');

async function main() {
    const [command, ...args] = process.argv.slice(2);
    if (!command || command === 'help') {
        console.log(`Usage:
  node community/admin-community.js users [limit]
  node community/admin-community.js sessions USER_UUID
  node community/admin-community.js revoke-all USER_UUID
  node community/admin-community.js suspend USER_UUID REASON
  node community/admin-community.js unsuspend USER_UUID REASON
  node community/admin-community.js delete-comment COMMENT_ID REASON
  node community/admin-community.js audit [limit]
All commands run locally; stop the server before migrations, not for these commands.`);
        return;
    }
    await sequelize.authenticate();
    const [id, ...rest] = args;
    const reason = rest.join(' ').trim();
    if (command === 'users') {
        const limit = Math.min(100, Math.max(1, Number(args[0]) || 20));
        const users = await User.findAll({attributes:['id','displayName','isSuspended'],limit,order:[['createdAt','DESC']]});
        console.table(users.map(u => u.get({plain:true})));
    } else if (command === 'sessions') {
        const user = await User.findByPk(id);
        if (!user) throw new Error('Unknown user');
        console.log(await CommunitySession.count({where:{userId:id, expiresAt:{[require('sequelize').Op.gt]:new Date()}}}));
    } else if (command === 'revoke-all') {
        if (!await User.findByPk(id)) throw new Error('Unknown user');
        console.log('Revoked:', await revokeAllSessions(id));
    } else if (command === 'suspend' || command === 'unsuspend') {
        if (!reason || reason.length > 500) throw new Error('Provide a reason (max 500 characters)');
        await sequelize.transaction(async transaction => {
            const user = await User.findByPk(id,{transaction});
            if (!user) throw new Error('Unknown user');
            await user.update({isSuspended:command==='suspend'},{transaction});
            if (command==='suspend') await CommunitySession.destroy({where:{userId:id},transaction});
            await audit(`user.${command}`, {targetUserId:id,details:{reason}},transaction);
        });
        console.log(command, id);
    } else if (command === 'delete-comment') {
        if (!/^\d+$/.test(id) || !reason || reason.length > 500) throw new Error('Provide numeric comment ID and reason');
        await sequelize.transaction(async transaction => {
            const comment = await LevelComment.findByPk(id,{transaction});
            if (!comment) throw new Error('Unknown comment');
            if (!comment.isDeleted) await comment.update({isDeleted:true},{transaction});
            await audit('comment.moderated', {targetUserId:comment.UserId,commentId:comment.id,details:{reason,levelName:comment.levelName}},transaction);
        });
        console.log('Comment moderated:', id);
    } else if (command === 'audit') {
        const limit = Math.min(100,Math.max(1,Number(args[0])||20));
        const logs = await AuditLog.findAll({limit,order:[['createdAt','DESC']]});
        console.table(logs.map(l=>l.get({plain:true})));
    } else throw new Error('Unknown command');
}
main().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>sequelize.close());
