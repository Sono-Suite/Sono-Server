// Public, read-only website API. No session tokens or private account records.
const express = require('express');
const { LevelLike, LevelComment, User } = require('./models');

function setupPublicCommunityApi(app, sonolus, basePath = '') {
    const router = express.Router();
    const exists = name => sonolus.level.items.some(item => item.name === name);
    const validName = req => typeof req.params.name === 'string' && req.params.name.length <= 255 && exists(req.params.name);
    const notFound = res => res.status(404).json({ error: 'Chart not found' });

    router.get('/levels/:name', async (req, res, next) => {
        if (!validName(req)) return notFound(res);
        try {
            const [likes, comments] = await Promise.all([
                LevelLike.count({ where: { levelName: req.params.name } }),
                LevelComment.count({ where: { levelName: req.params.name, isDeleted: false } })
            ]);
            res.set('Cache-Control', 'public, max-age=10');
            return res.json({ name: req.params.name, likes, commentCount: comments });
        } catch (err) { next(err); }
    });

    router.get('/levels/:name/comments', async (req, res, next) => {
        if (!validName(req)) return notFound(res);
        const rawPage = req.query.page ?? '0';
        if (typeof rawPage !== 'string' || !/^(0|[1-9]\d{0,5})$/.test(rawPage)) {
            return res.status(400).json({ error: 'Invalid page' });
        }
        const page = Number(rawPage);
        const pageSize = 20;
        try {
            const where = { levelName: req.params.name, isDeleted: false };
            const [total, rows] = await Promise.all([
                LevelComment.count({ where }),
                LevelComment.findAll({
                    where,
                    attributes: ['id', 'content', 'createdAt'],
                    include: [{ model: User, attributes: ['displayName'], required: false }],
                    order: [['createdAt', 'DESC'], ['id', 'DESC']],
                    limit: pageSize,
                    offset: page * pageSize
                })
            ]);
            res.set('Cache-Control', 'public, max-age=10');
            return res.json({
                page,
                pageCount: Math.ceil(total / pageSize),
                total,
                comments: rows.map(row => ({
                    id: row.id,
                    author: row.User?.displayName ?? 'Unknown User',
                    content: row.content,
                    createdAt: row.createdAt
                }))
            });
        } catch (err) { next(err); }
    });

    app.use(`${basePath}/api/community`, router);
}

module.exports = { setupPublicCommunityApi };
