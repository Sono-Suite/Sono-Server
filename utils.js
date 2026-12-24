const fs = require('fs');
const path = require('path');

// Ensures a value uses the localized format
const ensureLocalized = function (value) {
    if (typeof value === 'string') {
        return { "en": value };
    }

    return value || { "en": "" };
}

// Recursively searches for a file within a directory
const findFileInDir = function (dir, filename) {
    try {
        if (!fs.existsSync(dir)) return null;

        const files = fs.readdirSync(dir, { withFileTypes: true });

        for (const file of files) {
            const fullPath = path.join(dir, file.name);

            if (file.isDirectory()) {
                const found = findFileInDir(fullPath, filename);

                if (found) return found;
            } else if (file.isFile() && file.name === filename) {
                return fullPath;
            }
        }

        return null;
    } catch (err) {
        console.error(`[ERROR] Failed searching directory ${dir}:`, err.message);
        return null;
    }
}

module.exports = {
    ensureLocalized,
    findFileInDir
};