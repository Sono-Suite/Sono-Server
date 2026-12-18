const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const crypto = require('node:crypto');
const { assertFrontendBuild, ensureFrontendBuilt, isFrontendOutdated, sharePaths } = require('./frontend-lifecycle');

function createWorkspace() {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sono-frontend-lifecycle-'));
    const frontend = path.join(root, 'web');
    fs.mkdirSync(path.join(frontend, 'src', 'routes'), { recursive: true });
    fs.writeFileSync(path.join(frontend, 'package.json'), JSON.stringify({
        devDependencies: { '@sveltejs/adapter-static': '^3.0.10' },
    }));
    for (const file of ['package-lock.json', 'svelte.config.js', 'vite.config.ts', 'src/routes/+layout.ts']) {
        fs.writeFileSync(path.join(frontend, file), '');
    }
    return { root, frontend };
}

function createDependencies(frontend, { binary = true, marker = true } = {}) {
    const modules = path.join(frontend, 'node_modules');
    for (const name of ['@sveltejs/kit', '@sveltejs/adapter-static', 'svelte', 'vite']) {
        const directory = path.join(modules, ...name.split('/'));
        fs.mkdirSync(directory, { recursive: true });
        fs.writeFileSync(path.join(directory, 'package.json'), '{}');
    }
    fs.writeFileSync(path.join(modules, '.package-lock.json'), '{}');
    if (binary) {
        fs.mkdirSync(path.join(modules, '.bin'), { recursive: true });
        fs.writeFileSync(path.join(modules, '.bin', process.platform === 'win32' ? 'vite.cmd' : 'vite'), '');
    }
    if (marker) {
        const fingerprint = crypto.createHash('sha256')
            .update(fs.readFileSync(path.join(frontend, 'package.json')))
            .update(fs.readFileSync(path.join(frontend, 'package-lock.json')))
            .digest('hex');
        fs.writeFileSync(path.join(modules, '.sono-dependencies'), fingerprint);
    }
}

function createBuild(frontend) {
    fs.mkdirSync(path.join(frontend, 'build', '_app'), { recursive: true });
    fs.writeFileSync(path.join(frontend, 'build', 'index.html'), '');
    fs.writeFileSync(path.join(frontend, 'build', '200.html'), '');
}

test('runtime artifact check explains how to build when output is missing', (t) => {
    const { root, frontend } = createWorkspace();
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    assert.throws(() => assertFrontendBuild(root), /npm run build-web.*node install\.js/);
    fs.mkdirSync(path.join(frontend, 'build', '_app'), { recursive: true });
    fs.writeFileSync(path.join(frontend, 'build', 'index.html'), '');
    fs.writeFileSync(path.join(frontend, 'build', '200.html'), '');
    assert.equal(assertFrontendBuild(root), path.join(frontend, 'build'));
});

test('launcher builds the frontend without reinstalling healthy dependencies', (t) => {
    const { root, frontend } = createWorkspace();
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    createDependencies(frontend);
    const commands = [];
    const output = ensureFrontendBuilt({ root, run(command) {
        commands.push(command);
        fs.mkdirSync(path.join(frontend, 'build'), { recursive: true });
        fs.mkdirSync(path.join(frontend, 'build', '_app'), { recursive: true });
        fs.writeFileSync(path.join(frontend, 'build', 'index.html'), '');
        fs.writeFileSync(path.join(frontend, 'build', '200.html'), '');
    } });
    assert.deepEqual(commands, ['npm run build']);
    assert.equal(output, path.join(frontend, 'build'));
});

test('launcher reinstalls dependencies when the Vite executable is missing', (t) => {
    const { root, frontend } = createWorkspace();
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    createDependencies(frontend, { binary: false });
    const commands = [];
    ensureFrontendBuilt({ root, run(command) {
        commands.push(command);
        if (command === 'npm ci --include=dev --bin-links=true') {
            createDependencies(frontend, { marker: false });
        } else {
            createBuild(frontend);
        }
    } });
    assert.deepEqual(commands, ['npm ci --include=dev --bin-links=true', 'npm run build']);
});

test('launcher installs fresh dependencies and reinstalls when the lockfile changes', (t) => {
    const { root, frontend } = createWorkspace();
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const commands = [];
    const run = (command) => {
        commands.push(command);
        if (command === 'npm ci --include=dev --bin-links=true') {
            createDependencies(frontend, { marker: false });
        } else {
            createBuild(frontend);
        }
    };
    ensureFrontendBuilt({ root, run });
    assert.deepEqual(commands, ['npm ci --include=dev --bin-links=true', 'npm run build']);
    commands.length = 0;
    fs.writeFileSync(path.join(frontend, 'package-lock.json'), '{"changed":true}');
    assert.equal(isFrontendOutdated(root), true);
    ensureFrontendBuilt({ root, run });
    assert.deepEqual(commands, ['npm ci --include=dev --bin-links=true', 'npm run build']);
});

test('release archives detect changed sources without Git and reuse installed dependencies', (t) => {
    const { root, frontend } = createWorkspace();
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    createDependencies(frontend);
    ensureFrontendBuilt({ root, run() { createBuild(frontend); } });
    assert.equal(isFrontendOutdated(root), false);
    fs.writeFileSync(path.join(frontend, 'src', 'routes', '+layout.ts'), 'changed');
    assert.equal(isFrontendOutdated(root), true);
    const commands = [];
    ensureFrontendBuilt({ root, run(command) { commands.push(command); createBuild(frontend); } });
    assert.deepEqual(commands, ['npm run build']);
    assert.equal(isFrontendOutdated(root), false);
});

test('share router compatibility covers the existing Sonolus SPA share collections', () => {
    assert.deepEqual([...sharePaths], [
        'posts', 'playlists', 'levels', 'skins', 'backgrounds', 'effects',
        'particles', 'engines', 'replays', 'rooms',
    ]);
});

test('runtime checks for static artifacts and never runs npm', () => {
    const source = fs.readFileSync(path.join(__dirname, 'appHelpers', 'sonolus.js'), 'utf8');
    assert.match(source, /assertFrontendBuild\(ROOT\)/);
    assert.doesNotMatch(source, /execSync\(['"]npm (?:ci|install|run build)/);
    const installer = fs.readFileSync(path.join(__dirname, 'install.js'), 'utf8');
    assert.match(installer, /spawn\('node', \[path\.join\(__dirname, 'start\.js'\)\]/);
    assert.doesNotMatch(installer, /ensureFrontendBuilt\(\)/);
});
