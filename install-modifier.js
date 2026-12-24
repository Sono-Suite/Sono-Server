const fs = require('fs');
const path = require('path');
const { writeLevelManifest, processAndLinkAsset } = require('./install-assets');
const { getAvailableEngines } = require('./install-helpers');

// Modifies an existing level
const handleLevelModification = async function (LEVELS_POOL_DIR, ENGINES_POOL_DIR, askQuestion) {
    try {
        if (!fs.existsSync(LEVELS_POOL_DIR)) {
            console.error('[ERROR] No levels pool directory exists.');
            return false;
        }

        const songDirs = fs.readdirSync(LEVELS_POOL_DIR, { withFileTypes: true })
            .filter(item => item.isDirectory())
            .map(item => item.name);

        if (songDirs.length === 0) {
            console.error('[ERROR] No existing levels are available for modification.');
            return false;
        }

        console.log('\n[INFO] Existing levels:');
        songDirs.forEach((dir, i) => console.log(`  [${i + 1}] ${dir}`));

        const selectionInput = await askQuestion('\nSelect a level to modify:\n> ');
        const index = Number(selectionInput.trim()) - 1;

        if (!Number.isInteger(index) || index < 0 || index >= songDirs.length) {
            console.error('[ERROR] Invalid level selection.');
            return false;
        }

        const targetSongSlug = songDirs[index];
        const targetSongFolder = path.join(LEVELS_POOL_DIR, targetSongSlug);
        const manifestPath = path.join(targetSongFolder, 'item.json');

        // Load existing metadata
        const currentMeta = {
            title: targetSongSlug,
            artist: '',
            author: '',
            rating: '0',
            engine: 'Next-RUSH'
        };

        if (fs.existsSync(manifestPath)) {
            try {
                const parsed = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

                currentMeta.title = parsed.title || currentMeta.title;
                currentMeta.artist = parsed.artists || '';
                currentMeta.author = parsed.author || '';
                currentMeta.rating = String(parsed.rating ?? 0);
                currentMeta.engine = parsed.engine || currentMeta.engine;
            } catch (err) {
                console.error('[ERROR] Failed reading level metadata:', err.message);
                return false;
            }
        }

        // Modify level metadata
        console.log(`\n[INFO] Modifying level metadata: ${targetSongSlug}`);
        console.log('Press Enter to keep the current value.');

        const newTitle = await askQuestion(`Title [Current: "${currentMeta.title}"]:\n> `);
        const newArtist = await askQuestion(`Artist [Current: "${currentMeta.artist}"]:\n> `);
        const newAuthor = await askQuestion(`Author [Current: "${currentMeta.author}"]:\n> `);
        const newRating = await askQuestion(`Difficulty Rating [Current: "${currentMeta.rating}"]:\n> `);

        // Select gameplay engine
        let selectedEngine = currentMeta.engine;
        const engines = getAvailableEngines(ENGINES_POOL_DIR);

        if (engines.length > 0) {
            console.log(`\n[INFO] Available gameplay engines [Current: "${currentMeta.engine}"]:`);
            engines.forEach((eng, idx) => console.log(`  [${idx + 1}] ${eng}`));

            const engInput = await askQuestion('Select an engine, or press Enter to keep the current engine:\n> ');

            if (engInput.trim() !== '') {
                const engIdx = Number(engInput.trim()) - 1;

                if (!Number.isInteger(engIdx) || engIdx < 0 || engIdx >= engines.length) {
                    console.error('[ERROR] Invalid engine selection.');
                    return false;
                }

                selectedEngine = engines[engIdx];
            }
        }

        const updatedTitle = newTitle.trim() || currentMeta.title;
        const updatedArtist = newArtist.trim() || currentMeta.artist;
        const updatedAuthor = newAuthor.trim() || currentMeta.author;
        const updatedRating = newRating.trim() || currentMeta.rating;

        // Generate the updated directory name
        const newSongSlug = updatedTitle
            .trim()
            .replace(/[\[\](){}\uff08\uff09\u3010\u3011]/g, '')
            .replace(/[^a-zA-Z0-9-_]+/g, '-')
            .replace(/-+/g, '-')
            .replace(/^-|-$/g, '')
            || targetSongSlug;

        const newSongFolder = path.join(LEVELS_POOL_DIR, newSongSlug);

        // Prevent renaming into an existing level directory
        if (newSongSlug !== targetSongSlug && fs.existsSync(newSongFolder)) {
            console.error(`[ERROR] A level directory named "${newSongSlug}" already exists.`);
            return false;
        }

        // Save updated metadata
        const manifestCreated = writeLevelManifest(
            targetSongFolder,
            updatedTitle,
            updatedArtist,
            updatedAuthor,
            updatedRating,
            selectedEngine
        );

        if (!manifestCreated) {
            console.error('[ERROR] Failed updating level metadata.');
            return false;
        }

        // Modify level assets
        console.log('\n[INFO] Modifying level assets.');
        console.log('Drag and drop a file, or press Enter to keep the current asset.');

        const assets = [
            {
                prompt: 'New Jacket/Cover Artwork (.png, .webp, .jpg):\n> ',
                destination: 'jacket.png'
            },
            {
                prompt: 'New Audio Track (.mp3, .wav, .ogg, .m4a):\n> ',
                destination: 'music.mp3'
            },
            {
                prompt: 'New Chart Data File (.data, .json.gz):\n> ',
                destination: 'level.data'
            },
            {
                prompt: 'New Optional Audio Preview (.mp3, .wav, .ogg):\n> ',
                destination: 'music_pre.mp3'
            }
        ];

        let success = true;

        for (const asset of assets) {
            const input = await askQuestion(asset.prompt);

            if (input.trim() === '') continue;

            const result = await processAndLinkAsset(input, targetSongFolder, asset.destination);

            if (!result) {
                success = false;
            }
        }

        // Rename the level directory
        if (newSongSlug !== targetSongSlug) {
            try {
                fs.renameSync(targetSongFolder, newSongFolder);
                console.log(`[INFO] Renamed level directory: ${targetSongSlug} -> ${newSongSlug}`);
            } catch (err) {
                console.error('[ERROR] Failed renaming level directory:', err.message);
                success = false;
            }
        }

        if (!success) {
            console.error('\n[ERROR] Level modification completed with errors.');
            return false;
        }

        console.log('\n[INFO] Level modification completed successfully.');
        return true;
    } catch (err) {
        console.error('[ERROR] Failed modifying level:', err.message);
        return false;
    }
}

module.exports = {
    handleLevelModification
};