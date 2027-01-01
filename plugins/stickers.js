// plugins/sticker.js
// .sticker [nom du pack] -> réponds à une image ou une vidéo (10 s max, son inclus) : sticker carré
import { downloadMediaMessage, normalizeMessageContent } from 'akane-baileys';
import { execFile } from 'child_process';
import { promisify } from 'util';
import fs from 'fs';
import os from 'os';
import path from 'path';

const run = promisify(execFile);
let FFMPEG = 'ffmpeg';
try { FFMPEG = (await import('ffmpeg-static')).default || FFMPEG; } catch {}

const SECONDS = 10;                    // durée maximale du sticker
const MAX_SOUND = 1024 * 1024;         // limite du son : 1 Mo
const MAX_STICKER = 1000 * 1024;       // 1 Mo (la limite officielle est 500 Ko : à baisser si un sticker ne passe pas)
const DEFAULT_PACK = 'Mini Akane';
// recadrage au centre : le sticker remplit tout le carré, sans bordure
const SQUARE = 'scale=512:512:force_original_aspect_ratio=increase,crop=512:512,setsar=1';
// [images par seconde, qualité] : on réduit d'abord la fluidité pour garder une image nette
const LEVELS = [[12, 65], [12, 50], [10, 50], [10, 38], [10, 26], [10, 15], [8, 15], [6, 10], [4, 5], [2, 1]];

const ffmpeg = (args) => run(FFMPEG, ['-y', '-loglevel', 'error', ...args], { timeout: 300000 });

async function toSticker(input, dir, isVideo, duration) {
    const out = path.join(dir, 'sticker.webp');
    // image : 2 s à 1 image/s, même format animé que les vidéos (les stickers fixes ne s'ouvraient pas)
    const source = isVideo ? ['-t', String(SECONDS), '-i', input] : ['-loop', '1', '-t', '2', '-i', input];
    // vidéo longue : inutile d'essayer les réglages les plus lourds
    const start = !isVideo || duration <= 5 ? 0 : 1;
    for (const [fps, quality] of LEVELS.slice(start)) {
        await ffmpeg([...source, '-an', '-vf', `fps=${isVideo ? fps : 1},hqdn3d=3:2:6:4,${SQUARE.replace('increase', 'increase:flags=lanczos')}`,
            '-c:v', 'libwebp', '-compression_level', '5', '-q:v', String(quality), '-loop', '0', out]);
        const size = fs.statSync(out).size;
        if (size < 100) throw new Error('sticker vide');
        if (size <= MAX_STICKER) return fs.readFileSync(out);
    }
    throw new Error('sticker trop lourd, essaie une vidéo plus courte');
}

// écrit le nom du pack dans les métadonnées du sticker
function addExif(webp, packname) {
    const json = Buffer.from(JSON.stringify({
        'sticker-pack-id': 'akane-sticker-pack',
        'sticker-pack-name': packname,
        'sticker-pack-publisher': '',
        emojis: [],
    }), 'utf8');
    const head = Buffer.from([0x49, 0x49, 0x2A, 0x00, 0x08, 0x00, 0x00, 0x00, 0x01, 0x00, 0x41, 0x57, 0x07, 0x00, 0x00, 0x00, 0x00, 0x00, 0x16, 0x00, 0x00, 0x00]);
    const exif = Buffer.concat([head, json]);
    exif.writeUInt32LE(json.length, 14);
    const size = Buffer.alloc(4);
    size.writeUInt32LE(exif.length);
    const pad = Buffer.alloc(exif.length % 2);
    const out = Buffer.concat([webp, Buffer.from('EXIF'), size, exif, pad]);
    out.writeUInt32LE(out.length - 8, 4);                              // taille RIFF
    if (out.toString('ascii', 12, 16) === 'VP8X') out[20] |= 0x08;     // drapeau EXIF
    return out;
}

// renvoie null si la vidéo n'a pas de son
async function toSound(input, dir) {
    const out = path.join(dir, 'son.m4a');
    try {
        // AAC en M4A, son recalé au début et sans les métadonnées de la vidéo d'origine
        await ffmpeg(['-i', input, '-map', '0:a:0', '-vn', '-map_metadata', '-1',
            '-af', 'aresample=44100:async=1:first_pts=0', '-t', String(SECONDS),
            '-c:a', 'aac', '-b:a', '64k', '-ac', '1', '-movflags', '+faststart', out]);
    } catch { return null; }
    const sound = fs.readFileSync(out);
    return sound.length > 1000 && sound.length <= MAX_SOUND ? sound : null;
}

export default {
    name: 'sticker',
    commands: ['sticker', 'stickers', 's'],
    category: 'media',
    async handler(client, message, args = []) {
        const packName = (args.join(' ').trim() || DEFAULT_PACK).slice(0, 40);
        const chat = message.key.remoteJid;
        const say = (text) => client.sendMessage(chat, { text }, { quoted: message });
        const own = normalizeMessageContent(message.message);
        const ctx = own?.extendedTextMessage?.contextInfo;
        const quoted = normalizeMessageContent(ctx?.quotedMessage);
        const content = quoted || own;
        const isVideo = !!content?.videoMessage;
        if (!isVideo && !content?.imageMessage) return say('> *Réponds à une vidéo ou une image avec .sticker*');

        const source = quoted
            ? { key: { remoteJid: chat, id: ctx.stanzaId, participant: ctx.participant }, message: quoted }
            : { key: message.key, message: content };
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stk-'));
        try {
            const input = path.join(dir, isVideo ? 'in.mp4' : 'in.jpg');
            fs.writeFileSync(input, await downloadMediaMessage(source, 'buffer', {}));
            const sticker = addExif(await toSticker(input, dir, isVideo, Math.min(content.videoMessage?.seconds || SECONDS, SECONDS)), packName);
            const sound = isVideo ? await toSound(input, dir) : null;
            await client.sendMessage(chat, { sticker, isAnimated: true, ...(sound ? { sound } : {}) }, { quoted: message });
        } catch (e) {
            console.error('[STICKER]:', e.message);
            await say(`> *Sticker impossible : ${e.message.slice(0, 150)}*`);
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    }
};
