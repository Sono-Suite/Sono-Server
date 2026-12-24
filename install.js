const fs = require('fs');
const path = require('path');
const readline = require('readline');
const { spawn } = require('child_process');

process.chdir(__dirname);

const { UPLOADS_DIR, ENGINES_POOL_DIR, LEVELS_POOL_DIR } = require('./config.js');
const { hasPackageFiles, hasLevelConfigurations, getAvailableEngines } = require('./install-helpers.js');
const { processAndLinkAsset, writeLevelManifest } = require('./install-assets.js');
const { handleLevelModification } = require('./install-modifier.js');

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const askQuestion = function (query) {
    return new Promise(resolve => rl.question(query, resolve));
}

// Replace a pool only after its replacement has been prepared.
const replacePool = function (pool, staging) {
    const backup = `${staging}-backup`;
    fs.renameSync(pool, backup);
    try {
        fs.renameSync(staging, pool);
    } catch (err) {
        fs.renameSync(backup, pool);
        throw err;
    }
    try {
        fs.rmSync(backup, { recursive: true, force: true });
    } catch (err) {
        console.warn(`[WARN] Could not remove backup ${backup}:`, err.message);
    }
}

const runSonoServer = async function () {
    console.log('\n[INFO] Launching the Sonolus Server');
    rl.close();
    const code = await new Promise(resolve => {
        const server = spawn(process.execPath, [path.join(__dirname, 'start.js')], {
            cwd: __dirname,
            stdio: 'inherit'
        });
        server.once('error', err => {
            console.error('[ERROR] Failed to start Sonolus Server:', err.message);
            resolve(1);
        });
        server.once('close', (code, signal) => {
            console.log(`[INFO] Sonolus Server exited: ${signal || code}`);
            resolve(code ?? 1);
        });
    });
    process.exitCode = code;
}

const addLevel = async function () {
    console.log('\n[INFO] Managing levels pool');
    console.log(' [1] Keep existing levels and add a new level');
    console.log(' [2] Replace all existing levels with a new level');
    console.log(' [3] Exit');
    const choice = (await askQuestion('Select an option:\n> ')).trim();
    if (!['1', '2'].includes(choice)) return false;

    const title = await askQuestion('Level Title (e.g., "Unknown"):\n> ');
    const artist = await askQuestion('Artist / Band Name (e.g., "Unknown"):\n> ');
    const author = await askQuestion('Chart Author / Mapper (e.g., "Unknown#1000"):\n> ');
    const rating = await askQuestion('Chart Difficulty Rating (e.g., "0"):\n> ');
    let engine = 'Next-RUSH';
    const engines = getAvailableEngines(ENGINES_POOL_DIR);
    if (engines.length > 0) {
        console.log('\n[INFO] Available gameplay engines:');
        engines.forEach((name, i) => console.log(`  [${i + 1}] ${name}`));
        const input = (await askQuestion('Select an engine (Enter for Next-RUSH):\n> ')).trim();
        if (input) {
            const index = Number(input) - 1;
            if (!Number.isInteger(index) || index < 0 || index >= engines.length) {
                console.error('[ERROR] Invalid engine selection.');
                return false;
            }
            engine = engines[index];
        }
    }

    const slug = title.trim().replace(/[\[\](){}\uff08\uff09\u3010\u3011]/g, '')
        .replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '') || `Level-${Date.now()}`;
    const destination = path.join(LEVELS_POOL_DIR, slug);
    if (choice === '1' && fs.existsSync(destination)) {
        console.error('[ERROR] Level already exists. Use the modification option.');
        return false;
    }

    const staging = fs.mkdtempSync(`${LEVELS_POOL_DIR}-staging-`);
    try {
        const folder = path.join(staging, slug);
        fs.mkdirSync(folder);
        if (!writeLevelManifest(folder, title, artist, author, rating, engine)) return false;
        const assets = [
            ['Jacket / Cover artwork (.png, .webp, .jpg):\n> ', 'jacket.png'],
            ['Audio Track (.mp3, .wav, .ogg, .m4a):\n> ', 'music.mp3'],
            ['Chart Data (.data, .json.gz, or raw file):\n> ', 'level.data'],
            ['Optional preview audio (Enter to skip):\n> ', 'music_pre.mp3']
        ];
        for (const [prompt, filename] of assets) {
            let input = (await askQuestion(prompt)).trim();
            if (!input && filename === 'jacket.png') input = path.join(__dirname, 'placeholder', 'placeholder.png');
            if (!input && filename === 'music_pre.mp3') continue;
            if (!input || !await processAndLinkAsset(input, folder, filename)) {
                console.error(`[ERROR] Failed installing ${filename}. Existing levels were preserved.`);
                return false;
            }
        }
        if (choice === '2') replacePool(LEVELS_POOL_DIR, staging);
        else fs.renameSync(folder, destination);
        console.log('[INFO] Level installation completed successfully.');
        return true;
    } finally {
        fs.rmSync(staging, { recursive: true, force: true });
    }
}

const addSCPFile = async function () {
    console.log('\n[INFO] Add .scp file');
    console.log(' [1] Replace existing .scp/.zip files');
    console.log(' [2] Keep existing files and add a new one');
    console.log(' [3] Exit');
    const choice = (await askQuestion('Select an option:\n> ')).trim();
    if (!['1', '2'].includes(choice)) return false;
    const input = (await askQuestion('Drag and drop your .scp/.zip archive:\n> ')).trim().replace(/^["']|["']$/g, '');
    if (!input || !fs.existsSync(input) || !fs.statSync(input).isFile() || !['.scp', '.zip'].includes(path.extname(input).toLowerCase())) {
        console.error('[ERROR] Invalid archive path.');
        return false;
    }
    const staging = fs.mkdtempSync(`${UPLOADS_DIR}-staging-`);
    try {
        const filename = path.basename(input);
        if (choice === '2') {
            fs.copyFileSync(input, path.join(staging, filename));
            fs.renameSync(path.join(staging, filename), path.join(UPLOADS_DIR, filename));
        } else {
            // Preserve unrelated files in the uploads directory.
            for (const entry of fs.readdirSync(UPLOADS_DIR, { withFileTypes: true })) {
                if (entry.isFile() && ['.scp', '.zip'].includes(path.extname(entry.name).toLowerCase())) continue;
                fs.cpSync(path.join(UPLOADS_DIR, entry.name), path.join(staging, entry.name), { recursive: true, verbatimSymlinks: true });
            }
            fs.copyFileSync(input, path.join(staging, filename));
            replacePool(UPLOADS_DIR, staging);
        }
        console.log(`[INFO] Installed archive: ${filename}`);
        return true;
    } finally {
        fs.rmSync(staging, { recursive: true, force: true });
    }
}

const runInstallationPass = async function () {
    console.log('\n--- Sono-Server Setup Wizard ---');
    fs.mkdirSync(LEVELS_POOL_DIR, { recursive: true });
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
    if (!hasPackageFiles(UPLOADS_DIR) || !hasLevelConfigurations(LEVELS_POOL_DIR)) {
        console.log('[WARN] Either levels or .scp files do not exist.');
        console.log('[WARN] Please add a level and a .scp file!');
    }
    console.log('1. Run the Sonolus Server');
    console.log('2. Add a new level');
    console.log('3. Modify an existing level');
    console.log('4. Add a .scp file (containing bg, effects, particles, skins)');
    console.log('5. Delete everything.');
    console.log('6. Exit this GUI');
    const choice = (await askQuestion('\nSelect an installation path (Enter 1, 2, 3, 4, 5, or 6):\n> ')).trim();
    switch (choice) {
        case '1':
            await runSonoServer();
            return true;
        case '2':
            await addLevel();
            break;
        case '3':
            await handleLevelModification(LEVELS_POOL_DIR, ENGINES_POOL_DIR, askQuestion);
            break;
        case '4':
            await addSCPFile();
            break;
        case '5': {
            const confirm = (await askQuestion('Delete all levels and uploads? (Y/N)\n> ')).trim().toLowerCase();
            if (confirm === 'y') {
                for (const folder of [LEVELS_POOL_DIR, UPLOADS_DIR]) {
                    fs.rmSync(folder, { recursive: true, force: true });
                    fs.mkdirSync(folder, { recursive: true });
                }
                console.log('[INFO] Deleted all levels and uploads.');
            } else console.log('[INFO] Step aborted.');
            break;
        }
        case '6':
            console.log('[INFO] Setup wizard closed. Goodbye!');
            return true;
        default:
            console.error('[ERROR] This option is not available.');
    }
    return false;
}

const setup = async function () {
    try {
        while (true) {
            if (process.stdout.isTTY) process.stdout.write('\x1b[2J\x1b[0;0H');
            try {
                if (await runInstallationPass()) break;
            } catch (err) {
                console.error('[ERROR] Installation operation failed:', err.message);
                if (rl.closed) { process.exitCode = 1; break; }
            }
            const choice = (await askQuestion('\n[INFO] Do you wish to exit? (Y/N)\n> ')).trim().toLowerCase();
            if (choice === 'y') break;
        }
    } finally {
        rl.close();
    }
}

setup().catch(err => {
    console.error('[ERROR] Setup failed:', err.message);
    process.exitCode = 1;
});
