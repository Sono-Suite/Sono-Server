
const { ensureFrontendBuilt } = require('./frontend-lifecycle');

console.log('\n[INFO] Launching the Sonolus Server');

try {
    ensureFrontendBuilt();
} catch (frontendError) {
    console.error('[ERROR] Could not prepare the SvelteKit frontend:', frontendError.message);
    return;
}


try {
    const { spawn } = require('child_process');

    // Spawn the server index file using your exact inheritance layout
    const serverProcess = spawn('node', ['index.js'], { stdio: 'inherit' });

    serverProcess.on('close', (code) => {
        console.log(`\n[INFO] Sonolus server exited with code ${code}.`);
        process.exit(code || 0);
    });

    serverProcess.on('error', (err) => {
        console.error('\n[INFO] Failed to start Sonolus Server:', err.message);
        process.exit(1);
    });

} catch (serverRunError) {
    console.error('\n[INFO] Sonolus Server stopped:', serverRunError.message);
    process.exit(1);
}
return;