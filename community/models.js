
const { DataTypes } = require('sequelize');
const sequelize = require('./database');

const User = sequelize.define('User', {
    id: {
        type: DataTypes.UUID,
        defaultValue: DataTypes.UUIDV4,
        primaryKey: true
    },
    displayName: {
        type: DataTypes.STRING(100),
        allowNull: false
    },
    isSuspended: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false }
});

const LevelLike = sequelize.define('LevelLike', {
    levelName: {
        type: DataTypes.STRING(255),
        allowNull: false
    }
}, {
    indexes: [
        {
            unique: true,
            fields: ['UserId', 'levelName']
        },
        {
            fields: ['levelName']
        }
    ]
});

const LevelComment = sequelize.define('LevelComment', {
    levelName: {
        type: DataTypes.STRING(255),
        allowNull: false
    },
    content: {
        type: DataTypes.TEXT,
        allowNull: false
    },
    isDeleted: {
        type: DataTypes.BOOLEAN,
        defaultValue: false,
        allowNull: false
    }
}, {
    indexes: [
        {
            fields: ['levelName', 'createdAt']
        }
    ]
});

const SonolusIdentity = sequelize.define('SonolusIdentity', {
    serviceUserId: {
        type: DataTypes.STRING(255),
        primaryKey: true
    },
    userId: {
        type: DataTypes.UUID,
        allowNull: false,
        unique: true
    }
});

const CommunitySession = sequelize.define('CommunitySession', {
    tokenHash: {
        type: DataTypes.STRING(64),
        primaryKey: true
    },
    userId: {
        type: DataTypes.UUID,
        allowNull: false
    },
    expiresAt: {
        type: DataTypes.DATE,
        allowNull: false
    }
}, {
    indexes: [{ fields: ['expiresAt'] }]
});

const AuditLog = sequelize.define('AuditLog', {
    action: { type: DataTypes.STRING(80), allowNull: false },
    actorId: { type: DataTypes.UUID, allowNull: true },
    targetUserId: { type: DataTypes.UUID, allowNull: true },
    commentId: { type: DataTypes.INTEGER, allowNull: true },
    details: { type: DataTypes.TEXT, allowNull: true }
}, { updatedAt: false, indexes: [{ fields: ['createdAt'] }, { fields: ['targetUserId'] }] });

SonolusIdentity.belongsTo(User, {
    foreignKey: 'userId',
    onDelete: 'CASCADE'
});

CommunitySession.belongsTo(User, {
    foreignKey: 'userId',
    onDelete: 'CASCADE'
});


User.hasMany(LevelLike, {
    foreignKey: { allowNull: false },
    onDelete: 'CASCADE'
});
LevelLike.belongsTo(User);

User.hasMany(LevelComment, {
    foreignKey: { allowNull: false },
    onDelete: 'CASCADE'
});
LevelComment.belongsTo(User);

module.exports = {
    sequelize,
    User,
    LevelLike,
    LevelComment,
    SonolusIdentity,
    CommunitySession,
    AuditLog
};
