
const {
    ensureFrontendBuilt,
    assertFrontendBuild
} = require("./frontend-lifecycle");

process.chdir(__dirname);

try {
    if (process.env.REBUILD_FRONTEND === "true") {
        ensureFrontendBuilt();
    } else {
        try {
            assertFrontendBuild();
        } catch {
            ensureFrontendBuilt();
        }
    }
} catch (error) {
    console.error(
        "[ERROR] Could not prepare the SvelteKit frontend:",
        error.message
    );

    process.exit(1);
}

require("./index");
