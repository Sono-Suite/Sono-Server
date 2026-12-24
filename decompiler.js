const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { SOURCE_DIR, TEMP_EXTRACT_DIR, ENGINES_POOL_DIR, LEVELS_POOL_DIR, debug } = require('./config.js');
const { ensureLocalized, findFileInDir } = require('./utils');

const categories = ['engines', 'levels', 'skins', 'backgrounds', 'effects', 'particles', 'playlists', 'posts', 'replays'];

const isWithin = function (root, target) {
    const relative = path.relative(path.resolve(root), path.resolve(target));
    return relative === '' || (!path.isAbsolute(relative) && relative !== '..' && !relative.startsWith('..' + path.sep));
}

const getReference = function (value, fallback) {
    if (value && typeof value === 'object') value = value.name || value.title || value.en;
    if (value && typeof value === 'object') value = value.en;
    return typeof value === 'string' && value.trim() ? value : fallback;
}

const decompileAsset = function (resourceObj, targetFilename, targetFolder, lookupSourceDir) {
    const hashName = typeof resourceObj === 'string' ? resourceObj : resourceObj?.hash;
    if (typeof hashName !== 'string' || !hashName || /[\\/:]/.test(hashName) || hashName === '.' || hashName === '..') return;

    const sourceAssetPath = findFileInDir(lookupSourceDir, hashName);

    if (sourceAssetPath) {
        const targetAssetPath = path.join(targetFolder, targetFilename);
        let rawBuffer = fs.readFileSync(sourceAssetPath);

        if (rawBuffer.length > 2 && rawBuffer[0] === 0x1f && rawBuffer[1] === 0x8b) {
            if (debug) console.log(`[INFO] Decompressing file: ${hashName}`);
            try {
                rawBuffer = zlib.gunzipSync(rawBuffer);
            } catch (err) {
                console.error(`[ERROR] Failed to unzip ${hashName}, copying raw file instead:`, err);
            }
        }

        fs.writeFileSync(targetAssetPath, rawBuffer);
        if (debug) console.log(`[INFO] Decompiled Asset: ${hashName} -> ${targetAssetPath}`);
    } else {
        console.warn(`[WARN] Could not find binary file for hash reference: ${hashName} inside ${lookupSourceDir}`);
    }
}

const decompileAndWriteItem = function (rawObj, activeCategory, lookupSourceDir, prioritizedEngines = new Set()) {
    if (!rawObj || typeof rawObj !== 'object' || !categories.includes(activeCategory)) return false;
    const coreItem = { ...(rawObj.item || rawObj) };

    if (!coreItem.name && coreItem.title) {
        coreItem.name = typeof coreItem.title === 'string' ? coreItem.title : (coreItem.title.en || 'Next-RUSH-Item');
    }

    if (typeof coreItem.name !== 'string' || !coreItem.name.trim() || /[\\/:*?"<>|\x00-\x1f]/.test(coreItem.name) || /^(\.|\.\.)$/.test(coreItem.name.trim()) || /[. ]$/.test(coreItem.name.trim())) return false;

    let sanitizedFolderName = coreItem.name.trim().replace(/\s+/g, '-');
    if (activeCategory === 'engines') {
        sanitizedFolderName = sanitizedFolderName.toLowerCase();
    }
    let targetFolder = path.join(SOURCE_DIR, activeCategory, sanitizedFolderName);

    if (fs.existsSync(targetFolder)) {
        try {
            const existingItemPath = path.join(targetFolder, 'item.json');
            if (fs.existsSync(existingItemPath)) {
                const existingItem = JSON.parse(fs.readFileSync(existingItemPath, 'utf8'));

                const oldAuthor = existingItem.author && typeof existingItem.author === 'object' ? (existingItem.author.en || '') : existingItem.author;
                const newAuthor = coreItem.author && typeof coreItem.author === 'object' ? (coreItem.author.en || '') : coreItem.author;

                if (oldAuthor !== newAuthor) {
                    if (debug) console.log(`[WARN] Naming conflict detected for "${sanitizedFolderName}". Resolving Suffix...`);

                    const suffix = Number.isInteger(coreItem.version) ? `v${coreItem.version}` : Math.random().toString(36).substring(2, 6);
                    sanitizedFolderName = `${sanitizedFolderName}-${suffix}`;
                    const baseSlug = sanitizedFolderName;
                    targetFolder = path.join(SOURCE_DIR, activeCategory, sanitizedFolderName);
                    let collision = 2;
                    while (fs.existsSync(targetFolder)) {
                        sanitizedFolderName = `${baseSlug}-${collision++}`;
                        targetFolder = path.join(SOURCE_DIR, activeCategory, sanitizedFolderName);
                    }
                }
            }
        } catch (err) { if (debug) console.warn(`[WARN] ${err.message}`); }
    }

    if (activeCategory === 'engines' && !isWithin(ENGINES_POOL_DIR, lookupSourceDir)) {

        if (prioritizedEngines.has(sanitizedFolderName.toLowerCase()) || prioritizedEngines.has(coreItem.name.trim().replace(/\s+/g, '-').toLowerCase())) {
            if (debug) console.log(`[INFO] Prioritizing ${ENGINES_POOL_DIR}: ${sanitizedFolderName}`);

            return false;
        }
    }
    fs.mkdirSync(targetFolder, { recursive: true });

    const correctVersion = ({ backgrounds: 2, playlists: 2, posts: 2, replays: 2, effects: 5, particles: 3, levels: 1 })[activeCategory] ?? 4;

    const sanitizedEngineReference = getReference(coreItem.engine, "Next-RUSH").trim().replace(/\s+/g, '-').toLowerCase();

    let localizedTags = [];
    if (Array.isArray(coreItem.tags)) {
        localizedTags = coreItem.tags.map(tag => {
            if (!tag) return tag;
            return {
                title: typeof tag.title === 'string' ? { en: tag.title } : (tag.title ? ensureLocalized(tag.title) : { en: "" }),
                ...(tag.icon && { icon: tag.icon })
            };
        });
    }

    const cleanedItem = {
        version: coreItem.version || correctVersion,
        title: ensureLocalized(coreItem.title),
        subtitle: ensureLocalized(coreItem.subtitle || ""),
        artists: ensureLocalized(coreItem.artists || coreItem.artists_name || rawObj.artists || ""),
        author: ensureLocalized(coreItem.author),
        description: ensureLocalized(rawObj.description || coreItem.description || ""),
        tags: localizedTags
    };

    if (activeCategory === 'engines') {
        const compiledSkinsPath = path.join(SOURCE_DIR, 'skins');
        const compiledBgPath = path.join(SOURCE_DIR, 'backgrounds');
        const compiledEffectsPath = path.join(SOURCE_DIR, 'effects');
        const compiledParticlesPath = path.join(SOURCE_DIR, 'particles');

        const getFallbackFolder = function (dirPath, explicitDefault) {
            if (fs.existsSync(dirPath)) {
                const folders = fs.readdirSync(dirPath, { withFileTypes: true }).filter(item => item.isDirectory()).map(item => item.name);

                if (folders.length > 0) return folders[0];
            }
            return explicitDefault;
        };

        const fallbackSkin = getFallbackFolder(compiledSkinsPath, "ProSekaFaithful");
        const fallbackBackground = getFallbackFolder(compiledBgPath, "Nexint-V4-BG-min");
        const fallbackEffect = getFallbackFolder(compiledEffectsPath, "sekai_q");
        const fallbackParticle = getFallbackFolder(compiledParticlesPath, "NexintWaterMark");

        const skinValue = getReference(coreItem.skin, getReference(coreItem.skin_name, fallbackSkin));
        const bgValue = getReference(coreItem.background, getReference(coreItem.background_name, fallbackBackground));
        const effectValue = getReference(coreItem.effect, getReference(coreItem.effect_name, fallbackEffect));
        const particleValue = getReference(coreItem.particle, getReference(coreItem.particle_name, fallbackParticle));

        const sanitizedSkin = skinValue.trim().replace(/\s+/g, '-');
        const sanitizedBackground = bgValue.trim().replace(/\s+/g, '-');
        const sanitizedEffect = effectValue.trim().replace(/\s+/g, '-');
        const sanitizedParticle = particleValue.trim().replace(/\s+/g, '-');
        cleanedItem.skin = sanitizedSkin;
        cleanedItem.background = sanitizedBackground;
        cleanedItem.effect = sanitizedEffect;
        cleanedItem.particle = sanitizedParticle;
    } else if (activeCategory === 'levels') {
        cleanedItem.rating = coreItem.rating ?? 0;
        cleanedItem.engine = sanitizedEngineReference;
        cleanedItem.useSkin = { useDefault: true, item: "" };
        cleanedItem.useBackground = { useDefault: true, item: "" };
        cleanedItem.useEffect = { useDefault: true, item: "" };
        cleanedItem.useParticle = { useDefault: true, item: "" };
    }

    fs.writeFileSync(
        path.join(targetFolder, 'item.json'),
        JSON.stringify(cleanedItem, null, 4),
        'utf8'
    );
    if (debug) console.log(`[INFO] Created directory for [${activeCategory.toUpperCase()}]: ${sanitizedFolderName} (Version ${cleanedItem.version})`);

    switch (activeCategory) {
        case 'engines':
            if (isWithin(ENGINES_POOL_DIR, lookupSourceDir)) {
                if (debug) console.log(`[INFO] Mapping engine: ${coreItem.name}`);

                decompileAsset({ hash: 'thumbnail.png' }, 'thumbnail.png', targetFolder, lookupSourceDir);
                decompileAsset({ hash: 'engine.json' }, 'data.json', targetFolder, lookupSourceDir);
                decompileAsset({ hash: 'EngineConfiguration' }, 'configuration.json', targetFolder, lookupSourceDir);

                decompileAsset({ hash: 'EnginePlayData' }, 'playData.json', targetFolder, lookupSourceDir);
                decompileAsset({ hash: 'EngineWatchData' }, 'watchData.json', targetFolder, lookupSourceDir);
                decompileAsset({ hash: 'EnginePreviewData' }, 'previewData.json', targetFolder, lookupSourceDir);
                decompileAsset({ hash: 'EngineTutorialData' }, 'tutorialData.json', targetFolder, lookupSourceDir);

                if (fs.existsSync(path.join(lookupSourceDir, 'EngineRom'))) {
                    decompileAsset({ hash: 'EngineRom' }, 'rom.bin', targetFolder, lookupSourceDir);
                }

                if (debug) console.log(`[INFO] Successfully mapped engine: ${coreItem.name}`);
            } else {

                const thumbObj = coreItem.thumbnail || (coreItem.skin && coreItem.skin.thumbnail) || { hash: 'thumbnail' };
                const dataObj = coreItem.data || { hash: 'data' };
                const configObj = coreItem.configuration || { hash: 'configuration' };

                const playObj = coreItem.playData || coreItem.play || { hash: 'playData' };
                const watchObj = coreItem.watchData || coreItem.watch || { hash: 'watchData' };
                const previewObj = coreItem.previewData || coreItem.preview || { hash: 'previewData' };
                const tutorialObj = coreItem.tutorialData || coreItem.tutorial || { hash: 'tutorialData' };

                decompileAsset(thumbObj, 'thumbnail.png', targetFolder, lookupSourceDir);
                decompileAsset(dataObj, 'data.json', targetFolder, lookupSourceDir);
                decompileAsset(configObj, 'configuration.json', targetFolder, lookupSourceDir);

                decompileAsset(playObj, 'playData.json', targetFolder, lookupSourceDir);
                decompileAsset(watchObj, 'watchData.json', targetFolder, lookupSourceDir);
                decompileAsset(previewObj, 'previewData.json', targetFolder, lookupSourceDir);
                decompileAsset(tutorialObj, 'tutorialData.json', targetFolder, lookupSourceDir);
                if (coreItem.rom) decompileAsset(coreItem.rom, 'rom.bin', targetFolder, lookupSourceDir);

            }
            break;

        case 'skins':
            decompileAsset(coreItem.thumbnail, 'thumbnail.png', targetFolder, lookupSourceDir);
            decompileAsset(coreItem.texture, 'texture.png', targetFolder, lookupSourceDir);
            decompileAsset(coreItem.data, 'data.json', targetFolder, lookupSourceDir);
            break;

        case 'backgrounds':
            decompileAsset(coreItem.thumbnail, 'thumbnail.png', targetFolder, lookupSourceDir);
            decompileAsset(coreItem.image, 'image.png', targetFolder, lookupSourceDir);
            decompileAsset(coreItem.data, 'data.json', targetFolder, lookupSourceDir);

            if (coreItem.configuration) {
                decompileAsset(coreItem.configuration, 'configuration.json', targetFolder, lookupSourceDir);
            }
            break;

        case 'effects':
            decompileAsset(coreItem.thumbnail, 'thumbnail.png', targetFolder, lookupSourceDir);
            decompileAsset(coreItem.data, 'data.json', targetFolder, lookupSourceDir);
            decompileAsset(coreItem.audio, 'audio.zip', targetFolder, lookupSourceDir);
            break;

        case 'particles':
            decompileAsset(coreItem.thumbnail, 'thumbnail.png', targetFolder, lookupSourceDir);
            decompileAsset(coreItem.data, 'data.json', targetFolder, lookupSourceDir);
            decompileAsset(coreItem.texture, 'texture.png', targetFolder, lookupSourceDir);
            break;

        case 'levels':
            if (isWithin(LEVELS_POOL_DIR, lookupSourceDir)) {
                if (debug) console.log(`[INFO] Mapping level: ${coreItem.name}`);

                decompileAsset({ hash: 'jacket.png' }, 'cover.png', targetFolder, lookupSourceDir);
                decompileAsset({ hash: 'music.mp3' }, 'bgm.mp3', targetFolder, lookupSourceDir);

                if (fs.existsSync(path.join(lookupSourceDir, 'level.json.gz'))) {

                    decompileAsset({ hash: 'level.json.gz' }, 'dataData.json', targetFolder, lookupSourceDir);
                    decompileAsset({ hash: 'level.json.gz' }, 'data.json', targetFolder, lookupSourceDir);
                } else {

                    decompileAsset({ hash: 'level.data' }, 'dataData.json', targetFolder, lookupSourceDir);
                    decompileAsset({ hash: 'level.data' }, 'data.json', targetFolder, lookupSourceDir);
                }

                if (fs.existsSync(path.join(lookupSourceDir, 'music_pre.mp3'))) {
                    decompileAsset({ hash: 'music_pre.mp3' }, 'previewData.json', targetFolder, lookupSourceDir);
                    decompileAsset({ hash: 'music_pre.mp3' }, 'preview.mp3', targetFolder, lookupSourceDir);
                }
                if (debug) console.log(`[INFO] Successfully mapped level: ${coreItem.name}`);
            } else {
                const coverObj = coreItem.cover || { hash: 'cover' };
                const bgmObj = coreItem.bgm || { hash: 'bgm' };
                const levelDataObj = coreItem.data || { hash: 'data' };

                decompileAsset(coverObj, 'cover.png', targetFolder, lookupSourceDir);
                decompileAsset(bgmObj, 'bgm.mp3', targetFolder, lookupSourceDir);
                decompileAsset(levelDataObj, 'dataData.json', targetFolder, lookupSourceDir);
                decompileAsset(levelDataObj, 'data.json', targetFolder, lookupSourceDir);

                if (coreItem.preview) {
                    decompileAsset(coreItem.preview, 'previewData.json', targetFolder, lookupSourceDir);
                    decompileAsset(coreItem.preview, 'preview.mp3', targetFolder, lookupSourceDir);
                }
            }
            break;
    }

    if (isWithin(ENGINES_POOL_DIR, lookupSourceDir) && activeCategory === 'engines') {
        prioritizedEngines.add(sanitizedFolderName.toLowerCase());
    }

    return true;
}

const processExtractedFiles = function (currentDir, currentCategory, lookupSourceDir, prioritizedEngines = new Set()) {
    if (!fs.existsSync(currentDir)) return false;
    const files = fs.readdirSync(currentDir, { withFileTypes: true });
    let processedAny = false;

    let activeCategory = currentCategory;
    const dirLower = currentDir.toLowerCase();

    for (const cat of categories) {
        if (dirLower.endsWith(cat) || dirLower.includes(path.sep + cat + path.sep) || dirLower.endsWith(path.sep + cat)) {
            activeCategory = cat;
            break;
        }
    }

    files.forEach(entry => {
        if (!entry.isDirectory() && !entry.isFile()) return;
        const file = entry.name;
        const filePath = path.join(currentDir, file);
        if (entry.isDirectory()) {
            const childResult = processExtractedFiles(filePath, activeCategory, lookupSourceDir, prioritizedEngines);
            if (childResult) processedAny = true;
        } else {

            if (file.length === 40 && !isWithin(ENGINES_POOL_DIR, lookupSourceDir)) return;

            if (isWithin(TEMP_EXTRACT_DIR, lookupSourceDir)) {
                if (path.resolve(currentDir) == path.resolve(lookupSourceDir, "sonolus")) {
                    if (file === 'info' || file === 'package') return;
                }
            }

            try {
                // Inspect the first non-whitespace byte before reading the full file.
                const fd = fs.openSync(filePath, 'r');
                let firstByte;
                try {
                    const buffer = Buffer.alloc(4096);
                    let count;
                    while ((count = fs.readSync(fd, buffer, 0, buffer.length, null)) > 0) {
                        const prefix = buffer.subarray(0, count).toString('utf8').trimStart();
                        if (prefix.length) {
                            firstByte = prefix[0];
                            break;
                        }
                    }
                } finally {
                    fs.closeSync(fd);
                }
                if (firstByte !== '{' && firstByte !== '[') return;
                const rawContent = fs.readFileSync(filePath, 'utf8').trim();
                if (rawContent.startsWith('{') || rawContent.startsWith('[')) {
                    const parsedData = JSON.parse(rawContent);
                    let arrayFound = false;

                    for (const key of categories) {
                        if (parsedData[key] && Array.isArray(parsedData[key])) {
                            parsedData[key].forEach(item => {
                                if (decompileAndWriteItem(item, key, lookupSourceDir, prioritizedEngines)) processedAny = true;
                            });
                            arrayFound = true;
                        }
                    }

                    if (!arrayFound) {
                        if (parsedData.items && Array.isArray(parsedData.items)) {
                            parsedData.items.forEach(item => {
                                if (decompileAndWriteItem(item, activeCategory, lookupSourceDir, prioritizedEngines)) {
                                    processedAny = true;
                                }
                            });
                        } else if (parsedData.item || parsedData.sections || parsedData.name || parsedData.title) {
                            let routedCategory = activeCategory;

                            if (isWithin(ENGINES_POOL_DIR, lookupSourceDir)) {
                                routedCategory = 'engines';
                            }

                            else if (isWithin(LEVELS_POOL_DIR, lookupSourceDir)) {
                                routedCategory = 'levels';
                            }

                            if (decompileAndWriteItem(parsedData, routedCategory, lookupSourceDir, prioritizedEngines)) {
                                processedAny = true;
                            }
                        }
                    }
                }
            } catch (err) { if (debug) console.warn(`[WARN] ${err.message}`); }
        }
    });
    return processedAny;
}

module.exports = {
    processExtractedFiles
};