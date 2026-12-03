const {
    gracefulShutdown
} = require("@nexint/lumina/power");

module.exports = {
    help() {
        return [
            "/stop - Gracefully shut down Sono-Server"
        ];
    },

    async command(input) {
        if (input !== "stop" && input !== "end") {
            return false;
        }

        await gracefulShutdown("Terminal command", true);

        return true;
    }
};