const {
    getSonolus
} = require("../../apps/sonolus");

const { log } = require("@nexint/lumina/core/log.mjs");

module.exports = {
    help() {
        return [
            "/sono stats - Display Sonolus server statistics"
        ];
    },

    async command(input) {
        if (input !== "/sono stats") return false;

        const sonolus = getSonolus();

        if (!sonolus) {
            log.warn("Sono-Server is not running.");
            return true;
        }

        log.info(
            `Levels: ${sonolus.level.items.length}`
        );

        log.info(
            `Engines: ${sonolus.engine.items.length}`
        );

        log.info(
            `Skins: ${sonolus.skin.items.length}`
        );

        log.info(
            `Backgrounds: ${sonolus.background.items.length}`
        );

        return true;
    }
};