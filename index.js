process.chdir(__dirname);

const {
    ensureFrontendBuilt,
    assertFrontendBuild,
    isFrontendOutdated
} = require("./frontend-lifecycle");

try {
    let rebuild = process.env.REBUILD_FRONTEND === "true";

    if (!rebuild) {
        try {
            assertFrontendBuild();
            rebuild = isFrontendOutdated();
        } catch {
            rebuild = true;
        }
    }

    if (rebuild) {
        ensureFrontendBuilt();
    }
} catch (error) {
    console.error(
        "[ERROR] Could not prepare the SvelteKit frontend:",
        error.message
    );

    process.exit(1);
}

require("@nexint/lumina");