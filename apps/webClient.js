
const {
    getConfig
} = require("@nexint/lumina/core/getConfig");

const {
    frameName,
    frameVer,
    frameID
} = require("@nexint/lumina/framework");

const {
    gracefulShutdown,
    refreshCycle,
    reload
} = require("@nexint/lumina/power");

const {
    log
} = require("@nexint/lumina/core/log.mjs");

const {
    enabled,
    apiServer,
    apiToken,
    reconnectDelay
} = require("../config/network/NexAPI");

const {
    appName,
    appVer
} = getConfig("cosmetic/config");

const WebSocket = require("ws");

let socket = null;
let reconnectTimer = null;
let shuttingDown = false;
let retryCount = 0;
let busy = false;

function getMemory() {
    const memory = process.memoryUsage();

    return {
        rss: memory.rss,
        heapUsed: memory.heapUsed,
        heapTotal: memory.heapTotal,
        external: memory.external
    };
}

function send(ws, type, value) {
    if (ws.readyState !== WebSocket.OPEN) return;

    ws.send(JSON.stringify({
        type,
        value
    }));
}

async function acknowledge(ws, type, value) {
    await new Promise((resolve, reject) => {
        if (ws.readyState !== WebSocket.OPEN) {
            reject(new Error("WebSocket is disconnected."));
            return;
        }

        ws.send(JSON.stringify({
            type,
            value
        }), error => {
            if (error) {
                reject(error);
                return;
            }

            resolve();
        });
    });
}

function sendHeartbeat(ws) {
    send(ws, "heartbeat", {
        name: appName,
        version: appVer,

        framework: frameName,
        frameworkVersion: frameVer,
        frameworkID: frameID,

        pid: process.pid,
        uptime: process.uptime(),

        memory: getMemory()
    });
}

async function handleMessage(ws, raw) {
    let data;

    try {
        data = JSON.parse(raw.toString());
    } catch {
        return;
    }

    if (!data || typeof data.type !== "string") {
        return;
    }

    if (data.type === "getName") {
        send(
            ws,
            "name",
            `${frameName} v${frameVer} (${appName} v${appVer}) / Version ID: ${frameID}`
        );

        return;
    }

    if (data.type === "getMemory") {
        send(ws, "memory", {
            pid: process.pid,
            ...getMemory(),
            uptime: process.uptime()
        });

        return;
    }

    if (
        data.type !== "restart" &&
        data.type !== "refresh" &&
        data.type !== "reload"
    ) {
        return;
    }

    if (busy || shuttingDown) return;

    busy = true;

    try {
        switch (data.type) {
            case "restart":
                await acknowledge(
                    ws,
                    "restart",
                    "Restart acknowledged."
                );

                log.event("Remote restart requested.");

                await gracefulShutdown(
                    "Remote Restart",
                    false
                );

                // Let the production supervisor restart us.
                process.exit(1);

                break;

            case "refresh":
                await acknowledge(
                    ws,
                    "refresh",
                    "Refresh acknowledged."
                );

                log.event("Remote refresh requested.");

                await refreshCycle("Remote Refresh");

                break;

            case "reload":
                await acknowledge(
                    ws,
                    "reload",
                    "Reload acknowledged."
                );

                log.event("Remote reload requested.");

                await reload("Remote Reload");

                break;
        }
    } catch (error) {
        log.error("Remote operation failed.", error);
    } finally {
        busy = false;
    }
}

function connect() {
    if (shuttingDown || !enabled || socket) {
        return;
    }

    socket = new WebSocket(apiServer, {
        headers: {
            Authorization: `Bearer ${apiToken}`
        },

        handshakeTimeout: 10000,
        followRedirects: false,
        maxPayload: 64 * 1024
    });

    const ws = socket;

    ws.on("ping", () => {
        sendHeartbeat(ws);
    });

    ws.on("open", () => {
        retryCount = 0;

        log.success("Connected to NexAPI.");

        sendHeartbeat(ws);
    });

    ws.on("message", raw => {
        if (socket !== ws || shuttingDown) return;

        void handleMessage(ws, raw).catch(error => {
            log.error("WebSocket message failed.", error);
        });
    });

    ws.on("error", error => {
        if (retryCount < 3) {
            log.warn(
                `NexAPI WebSocket error: ${error.message}`
            );
        }
    });

    ws.on("close", () => {
        if (socket !== ws) return;

        socket = null;

        if (shuttingDown) return;

        if (retryCount < 3) {
            log.warn(
                `NexAPI disconnected. Retrying in ${reconnectDelay}ms.`
            );
        }

        retryCount += 1;

        reconnectTimer = setTimeout(() => {
            reconnectTimer = null;
            connect();
        }, reconnectDelay);
    });
}

module.exports = {
    persist: true,

    get socket() {
        return socket;
    },

    async execute() {
        if (!enabled) {
            log.info("NexAPI integration is disabled.");
            return;
        }

        if (
            typeof apiToken !== "string" ||
            apiToken.length < 8
        ) {
            log.warn("NexAPI token is missing or invalid.");
            return;
        }

        try {
            const url = new URL(apiServer);

            if (url.protocol !== "wss:" && url.protocol !== "https:") {
                log.warn("NexAPI requires a secure connection.");
                return;
            }
        } catch {
            log.warn("NexAPI server URL is invalid.");
            return;
        }

        shuttingDown = false;

        connect();
    },

    async refresh() {
        // The connection is independent of Sonolus content.
        // No need to reconnect during a normal refresh.
    },

    async close() {
        shuttingDown = true;

        clearTimeout(reconnectTimer);
        reconnectTimer = null;

        if (!socket) return;

        const oldSocket = socket;

        socket = null;

        oldSocket.terminate();
    }
};
