const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');
const crypto = require('crypto');

const sharePaths = new Set([
    'posts', 'playlists', 'levels', 'skins', 'backgrounds',
    'effects', 'particles', 'engines', 'replays', 'rooms'
]);

// Validates the frontend workspace
const assertFrontendWorkspace = function (root = __dirname) {
    const frontendDirectory = path.join(root, 'web');

    const requiredFiles = [
        'package.json',
        'package-lock.json',
        'svelte.config.js',
        'vite.config.ts',
        'src',
        'src/routes/+layout.ts'
    ];

    const missing = requiredFiles.filter(file =>
        !fs.existsSync(path.join(frontendDirectory, file))
    );

    if (missing.length > 0) {
        throw new Error(`SvelteKit workspace is incomplete (missing ${missing.join(', ')}).`);
    }

    const manifest = JSON.parse(
        fs.readFileSync(path.join(frontendDirectory, 'package.json'), 'utf8')
    );

    if (manifest.devDependencies?.['@sveltejs/adapter-static'] === undefined) {
        throw new Error('web/package.json must use @sveltejs/adapter-static.');
    }

    return frontendDirectory;
}

// Generates a fingerprint of the frontend build inputs
const getFrontendRevision = function (root = __dirname) {
    const frontendDirectory = path.join(root, 'web');
    const hash = crypto.createHash('sha256');

    const addFile = function (relativePath) {
        const file = path.join(frontendDirectory, relativePath);

        if (!fs.existsSync(file)) return;

        const stat = fs.lstatSync(file);

        if (stat.isDirectory()) {
            for (const name of fs.readdirSync(file).sort()) {
                addFile(path.join(relativePath, name));
            }
        } else if (stat.isFile()) {
            hash.update(JSON.stringify([
                relativePath.split(path.sep).join('/'),
                stat.size
            ]));

            hash.update(fs.readFileSync(file));
        }
    }

    const buildInputs = [
        'package.json',
        'package-lock.json',
        'svelte.config.js',
        'vite.config.ts',
        'tsconfig.json',
        'base-path.js',
        'src',
        'static',
        'scripts',
        '.env',
        '.env.local',
        '.env.production',
        '.env.production.local'
    ];

    for (const file of buildInputs) {
        addFile(file);
    }

    // Include environment variables affecting the frontend build
    const environmentVariables = Object.keys(process.env)
        .filter(name =>
            name.startsWith('VITE_') ||
            name.startsWith('PUBLIC_') ||
            name.startsWith('WEB_') ||
            name === 'NODE_ENV'
        )
        .sort();

    for (const name of environmentVariables) {
        hash.update(JSON.stringify([name, process.env[name]]));
    }

    return hash.digest('hex');
}

// Checks whether the frontend requires rebuilding
const isFrontendOutdated = function (root = __dirname) {
    const revisionFile = path.join(root, 'web', 'build', '.revision');

    if (!fs.existsSync(revisionFile)) return true;

    const revision = getFrontendRevision(root);
    const builtRevision = fs.readFileSync(revisionFile, 'utf8').trim();

    return revision !== builtRevision;
}

// Validates the frontend build output
const assertFrontendBuild = function (root = __dirname) {
    const frontendDirectory = assertFrontendWorkspace(root);
    const outputDirectory = path.join(frontendDirectory, 'build');

    const requiredArtifacts = [
        'index.html',
        '200.html',
        '_app'
    ];

    const missing = requiredArtifacts.filter(file =>
        !fs.existsSync(path.join(outputDirectory, file))
    );

    if (missing.length > 0) {
        throw new Error(
            `SvelteKit production frontend is not built (missing web/build/${missing.join(', web/build/')}). ` +
            'Run "npm run build-web", or launch with "node install.js" to prepare it.'
        );
    }

    return outputDirectory;
}

// Installs frontend dependencies and builds the frontend
const ensureFrontendBuilt = function ({ root = __dirname, run = execSync } = {}) {
    const frontendDirectory = assertFrontendWorkspace(root);
    const modulesDirectory = path.join(frontendDirectory, 'node_modules');

    const requiredPackages = [
        '@sveltejs/kit',
        '@sveltejs/adapter-static',
        'svelte',
        'vite'
    ];

    const viteBinary = process.platform === 'win32' ? 'vite.cmd' : 'vite';

    const dependencyFingerprint = crypto.createHash('sha256')
        .update(fs.readFileSync(path.join(frontendDirectory, 'package.json')))
        .update(fs.readFileSync(path.join(frontendDirectory, 'package-lock.json')))
        .digest('hex');

    const dependencyMarker = path.join(modulesDirectory, '.sono-dependencies');

    const packagesInstalled =
        fs.existsSync(path.join(modulesDirectory, '.package-lock.json')) &&
        fs.existsSync(path.join(modulesDirectory, '.bin', viteBinary)) &&
        requiredPackages.every(name =>
            fs.existsSync(path.join(modulesDirectory, ...name.split('/'), 'package.json'))
        ) &&
        fs.existsSync(dependencyMarker) &&
        fs.readFileSync(dependencyMarker, 'utf8') === dependencyFingerprint;

    if (!packagesInstalled) {
        console.log('[INFO] Installing SvelteKit frontend dependencies...');

        run('npm ci --include=dev --bin-links=true', {
            cwd: frontendDirectory,
            stdio: 'inherit'
        });

        fs.writeFileSync(dependencyMarker, dependencyFingerprint);
    }

    console.log('[INFO] Building the SvelteKit frontend for Express...');

    run('npm run build', {
        cwd: frontendDirectory,
        stdio: 'inherit'
    });

    const outputDirectory = assertFrontendBuild(root);
    const revision = getFrontendRevision(root);

    fs.writeFileSync(path.join(outputDirectory, '.revision'), revision);

    return outputDirectory;
}

module.exports = {
    assertFrontendBuild,
    assertFrontendWorkspace,
    ensureFrontendBuilt,
    isFrontendOutdated,
    sharePaths
};