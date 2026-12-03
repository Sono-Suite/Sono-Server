
const fs = require("node:fs");
const path = require("node:path");

const root = __dirname;
const originalPath = path.join(root, "index.js");
const outputPath = path.join(root, "appHelpers", "sonolus.js");

const original = fs.readFileSync(originalPath, "utf8");

const startMarker = "// Start\n";
const endMarker = "// OFFLINE TERMINAL TERMINATION BLUEPRINT";

const normalized = original.replace(/\r\n/g, "\n");

const start = normalized.indexOf(startMarker);
const end = normalized.indexOf(endMarker);

if (start === -1 || end === -1 || end <= start) {
    throw new Error(
        "Original index.js does not match the audited implementation."
    );
}

let body = normalized.slice(start, end);

// Remove lifecycle state owned by the Lumina application.
body = body.replace(
    "let serverInstance = null;\nlet isShuttingDown = false;",
    "let isShuttingDown = false;"
);

// Update imports and paths after moving into appHelpers.
body = body.replaceAll(
    "require('./config')",
    "require('../config')"
);

body = body.replaceAll(
    "require('./decompiler')",
    "require('../decompiler')"
);

body = body.replaceAll(
    "path.resolve(__dirname, 'pack')",
    "path.resolve(ROOT, 'pack')"
);

body = body.replaceAll(
    "assertFrontendBuild(__dirname)",
    "assertFrontendBuild(ROOT)"
);

// Remove public internal-error disclosure.
body = body.replace(
    "error: 'Internal Server Error',\n        description: err.message",
    "error: 'Internal Server Error'"
);

// Let Lumina handle initialization failures.
body = body.replaceAll(
    "process.exit(1);",
    "throw new Error('Sono-Server initialization failed.');"
);

// Do not continue with stale packages after compilation fails.
body = body.replace(
    "console.error('[INFO] Compilation failed:', error.message);",
    "throw error;"
);

// Preserve the raw authentication parser but remove debug logging.
const debugStart = body.indexOf(
    "app.use('/sonolus/authenticate', (req, res, next) => {"
);

const debugEnd = body.indexOf(
    "app.use(sonolus.router);"
);

if (debugStart !== -1 && debugEnd > debugStart) {
    body = body.slice(0, debugStart) + body.slice(debugEnd);
}

const header = `const express = require("express");
const {
    Sonolus,
    SonolusSpaShare,
    paginateItems
} = require("@sonolus/express");

const fs = require("node:fs");
const path = require("node:path");
const { execSync } = require("node:child_process");
const AdmZip = require("adm-zip");
const rateLimit = require("express-rate-limit");

const {
    assertFrontendBuild,
    sharePaths
} = require("../frontend-lifecycle");

const {
    setupSonolusCommunity
} = require("../community/sonolus");

const {
    setupPublicCommunityApi
} = require("../community/public-api");

const { log } = require("@nexint/lumina/core/log.mjs");

const ROOT = path.resolve(__dirname, "..");

const LOG_TYPE = {
    INFO: "INFO",
    SUCCESS: "SUCCESS",
    WARN: "WARN",
    ERROR: "ERROR",
    CRITICAL: "CRITICAL",
    UNKNOWN: "UNKNOWN"
};

function logging(type, text, debugOnly = false) {
    const { debug } = require("../config");

    if (debugOnly && !debug) return;

    switch (type) {
        case LOG_TYPE.SUCCESS:
            log.success(text);
            break;
        case LOG_TYPE.WARN:
            log.warn(text);
            break;
        case LOG_TYPE.ERROR:
        case LOG_TYPE.CRITICAL:
            log.error(text);
            break;
        default:
            log.info(text);
    }
}

function createSonolusServer() {
`;

const footer = `
    return {
        app,
        sonolus,

        setShuttingDown(value) {
            isShuttingDown = value;
        }
    };
}

module.exports = {
    persist: true,
    createSonolusServer
};
`;

const indentedBody = body
    .split("\n")
    .map(line => "    " + line)
    .join("\n");

if (fs.existsSync(outputPath)) {
    throw new Error(
        "appHelpers/sonolus.js already exists. Refusing to overwrite."
    );
}

fs.mkdirSync(path.dirname(outputPath), {
    recursive: true
});

fs.writeFileSync(
    outputPath,
    header + indentedBody + footer,
    "utf8"
);

console.log("Created appHelpers/sonolus.js");
console.log("Original index.js was not modified.");
