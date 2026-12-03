const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { assertFrontendBuild, ensureFrontendBuilt, sharePaths } = require('./frontend-lifecycle');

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
    for (const name of ['@sveltejs/kit', '@sveltejs/adapter-static', 'svelte', 'vite']) {
        const directory = path.join(frontend, 'node_modules', ...name.split('/'));
        fs.mkdirSync(directory, { recursive: true });
        fs.writeFileSync(path.join(directory, 'package.json'), '{}');
    }
    fs.writeFileSync(path.join(frontend, 'node_modules', '.package-lock.json'), '{}');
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

test('launcher installs dependencies only when its SvelteKit workspace is incomplete', (t) => {
    const { root, frontend } = createWorkspace();
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const commands = [];
    ensureFrontendBuilt({ root, run(command) {
        commands.push(command);
        if (command === 'npm ci') {
            for (const name of ['@sveltejs/kit', '@sveltejs/adapter-static', 'svelte', 'vite']) {
                const directory = path.join(frontend, 'node_modules', ...name.split('/'));
                fs.mkdirSync(directory, { recursive: true });
                fs.writeFileSync(path.join(directory, 'package.json'), '{}');
            }
            fs.writeFileSync(path.join(frontend, 'node_modules', '.package-lock.json'), '{}');
        } else {
            fs.mkdirSync(path.join(frontend, 'build'), { recursive: true });
            fs.mkdirSync(path.join(frontend, 'build', '_app'), { recursive: true });
            fs.writeFileSync(path.join(frontend, 'build', 'index.html'), '');
            fs.writeFileSync(path.join(frontend, 'build', '200.html'), '');
        }
    } });
    assert.deepEqual(commands, ['npm ci', 'npm run build']);
});

test('share router compatibility covers the existing Sonolus SPA share collections', () => {
    assert.deepEqual([...sharePaths], [
        'posts', 'playlists', 'levels', 'skins', 'backgrounds', 'effects',
        'particles', 'engines', 'replays', 'rooms',
    ]);
});

test('runtime checks for static artifacts and never runs npm', () => {
    const source = fs.readFileSync(path.join(__dirname, 'index.js'), 'utf8');
    assert.match(source, /assertFrontendBuild\(__dirname\)/);
    assert.doesNotMatch(source, /execSync\(['"]npm (?:ci|install|run build)/);
    const installer = fs.readFileSync(path.join(__dirname, 'install.js'), 'utf8');
    assert.match(installer, /ensureFrontendBuilt\(\)/);
});
