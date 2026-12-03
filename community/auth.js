'use strict';

const crypto = require('node:crypto');
const { Op } = require('sequelize');
const { sequelize, User, SonolusIdentity, CommunitySession } = require('./models');
const { audit } = require('./audit');

// 30-day Sonolus sessions. Changing this affects only newly issued sessions.
const SESSION_DURATION = 30 * 24 * 60 * 60 * 1000;
const AUTH_WINDOW_MS = 60 * 1000;
const AUTH_LIMIT = 12;
const authAttempts = new Map();
const CLEANUP_INTERVAL_MS = 60 * 60 * 1000;
let lastCleanup = 0;
let cleanupInProgress = null;

function hashToken(token) {
    return crypto.createHash('sha256').update(token).digest('hex');
}

async function cleanupExpiredSessions() {
    return CommunitySession.destroy({
        where: { expiresAt: { [Op.lte]: new Date() } }
    });
}

// Cleanup is best-effort: a cleanup failure must not prevent login.
// Only one cleanup runs per process at a time.
function scheduleSessionCleanup() {
    if (cleanupInProgress || Date.now() - lastCleanup < CLEANUP_INTERVAL_MS) return;
    lastCleanup = Date.now();
    cleanupInProgress = cleanupExpiredSessions()
        .catch(error => {
            console.error('[Community] Expired-session cleanup failed:', error);
        })
        .finally(() => { cleanupInProgress = null; });
}

async function authenticateSonolusProfile(profile) {
    if (typeof profile?.id !== 'string' || !profile.id || profile.id.length > 255) {
        return 401;
    }

    // Best-effort per-identity throttling. Signed Sonolus authentication proves
    // ownership upstream. A reverse-proxy IP limiter is still recommended.
    const now = Date.now();
    const attempts = (authAttempts.get(profile.id) || []).filter(t => t > now - AUTH_WINDOW_MS);
    if (attempts.length >= AUTH_LIMIT) return 429;
    attempts.push(now);
    authAttempts.set(profile.id, attempts);
    if (authAttempts.size > 10000) {
        for (const [id, times] of authAttempts) {
            if (times[times.length - 1] < now - AUTH_WINDOW_MS) authAttempts.delete(id);
        }
    }

    const displayName = String(profile.name || profile.handle || 'Sonolus User')
        .trim().slice(0, 100) || 'Sonolus User';

    const user = await sequelize.transaction(async transaction => {
        const identity = await SonolusIdentity.findByPk(profile.id, { transaction });
        if (identity) {
            const existing = await User.findByPk(identity.userId, { transaction });
            if (!existing) throw new Error('Orphaned Sonolus identity');
            if (existing.isSuspended) return null;
            await existing.update({ displayName }, { transaction });
            return existing;
        }

        const created = await User.create({ displayName }, { transaction });
        await SonolusIdentity.create({
            serviceUserId: profile.id,
            userId: created.id
        }, { transaction });
        return created;
    });

    if (!user) return 403;

    const token = crypto.randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + SESSION_DURATION);
    await CommunitySession.create({
        tokenHash: hashToken(token),
        userId: user.id,
        expiresAt
    });
    scheduleSessionCleanup();
    await audit('session.issued', { targetUserId: user.id });
    return { session: token, expiration: expiresAt.getTime() };
}

async function resolveSession(token) {
    if (typeof token !== 'string' || !token || token.length > 256) return null;
    const session = await CommunitySession.findByPk(hashToken(token));
    if (!session) return null;
    if (new Date(session.expiresAt).getTime() <= Date.now()) {
        await session.destroy();
        return null;
    }
    const user = await User.findByPk(session.userId);
    return user && !user.isSuspended ? user : null;
}

async function revokeSession(token, actorId = null) {
    if (typeof token !== 'string' || !token || token.length > 256) return false;
    const session = await CommunitySession.findByPk(hashToken(token));
    if (!session) return false;
    await sequelize.transaction(async transaction => {
        await CommunitySession.destroy({where: {tokenHash: session.tokenHash}, transaction});
        await audit('session.revoked', {actorId, targetUserId: session.userId}, transaction);
    });
    return true;
}

async function revokeAllSessions(userId, actorId = null) {
    return sequelize.transaction(async transaction => {
        const count = await CommunitySession.destroy({where: {userId}, transaction});
        await audit('sessions.revoked_all', {actorId, targetUserId: userId, details: {count}}, transaction);
        return count;
    });
}

module.exports = {
    revokeSession,
    revokeAllSessions,
    authenticateSonolusProfile,
    resolveSession,
    cleanupExpiredSessions
};
