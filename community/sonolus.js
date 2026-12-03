'use strict';

const { Op } = require('sequelize');
const { User, LevelLike, LevelComment } = require('./models');
const { authenticateSonolusProfile, resolveSession } = require('./auth');
const { audit } = require('./audit');

const PAGE_SIZE = 20;
const MAX_COMMENT_LENGTH = 2000;
const COMMENT_COOLDOWN_MS = 10_000;
const MAX_COMMENTS_PER_HOUR = 30;
const HOUR_MS = 60 * 60 * 1000;

const form = (title, options = {}, confirmation = false) => ({
    title: { en: title },
    requireConfirmation: confirmation,
    options
});

const commentTextOption = {
    name: { en: 'Comment' },
    type: 'textArea',
    required: true,
    placeholder: { en: 'Write a comment...' },
    def: '',
    limit: MAX_COMMENT_LENGTH,
    shortcuts: []
};

function levelExists(level, name) {
    return typeof name === 'string' && level.items.some(item => item.name === name);
}

function toComment(row, user = null) {
    return {
        name: String(row.id),
        author: { en: row.User?.displayName || 'Unknown User' },
        time: new Date(row.createdAt).getTime(),
        content: { en: row.content },
        actions: { delete: Boolean(user && user.id === row.UserId) }
    };
}

async function getComments(levelName, limit, offset = 0, user = null) {
    const rows = await LevelComment.findAll({
        where: { levelName, isDeleted: false },
        include: [{ model: User, attributes: ['id', 'displayName'] }],
        order: [['createdAt', 'DESC'], ['id', 'DESC']],
        limit,
        offset
    });
    return rows.map(row => toComment(row, user));
}

// Serialize comment creation per user within one Node.js process so two simultaneous
// requests cannot both pass the cooldown check. For multiple server instances,
// enforce limits with a shared database/Redis mechanism instead.
const commentQueues = new Map();
async function withUserCommentLock(userId, task) {
    const previous = commentQueues.get(userId) || Promise.resolve();
    let release;
    const current = new Promise(resolve => { release = resolve; });
    const tail = previous.then(() => current);
    commentQueues.set(userId, tail);
    await previous;
    try {
        return await task();
    } finally {
        release();
        if (commentQueues.get(userId) === tail) commentQueues.delete(userId);
    }
}

async function submitComment(itemName, user, rawContent) {
    if (typeof rawContent !== 'string') return 400;
    const content = rawContent.trim();
    if (!content || content.length > MAX_COMMENT_LENGTH) return 400;

    return withUserCommentLock(user.id, async () => {
        const now = Date.now();
        const sinceHour = new Date(now - HOUR_MS);
        const recent = await LevelComment.findOne({
            where: { UserId: user.id, createdAt: { [Op.gt]: new Date(now - COMMENT_COOLDOWN_MS) } },
            order: [['createdAt', 'DESC']]
        });
        if (recent) return 429;

        const hourlyCount = await LevelComment.count({
            where: { UserId: user.id, createdAt: { [Op.gt]: sinceHour } }
        });
        if (hourlyCount >= MAX_COMMENTS_PER_HOUR) return 429;

        const duplicate = await LevelComment.findOne({
            where: {
                UserId: user.id,
                levelName: itemName,
                content,
                isDeleted: false,
                createdAt: { [Op.gt]: sinceHour }
            }
        });
        if (duplicate) return 409;

        const comment = await LevelComment.create({
            levelName: itemName,
            UserId: user.id,
            content,
            isDeleted: false
        });
        await audit('comment.created', {actorId: user.id, targetUserId: user.id, commentId: comment.id, details: {levelName: itemName}});
        return {
            key: 'comment',
            hashes: [],
            shouldUpdateCommunity: true,
            shouldUpdateComments: true,
            shouldNavigateCommentsToPage: 0
        };
    });
}

function setupSonolusCommunity(sonolus) {
    const level = sonolus.level;

    sonolus.authenticateHandler = async ({ userProfile }) => {
    console.log('[AUTH HANDLER REACHED]', {
        profilePresent: Boolean(userProfile),
        profileIdType: typeof userProfile?.id
    });

    const result = await authenticateSonolusProfile(userProfile);

    console.log('[AUTH HANDLER RESULT]', {
        type: typeof result,
        status: typeof result === 'number' ? result : 'success'
    });

    return result;
};

    // Anonymous chart browsing remains available. Every write operation below
    // resolves and checks its own session; this is not global authorization.
    sonolus.sessionHandler = async () => true;

    const originalDetailsHandler = level.detailsHandler;
    level.detailsHandler = async (ctx) => {
        const result = await originalDetailsHandler(ctx);
        if (typeof result === 'number') return result;
        return { ...result, hasCommunity: true };
    };

    level.community.actions = {
        like: form('Like'),
        unlike: form('Unlike'),
        comment: form('Post Comment', { content: commentTextOption })
    };
    level.community.comment.actions = {
        delete: form('Delete Comment', {}, true)
    };

    level.community.infoHandler = async ({ itemName, session }) => {
        if (!levelExists(level, itemName)) return 404;
        const user = await resolveSession(session);
        const [ownLike, topComments] = await Promise.all([
            user ? LevelLike.findOne({ where: { levelName: itemName, UserId: user.id } }) : null,
            getComments(itemName, 5, 0, user)
        ]);
        return {
            actions: { like: !ownLike, unlike: Boolean(ownLike), comment: true },
            topComments
        };
    };

    level.community.comment.listHandler = async ({ itemName, page, session }) => {
        if (!levelExists(level, itemName)) return 404;
        const user = await resolveSession(session);
        const count = await LevelComment.count({
            where: { levelName: itemName, isDeleted: false }
        });
        const pageCount = Math.ceil(count / PAGE_SIZE);
        const parsedPage = Number(page);
        const safePage = Math.min(
            Math.max(0, Number.isSafeInteger(parsedPage) ? parsedPage : 0),
            Math.max(0, pageCount - 1)
        );
        return {
            pageCount,
            comments: await getComments(itemName, PAGE_SIZE, safePage * PAGE_SIZE, user)
        };
    };

    level.community.submitHandler = async ({ itemName, session, value }) => {
        if (!levelExists(level, itemName)) return 404;
        const user = await resolveSession(session);
        if (!user) return 401;
        if (!value || typeof value.type !== 'string') return 400;

        switch (value.type) {
            case 'like': {
                await LevelLike.findOrCreate({
                    where: { levelName: itemName, UserId: user.id },
                    defaults: { levelName: itemName, UserId: user.id }
                });
                await audit('level.liked', {actorId: user.id, details: {levelName: itemName}});
                return { key: 'like', hashes: [], shouldUpdateCommunity: true };
            }
            case 'unlike': {
                await LevelLike.destroy({ where: { levelName: itemName, UserId: user.id } });
                await audit('level.unliked', {actorId: user.id, details: {levelName: itemName}});
                return { key: 'unlike', hashes: [], shouldUpdateCommunity: true };
            }
            case 'comment':
                return submitComment(itemName, user, value.options?.content);
            default:
                return 400;
        }
    };

    level.community.comment.submitHandler = async ({ itemName, commentName, session, value }) => {
        if (!levelExists(level, itemName)) return 404;
        const user = await resolveSession(session);
        if (!user) return 401;
        if (!value || value.type !== 'delete') return 400;
        const [affected] = await LevelComment.update(
            { isDeleted: true },
            {
                where: {
                    id: commentName,
                    levelName: itemName,
                    UserId: user.id,
                    isDeleted: false
                }
            }
        );
        if (!affected) return 404;
        await audit('comment.deleted', {actorId: user.id, targetUserId: user.id, commentId: Number(commentName), details: {levelName: itemName}});
        return {
            key: 'delete',
            hashes: [],
            shouldUpdateCommunity: true,
            shouldUpdateComments: true
        };
    };
}

module.exports = { setupSonolusCommunity };
