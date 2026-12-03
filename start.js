const { ensureFrontendBuilt } = require("./frontend-lifecycle");

process.chdir(__dirname);

try {
    ensureFrontendBuilt();
} catch (error) {
    console.error(
        "[ERROR] Could not prepare the SvelteKit frontend:",
        error.message
    );

    process.exit(1);
}

require("./index");