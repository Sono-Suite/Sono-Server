
const { Sequelize } = require('sequelize');
const fs = require('fs');
const path = require('path');

const { database } = require('../config');

function createDatabase() {
    const options = {
        dialect: database.dialect,
        logging: database.logging ? console.log : false
    };

    if (database.dialect === 'sqlite') {
        const storage = path.resolve(
            __dirname,
            '..',
            database.storage
        );

        fs.mkdirSync(path.dirname(storage), {
            recursive: true
        });

        return new Sequelize({
            ...options,
            storage
        });
    }

    return new Sequelize({
        ...options,
        host: database.host,
        ...(database.port != null
            ? { port: Number(database.port) }
            : {}),
        database: database.name,
        username: database.user,
        password: database.password
    });
}

module.exports = createDatabase();
