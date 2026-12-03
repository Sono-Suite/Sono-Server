const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const sharePaths = new Set([
    'posts', 'playlists', 'levels', 'skins', 'backgrounds', 'effects',
    'particles', 'engines', 'replays', 'rooms',
]);

function assertFrontendWorkspace(root = __dirname) {
    const frontendDirectory = path.join(root, 'web');
    const requiredFiles = [
        'package.json', 'package-lock.json', 'svelte.config.js',
        'vite.config.ts', 'src', 'src/routes/+layout.ts',
    ];
    const missing = requiredFiles.filter((file) => !fs.existsSync(path.join(frontendDirectory, file)));
    if (missing.length) {
        throw new Error(`SvelteKit workspace is incomplete (missing ${missing.join(', ')}).`);
    }
    const manifest = JSON.parse(fs.readFileSync(path.join(frontendDirectory, 'package.json'), 'utf8'));
    if (manifest.devDependencies?.['@sveltejs/adapter-static'] === undefined) {
        throw new Error('web/package.json must use @sveltejs/adapter-static.');
    }
    return frontendDirectory;
}

function assertFrontendBuild(root = __dirname) {
    const frontendDirectory = assertFrontendWorkspace(root);
    const outputDirectory = path.join(frontendDirectory, 'build');
    const requiredArtifacts = ['index.html', '200.html', '_app'];
    const missing = requiredArtifacts.filter((file) => !fs.existsSync(path.join(outputDirectory, file)));
    if (missing.length) {
        throw new Error(
            `SvelteKit production frontend is not built (missing web/build/${missing.join(', web/build/')}). ` +
            'Run "npm run build-web", or launch with "node install.js" to prepare it.'
        );
    }
    return outputDirectory;
}

function ensureFrontendBuilt({ root = __dirname, run = execSync } = {}) {
    const frontendDirectory = assertFrontendWorkspace(root);
    const modulesDirectory = path.join(frontendDirectory, 'node_modules');
    const requiredPackages = ['@sveltejs/kit', '@sveltejs/adapter-static', 'svelte', 'vite'];
    const packagesInstalled = fs.existsSync(path.join(modulesDirectory, '.package-lock.json')) &&
        requiredPackages.every((name) => fs.existsSync(path.join(modulesDirectory, ...name.split('/'), 'package.json')));

    if (!packagesInstalled) {
        console.log('[INFO] Installing SvelteKit frontend dependencies...');
        run('npm ci', { cwd: frontendDirectory, stdio: 'inherit' });
    }

    console.log('[INFO] Building the SvelteKit frontend for Express...');
    run('npm run build', { cwd: frontendDirectory, stdio: 'inherit' });
    return assertFrontendBuild(root);
}

module.exports = { assertFrontendBuild, assertFrontendWorkspace, ensureFrontendBuilt, sharePaths };
