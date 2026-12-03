const express = require("express");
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
    // Start
    const startTime = Date.now();
    let newStart = Date.now();
    
    // dependancies
    const {
        PORT,
        UPLOADS_DIR,
        ENGINES_POOL_DIR,
        LEVELS_POOL_DIR,
        BANNER_POOL_DIR,
        SOURCE_DIR,
        TEMP_EXTRACT_DIR,
        ADDRESS,
        LEVELS_PER_PAGE,
    } = require('../config');
    const { processExtractedFiles } = require('../decompiler');
    const {
        title, desc, https, debug, baseUrl, sonolusPublicUrl
    } = require('../config');
    if (!baseUrl.startsWith('/') || !baseUrl.endsWith('/')) {
        throw new Error('config.js baseUrl must start and end with a slash (for example, / or /server/).');
    }
    const basePath = baseUrl === '/' ? '' : baseUrl.slice(0, -1);
    
    const app = express();
    app.set('trust proxy', 1);
    let isShuttingDown = false;
    
    // modify time?
    const levelModifiedTimes = new Map();
    
    // Rate limiter
    const apiLimiter = rateLimit({
        windowMs: 60 * 1000,
        limit: 300,
        standardHeaders: 'draft-7',
        legacyHeaders: false,
        message: {
            error: "Too many requests. Please try again later."
        },
    });
    
    // Apply these before the corresponding routers.
    app.use('/sonolus', apiLimiter);
    
    if (basePath) {
        app.use(`${basePath}/sonolus`, apiLimiter);
    }
    
    // Example: mount writeLimiter on your actual
    // likes/comments POST routes, not all requests.
    
    // Get the health of the server with the endpoint: /health
    app.get('/health', (req, res) => {
        if (isShuttingDown) return res.status(503).json({ status: "shutting_down" });
        res.status(200).json({ status: "healthy" });
    });
    
    logging(LOG_TYPE.INFO, "Debug mode is enabled.", true);
    
    
    logging(LOG_TYPE.SUCCESS, "Phase 1 has begun.");
    logging(LOG_TYPE.INFO, "Phase 1: Loading engines, levels and banners.\n");
    newStart = Date.now();
    
    /*
    This function generates the /source on the fly.
    Is this inefficient? Yes, but it allows for MASSIVE flexibility and ease of use.
    I want this program to be as painless as possible. I want people to use it.
    */
    function generateSourceOnTheFly() {
        levelModifiedTimes.clear();
        if (debug) console.log('[INFO] Generating Source...');
        try {
            // Delete the source and temporary directories
            if (fs.existsSync(SOURCE_DIR)) {
                fs.rmSync(SOURCE_DIR, { recursive: true, force: true });
                logging(LOG_TYPE.INFO, `Purged directory: ${SOURCE_DIR}.`, true);
            }
            if (fs.existsSync(TEMP_EXTRACT_DIR)) {
                fs.rmSync(TEMP_EXTRACT_DIR, { recursive: true, force: true });
                logging(LOG_TYPE.INFO, `Purged directory: ${TEMP_EXTRACT_DIR}.`, true);
            }
    
            // Create clean directories for source and temporary extract.
            fs.mkdirSync(SOURCE_DIR, { recursive: true });
            logging(LOG_TYPE.INFO, `Created new directory: ${SOURCE_DIR}`, true);
            fs.mkdirSync(TEMP_EXTRACT_DIR, { recursive: true });
            logging(LOG_TYPE.INFO, `Created new directory: ${TEMP_EXTRACT_DIR}`, true);
    
            // Make the directories
            const directoryList = [
                UPLOADS_DIR,
                ENGINES_POOL_DIR,
                LEVELS_POOL_DIR,
                BANNER_POOL_DIR,
            ];
            directoryList.forEach(dir => {
                if (!fs.existsSync(dir)) {
                    fs.mkdirSync(dir, { recursive: true });
                    logging(LOG_TYPE.INFO, `Created ${dir}.`, true);
                }
            });
        } catch (dirError) {
            console.error('[ERROR] Failed to build / rebuild directories', dirError.message);
            throw new Error('Sono-Server initialization failed.');
        }
    
        // Engine Scanner
        let compiledAny = false;
        const prioritizedEnginesList = new Set();
        try {
            logging(LOG_TYPE.INFO, `Finding all engines in ${ENGINES_POOL_DIR}...`, true);
            if (fs.existsSync(ENGINES_POOL_DIR)) {
                const engineItems = fs.readdirSync(ENGINES_POOL_DIR);
    
                // Loop through every folder, ignore normal files
                engineItems.forEach(itemFolder => {
                    const itemFolderPath = path.join(ENGINES_POOL_DIR, itemFolder);
    
                    if (fs.statSync(itemFolderPath).isDirectory()) {
                        logging(LOG_TYPE.INFO, `Processing Engine: [${itemFolder}]`, true);
    
                        // Run the compiler sweep focusing exclusively on this isolated subfolder branch path block context
                        const engineProcessed = processExtractedFiles(itemFolderPath, 'engines', itemFolderPath, prioritizedEnginesList);
                        if (engineProcessed) compiledAny = true;
                    }
                });
            }
        } catch (err) {
            console.error('[ERROR] Failed to process engines:', err.message);
        }
    
        // Level Scanner
        try {
            logging(LOG_TYPE.INFO, `Finding all levels in ${LEVELS_POOL_DIR}...`, true);
            if (fs.existsSync(LEVELS_POOL_DIR)) {
                const levelItems = fs.readdirSync(LEVELS_POOL_DIR);
    
                const levelsSourceDir = path.join(SOURCE_DIR, 'levels');
    
                levelItems.forEach(itemFolder => {
                    const itemFolderPath = path.join(LEVELS_POOL_DIR, itemFolder);
    
                    if (!fs.statSync(itemFolderPath).isDirectory()) {
                        return;
                    }
    
                    logging(LOG_TYPE.INFO, `Processing level: ${itemFolder}`, true);
    
                    // Get modification time from the REAL source folder.
                    const lastModified = fs.statSync(itemFolderPath).mtimeMs;
    
                    // See which compiled levels exist BEFORE processing this folder.
                    const before = new Set(
                        fs.existsSync(levelsSourceDir)
                            ? fs.readdirSync(levelsSourceDir)
                            : []
                    );
    
                    // Compile/decompile the level like normal.
                    const levelsProcessed = processExtractedFiles(
                        itemFolderPath,
                        'levels',
                        itemFolderPath,
                        prioritizedEnginesList
                    );
    
                    if (levelsProcessed) compiledAny = true;
    
                    // See what exists AFTER processing.
                    const after = fs.existsSync(levelsSourceDir)
                        ? fs.readdirSync(levelsSourceDir)
                        : [];
    
                    // Anything new must have come from this source folder.
                    for (const compiledLevel of after) {
                        if (!before.has(compiledLevel)) {
                            levelModifiedTimes.set(
                                compiledLevel,
                                lastModified
                            );
    
                            logging(
                                LOG_TYPE.INFO,
                                `Mapped ${compiledLevel} to modified time ${lastModified}`,
                                true
                            );
                        }
                    }
                });
    
                // Bind levels to engines
                // not sure what this was on, i think AI was tripping :sob:
                // this works, dont touch it lol
                const enginesSourceDir = path.join(SOURCE_DIR, 'engines');
    
                if (fs.existsSync(levelsSourceDir) && fs.existsSync(enginesSourceDir)) {
    
                    // Sync compiled engines
                    const compiledEngines = fs.readdirSync(enginesSourceDir);
                    if (compiledEngines.length > 0) {
    
                        // Sync compiled levels and scans through it
                        const mappedLevels = fs.readdirSync(levelsSourceDir);
                        mappedLevels.forEach(lvlFolder => {
                            const lvlItemPath = path.join(levelsSourceDir, lvlFolder, 'item.json');
                            if (fs.existsSync(lvlItemPath)) {
                                try {
                                    const lvlJson = JSON.parse(fs.readFileSync(lvlItemPath, 'utf8'));
                                    let targetEngine = lvlJson.engine;
    
                                    if (!targetEngine || targetEngine === "Next-RUSH") { // dude?
                                        const smartMatch = compiledEngines.find(eng =>
                                            lvlFolder.toLowerCase().includes(eng.toLowerCase()) ||
                                            eng.toLowerCase().includes(lvlFolder.toLowerCase())
                                        );
                                        targetEngine = smartMatch || compiledEngines[0];
                                    } else {
                                        if (!compiledEngines.includes(targetEngine)) {
                                            targetEngine = compiledEngines[0];
                                        }
                                    }
    
                                    lvlJson.engine = targetEngine;
                                    const lastModified = levelModifiedTimes.get(lvlFolder);
    
                                    if (lastModified !== undefined) {
                                        lvlJson.meta = {
                                            ...(lvlJson.meta ?? {}),
                                            lastModified
                                        };
                                    }
    
                                    fs.writeFileSync(
                                        lvlItemPath,
                                        JSON.stringify(lvlJson, null, 4),
                                        'utf8'
                                    );
                                    logging(LOG_TYPE.INFO, `Mapped the level [${lvlFolder}] to the directory: ${targetEngine}`, true);
                                } catch (e) {
                                    console.error(`[ERROR] Level ${lvlFolder} refused to load.`, e.message);
                                }
                            }
                        });
                    }
                }
            }
        } catch (err) { console.error('[ERROR] Failed processing levels', err.message); }
    
        // Banner script
        // This should really be changed in the future.
        // TODO: Change
        try {
            if (debug) console.log('[INFO] Finding banners...');
            const bannerPoolFiles = fs.readdirSync(BANNER_POOL_DIR);
            if (bannerPoolFiles.length > 0) {
                const bannerProcessed = processExtractedFiles(BANNER_POOL_DIR, 'banners', BANNER_POOL_DIR);
                if (bannerProcessed) compiledAny = true;
            }
        } catch (err) { console.error('[ERROR] Failed to process banners.', err.message); }
    
        console.log(`\n[SUCCESS] Phase 2 has begun in ${(Date.now() - newStart) / 1000}s. (${(Date.now() - startTime) / 1000}s total)`)
        console.log("[INFO] Phase 2: Unzipping files\n");
        newStart = Date.now();
    
        // FINALLY, now scan the uploads folders
        try {
            logging(LOG_TYPE.INFO, `Loading Sonolus bundled files inside ${UPLOADS_DIR}`, true);
            const files = fs.readdirSync(UPLOADS_DIR);
            let foundAssets = false;
    
            files.forEach(file => {
                const filePath = path.join(UPLOADS_DIR, file);
                const ext = path.extname(file).toLowerCase();
                if (ext === '.zip' || ext === '.scp') {
                    logging(LOG_TYPE.INFO, `Unzipping package: ${file}...`, true);
                    try {
                        const zip = new AdmZip(filePath);
                        zip.extractAllTo(TEMP_EXTRACT_DIR, true);
                        foundAssets = true;
                    } catch (error) {
                        console.error(`[ERROR] Could not extract ${file}:`, error.message);
                    }
                }
            });
    
            if (foundAssets) {
                if (debug) console.log('[INFO] Decompiling / Extracting .scp files');
                const zipProcessed = processExtractedFiles(TEMP_EXTRACT_DIR, 'skins', TEMP_EXTRACT_DIR, prioritizedEnginesList);
                if (zipProcessed) compiledAny = true;
            }
        } catch (err) { console.error('[ERROR] Failed processing uploads safely:', err.message); }
    
        // Removes the temp directory
        logging(LOG_TYPE.INFO, `${TEMP_EXTRACT_DIR} removed.`, true);
        if (fs.existsSync(TEMP_EXTRACT_DIR)) {
            try { fs.rmSync(TEMP_EXTRACT_DIR, { recursive: true, force: true }); } catch (e) { }
        }
    
        // Writes the info of this server
        try {
            const infoPath = path.join(SOURCE_DIR, 'info.json');
            if (debug) console.log('[INFO] Generating the info for this server');
    
            fs.writeFileSync(infoPath, JSON.stringify({
                "title": { "en": title },
                "description": { "en": desc }
            }, null, 4), 'utf8');
    
        } catch (err) {
            console.error('[ERROR] Failed to write the info.json file.', err.message);
            throw new Error('Sono-Server initialization failed.');
        }
    
        console.log(`\n[SUCCESS] Phase 3 has begun in ${(Date.now() - newStart) / 1000}s. (${(Date.now() - startTime) / 1000}s total)`)
        console.log("[INFO] Phase 3: Compiling everything together\n");
        newStart = Date.now();
        try {
            if (debug) {
                execSync('npx sonolus-pack', { stdio: 'inherit' });
                console.log('[INFO] Compilation successful!');
            } else {
                execSync('npx sonolus-pack', { stdio: 'inherit' });
            }
        } catch (error) {
            throw error;
        }
    }
    
    generateSourceOnTheFly();
    
    console.log(`\n[SUCCESS] Phase 4 has begun in ${(Date.now() - newStart) / 1000}s. (${(Date.now() - startTime) / 1000}s total)`)
    console.log("[INFO] Phase 4: Starting the server\n");
    newStart = Date.now();
    
    // Bound to a custom port
    let httpStatus = "http://";
    if (https) {
        httpStatus = "https://";
    }
    const sonolus = new Sonolus({
        address: sonolusPublicUrl
    });
    
    // what?
    // Make sonolus load files
    try {
        const absolutePackPath = path.resolve(ROOT, 'pack');
        logging(LOG_TYPE.INFO, `Sonolus is now loading files from ${absolutePackPath}`, true);
        sonolus.load(absolutePackPath);
        // Sort the actual level array newest -> oldest once.
        sonolus.level.items.sort((a, b) => {
            const aTime = levelModifiedTimes.get(a.name) ?? 0;
            const bTime = levelModifiedTimes.get(b.name) ?? 0;
    
            return bTime - aTime;
        });
    
        function getSearchText(value) {
            if (value === null || value === undefined) return '';
    
            if (typeof value === 'string' ||
                typeof value === 'number' ||
                typeof value === 'boolean') {
                return String(value);
            }
    
            if (Array.isArray(value)) {
                return value.map(getSearchText).join(' ');
            }
    
            if (typeof value === 'object') {
                return Object.values(value)
                    .map(getSearchText)
                    .join(' ');
            }
    
            return '';
        }
    
        // Only override listHandler because you want a custom page size.
        sonolus.level.listHandler = (query) => {
            const page = Number(query.page ?? 0);
    
            const keywords =
                query.search?.type === 'quick'
                    ? String(query.search.options.keywords ?? '').trim().toLowerCase()
                    : '';
    
            let items = [...sonolus.level.items];
    
            if (keywords) {
                const terms = keywords.split(/\s+/).filter(Boolean);
    
                items = items
                    .filter((level) => {
                        const searchableText = [
                            level.name,
                            level.title,
                            level.artists,
                            level.author,
                            level.engine,
                            level.rating,
                            `level ${level.rating}`
                        ]
                            .map(getSearchText)
                            .join(' ')
                            .toLowerCase();
    
                        return terms.every((term) =>
                            searchableText.includes(term)
                        );
                    })
                    .sort((a, b) => {
                        const aText = [
                            a.name,
                            a.title,
                            a.artists,
                            a.author,
                            a.engine?.name,
                            a.engine?.title
                        ]
                            .filter(Boolean)
                            .join(' ')
                            .toLowerCase();
    
                        const bText = [
                            b.name,
                            b.title,
                            b.artists,
                            b.author,
                            b.engine?.name,
                            b.engine?.title
                        ]
                            .filter(Boolean)
                            .join(' ')
                            .toLowerCase();
    
                        const aExact = aText === keywords ? 1 : 0;
                        const bExact = bText === keywords ? 1 : 0;
    
                        return bExact - aExact;
                    });
            }
    
            return {
                searches: sonolus.level.searches,
                ...paginateItems(items, page, LEVELS_PER_PAGE)
            };
        };
    } catch (loadError) {
        console.error('[ERROR] Conflict has occured:', loadError.message);
        throw new Error('Sono-Server initialization failed.');
    }
    
    setupSonolusCommunity(sonolus);
    setupPublicCommunityApi(app, sonolus, basePath);
    
    app.use((req, res, next) => {
        res.on('finish', () => {
            if (res.statusCode >= 400 && req.path.startsWith('/sonolus')) {
                console.log('[SONOLUS ERROR]', {
                    method: req.method,
                    path: req.originalUrl,
                    status: res.statusCode
                });
            }
        });
    
        next();
    });
    app.use('/sonolus/authenticate', express.raw({
        type: 'application/json',
        limit: '64kb'
    }));
    app.use(sonolus.router);
    if (basePath) app.use(basePath, sonolus.router);
    
    app.use((err, req, res, next) => {
        console.error(
            '[ERROR] Unhandled exception has occured in the sonolus router:',
            err.stack
        );
    
        if (res.headersSent) {
            return next(err);
        }
    
        return res.status(500).json({
            error: 'Internal Server Error'
        });
    });
    
    // Serve only an installer-built SvelteKit static artifact. Runtime never installs
    // dependencies or builds frontend code, so direct starts remain predictable.
    let webBuildDirectory;
    try {
        webBuildDirectory = assertFrontendBuild(ROOT);
    } catch (frontendError) {
        console.error(`[ERROR] ${frontendError.message}`);
        throw new Error('Sono-Server initialization failed.');
    }
    
    const webShareRouter = new SonolusSpaShare(webBuildDirectory).router;
    
    // A known Sonolus endpoint that is not installed remains an API 404. Do not let
    // the website fallback turn protocol typos into HTML responses.
    app.use((req, res, next) => {
    
        const sonolusPrefixes = [
            '/sonolus',
            ...(basePath ? [`${basePath}/sonolus`] : [])
        ];
    
        const isSonolusPath = sonolusPrefixes.some(
            (prefix) =>
                req.path === prefix ||
                req.path.startsWith(`${prefix}/`)
        );
    
        if (!isSonolusPath) {
            return next();
        }
    
        return res.status(404).json({
            error: 'Not Found'
        });
    });
    
    const frontendMount = basePath || '/';
    app.use(frontendMount, (req, res, next) => {
        const match = req.path.match(/^\/([^/]+)\/[^/]+\/?$/);
        if (req.method !== 'GET' && req.method !== 'HEAD') return next();
        if (!match || !sharePaths.has(match[1])) return next();
        return webShareRouter(req, res, next);
    });
    
    // SvelteKit static assets and the prerendered root. Express strips basePath
    // while serving; Vite's generated asset links already include that base.
    
    app.use(frontendMount, express.static(webBuildDirectory, {
        index: 'index.html',
        fallthrough: true,
        redirect: false,
    }));
    
    // Fallback for client-side SvelteKit routes.
    app.use(frontendMount, (req, res, next) => {
        if (
            (req.method !== 'GET' && req.method !== 'HEAD') ||
            !req.accepts('html')
        ) {
            return next();
        }
    
        return res.sendFile(
            path.join(webBuildDirectory, '200.html')
        );
    });
    
    
    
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
