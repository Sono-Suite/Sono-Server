
const fs = require("node:fs");

const {
    PORT,
    ADDRESS,
    TEMP_EXTRACT_DIR
} = require("../config");

const {
    createSonolusServer
} = require("../appHelpers/sonolus");

const { log } = require("@nexint/lumina/core/log.mjs");

let runtime = null;
let server = null;
let closing = null;

const delay = async function (ms) {
    await new Promise(resolve => setTimeout(resolve, ms));
};

const listen = async function (app) {
    return await new Promise((resolve, reject) => {
        const instance = app.listen(PORT, ADDRESS);

        const onError = function (error) {
            instance.removeListener("listening", onListening);
            reject(error);
        };

        const onListening = function () {
            instance.removeListener("error", onError);
            resolve(instance);
        };

        instance.once("error", onError);
        instance.once("listening", onListening);
    });
};

const start = async function () {
    if (server) return;

    const startTime = Date.now();

    runtime = createSonolusServer();

    for (let attempt = 0; attempt <= 6; attempt++) {
        try {
            server = await listen(runtime.app);
            break;
        } catch (error) {
            if (error.code !== "EADDRINUSE" || attempt === 6) {
                runtime = null;
                throw error;
            }

            const wait = 500 * Math.pow(2, attempt);

            log.warn(
                `Port ${PORT} is occupied. Retrying in ${wait}ms.`
            );

            await delay(wait);
        }
    }

    log.success(
        `Sono-Server listening on ${ADDRESS}:${PORT}.`
    );

    log.info(
        `Loaded ${runtime.sonolus.level.items.length} levels.`
    );

    log.info(
        `Server initialized in ${Date.now() - startTime}ms.`
    );
};

const stop = async function () {
    if (closing) {
        await closing;
        return;
    }

    if (runtime) {
        runtime.setShuttingDown(true);
    }

    if (!server) {
        runtime = null;
        return;
    }

    const instance = server;

    closing = new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
            instance.closeAllConnections();
        }, 5000);

        timer.unref();

        instance.close(error => {
            clearTimeout(timer);

            if (error) {
                reject(error);
                return;
            }

            resolve();
        });
    });

    try {
        await closing;

        server = null;
        runtime = null;

        if (fs.existsSync(TEMP_EXTRACT_DIR)) {
            fs.rmSync(TEMP_EXTRACT_DIR, {
                recursive: true,
                force: true
            });
        }

        log.success("Sono-Server HTTP listener closed.");
    } finally {
        closing = null;
    }
};

module.exports = {
    persist: true,

    async execute() {
        await start();
    },

    async refresh() {
        log.info("Recompiling Sonolus content.");

        await stop();
        await start();
    },

    async health() {
        return Boolean(
            server &&
            server.listening &&
            runtime &&
            !closing
        );
    },

    async close() {
        await stop();
    },

    getServer() {
        return server;
    },

    getSonolus() {
        return runtime?.sonolus ?? null;
    }
};
