const { sequelize: database } = require("../community/models");
const { log } = require("@nexint/lumina/core/log.mjs");

let initialized = false;
let closed = false;

module.exports = {
    persist: true,

    async execute() {
        if (initialized) return;

        await database.authenticate();

        log.success(
            `Community database connected (${database.getDialect()}).`
        );

        await database.sync();

        initialized = true;

        log.success("Community database models synchronized.");
    },

    async health() {
        if (!initialized || closed) return false;

        try {
            await database.authenticate();
            return true;
        } catch {
            return false;
        }
    },

    async close() {
        if (closed) return;

        await database.close();

        initialized = false;
        closed = true;

        log.success("Community database connection closed.");
    }
};