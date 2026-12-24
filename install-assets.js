const fs = require('fs');
const path = require('path');
const sharp = require('sharp');
const ffmpeg = require('fluent-ffmpeg');
const ffmpegStatic = require('ffmpeg-static');

ffmpeg.setFfmpegPath(ffmpegStatic);

// Processes and links chart assets
const processAndLinkAsset = async function (sourceInput, targetFolder, destinationName) {
    const cleanedPath = sourceInput.trim().replace(/^["']|["']$/g, '');

    if (!cleanedPath || !fs.existsSync(cleanedPath)) {
        console.error(`[ERROR] Source file does not exist: ${cleanedPath}`);
        return false;
    }

    const inputExt = path.extname(cleanedPath).toLowerCase();
    const targetPath = path.join(targetFolder, destinationName);

    try {
        // Prevent copying a file onto itself
        if (path.resolve(cleanedPath) === path.resolve(targetPath)) {
            console.log(`[INFO] Asset already exists: ${destinationName}`);
            return true;
        }

        // Image processing
        if (destinationName === 'jacket.png') {
            if (inputExt === '.png') {
                fs.copyFileSync(cleanedPath, targetPath);
            } else {
                console.log(`[INFO] Converting ${inputExt} to PNG...`);
                await sharp(cleanedPath).png().toFile(targetPath);
            }

            console.log(`[INFO] Successfully linked ${destinationName}`);
            return true;
        }

        // Audio processing
        if (destinationName === 'music.mp3' || destinationName === 'music_pre.mp3') {
            if (inputExt === '.mp3') {
                fs.copyFileSync(cleanedPath, targetPath);
                console.log(`[INFO] Successfully linked ${destinationName}`);
                return true;
            }

            console.log(`[INFO] Converting ${inputExt} to MP3...`);

            await new Promise((resolve, reject) => {
                ffmpeg(cleanedPath)
                    .toFormat('mp3')
                    .audioBitrate('192k')
                    .on('end', resolve)
                    .on('error', reject)
                    .save(targetPath);
            });

            console.log(`[INFO] Successfully linked ${destinationName}`);
            return true;
        }

        // Chart data processing
        if (destinationName === 'level.data') {
            fs.copyFileSync(cleanedPath, targetPath);
            console.log(`[INFO] Successfully linked ${destinationName}`);
            return true;
        }

        console.error(`[ERROR] Unsupported asset: ${destinationName}`);
        return false;
    } catch (err) {
        console.error(`[ERROR] Failed processing ${destinationName}:`, err.message);
        return false;
    }
}

// Generates the level metadata
const writeLevelManifest = function (targetSongFolder, title, artist, author, rating, preferredEngine = "Next-RUSH") {
    try {
        const parsedRating = parseInt(String(rating ?? "").trim(), 10);

        const levelJsonReference = {
            version: 1,
            title: String(title ?? "").trim() || "Unknown",
            rating: Number.isNaN(parsedRating) ? 0 : parsedRating,
            author: String(author ?? "").trim() || "Unknown#1000",
            artists: String(artist ?? "").trim() || "Unknown",
            engine: preferredEngine
        };

        const metadataOutputPath = path.join(targetSongFolder, 'item.json');

        fs.writeFileSync(metadataOutputPath, JSON.stringify(levelJsonReference, null, 4), 'utf8');
        return true;
    } catch (err) {
        console.error('[ERROR] Failed writing level metadata:', err.message);
        return false;
    }
}

module.exports = {
    processAndLinkAsset,
    writeLevelManifest
};