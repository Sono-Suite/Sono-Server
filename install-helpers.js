const fs = require('fs');
const path = require('path');

// Checks for installable packages
const hasPackageFiles = function (dirPath) {
    try {
        if (!fs.existsSync(dirPath)) return false;

        const files = fs.readdirSync(dirPath, { withFileTypes: true });

        return files.some(file => {
            if (!file.isFile()) return false;

            const ext = path.extname(file.name).toLowerCase();
            return ext === '.scp' || ext === '.zip';
        });
    } catch (err) {
        return false;
    }
}

// Checks for existing level configurations
const hasLevelConfigurations = function (dirPath) {
    try {
        if (!fs.existsSync(dirPath)) return false;

        const items = fs.readdirSync(dirPath, { withFileTypes: true });

        for (const item of items) {
            if (!item.isDirectory()) continue;

            const manifestPath = path.join(dirPath, item.name, 'item.json');

            if (fs.existsSync(manifestPath)) return true;
        }

        return false;
    } catch (err) {
        return false;
    }
}

// Removes generated build directories
const cleanBuildTargets = function (SOURCE_DIR, TEMP_EXTRACT_DIR, packPath) {
    const pathsToClear = [SOURCE_DIR, TEMP_EXTRACT_DIR, packPath];

    for (const dirPath of pathsToClear) {
        if (!dirPath) continue;

        try {
            if (!fs.existsSync(dirPath)) continue;

            fs.rmSync(dirPath, { recursive: true, force: true });
            console.log(`[INFO] Removed build directory: ${path.basename(dirPath)}`);
        } catch (err) {
            console.error(`[ERROR] Failed removing ${dirPath}:`, err.message);
        }
    }
}

// Retrieves available gameplay engines
const getAvailableEngines = function (ENGINES_POOL_DIR) {
    try {
        if (!fs.existsSync(ENGINES_POOL_DIR)) return [];

        return fs.readdirSync(ENGINES_POOL_DIR, { withFileTypes: true })
            .filter(item => item.isDirectory())
            .map(item => item.name);
    } catch (err) {
        return [];
    }
}

module.exports = {
    hasPackageFiles,
    hasLevelConfigurations,
    cleanBuildTargets,
    getAvailableEngines
};