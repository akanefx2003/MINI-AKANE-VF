// plugins/sticker.js
// {prefix}sticker [nom du pack]  -> réponds à une image (statique) ou vidéo (animé, 10 s max, sans son) : envoie uniquement le sticker
import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { downloadMediaMessage } from '@itsliaaa/baileys';

const run = promisify(execFile);
const MAX_VIDEO_SECONDS = 10;
const MAX_STICKER_BYTES = 500 * 1024;

function unwrap(m) {
    let cur = m;
    for (let i = 0; i < 4 && cur; i++) {
        const inner = cur.ephemeralMessage?.message || cur.viewOnceMessage?.message
            || cur.viewOnceMessageV2?.message || cur.viewOnceMessageV2Extension?.message
            || cur.documentWithCaptionMessage?.message;
        if (!inner) break;
        cur = inner;
    }
    return cur || {};
}

async function ffmpegPath() {
    try { return (await import('ffmpeg-static')).default; } catch { return 'ffmpeg'; }
}

// image ou vidéo -> sticker WebP 512x512 (les textes sont gardés, rien n'est filtré)
// WhatsApp refuse un sticker animé > 500 Ko : on baisse la qualité jusqu'à passer
async function toSticker(ff, input, output, isVideo) {
    // recadrage au centre : le sticker remplit 512x512 sans bordure
    const base = 'scale=512:512:force_original_aspect_ratio=increase,crop=512:512';
    for (const q of [60, 40, 25, 10]) {
        // image : 2 s à 1 image/s -> même conteneur animé que les vidéos (les images statiques ne s'ouvraient pas)
        const args = isVideo
            ? ['-y', '-i', input, '-t', String(MAX_VIDEO_SECONDS), '-vf', base + ',fps=12']
            : ['-y', '-loop', '1', '-i', input, '-t', '2', '-vf', base + ',fps=1'];
        args.push('-loop', '0', '-c:v', 'libwebp', '-q:v', String(q), '-an', output);
        await run(ff, args, { timeout: 60000 });
        const size = fs.statSync(output).size;
        if (size < 100) throw new Error('sticker vide');
        if (size <= MAX_STICKER_BYTES) return;
    }
    throw new Error('sticker trop lourd');
}

// nom du pack = texte écrit après la commande (ex : .s JE SUIS AKANE), sinon ce nom par défaut
const DEFAULT_PACK = 'Mini Akane';

function addExif(webp, packname) {
    const json = Buffer.from(JSON.stringify({
        'sticker-pack-id': 'akane-sticker-pack',
        'sticker-pack-name': packname,
        'sticker-pack-publisher': '',
        emojis: [],
    }), 'utf8');
    const head = Buffer.from([0x49, 0x49, 0x2A, 0x00, 0x08, 0x00, 0x00, 0x00, 0x01, 0x00, 0x41, 0x57, 0x07, 0x00, 0x00, 0x00, 0x00, 0x00, 0x16, 0x00, 0x00, 0x00]);
    const exif = Buffer.concat([head, json]);
    exif.writeUIntLE(json.length, 14, 4);
    const pad = exif.length % 2 ? Buffer.alloc(1) : Buffer.alloc(0);
    const chunk = Buffer.concat([Buffer.from('EXIF'), Buffer.from([exif.length & 255, (exif.length >> 8) & 255, (exif.length >> 16) & 255, exif.length >>> 24]), exif, pad]);
    const out = Buffer.concat([webp, chunk]);
    out.writeUInt32LE(out.length - 8, 4);          // taille RIFF
    if (out.toString('ascii', 12, 16) === 'VP8X') out[20] |= 0x08;   // drapeau EXIF
    return out;
}

export default {
    name: 'sticker',
    version: '1.0.0',
    description: 'Transforme une image ou vidéo répondue en sticker (animé ou statique)',
    commands: ['sticker', 'stickers', 's'],
    category: 'media',

    async handler(client, message, args = []) {
        const chat = message.key.remoteJid;
        const say = (text) => client.sendMessage(chat, { text }, { quoted: message });

        const ctx = message.message?.extendedTextMessage?.contextInfo || {};
        const packName = (args.join(' ').trim() || DEFAULT_PACK).slice(0, 40);
        if (!ctx.quotedMessage) return say('> *Réponds à une image ou une vidéo avec cette commande.*');

        const q = unwrap(ctx.quotedMessage);
        const type = ['imageMessage', 'videoMessage'].find((t) => q[t]);
        if (!type) return say('> *Seules les images et vidéos sont prises en charge.*');
        const media = q[type];
        const isVideo = type === 'videoMessage';

        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sticker-'));
        try {
            const key = { remoteJid: chat, id: ctx.stanzaId, participant: ctx.participant, fromMe: false };
            const buffer = await downloadMediaMessage({ key, message: { [type]: media } }, 'buffer', {});
            const src = path.join(dir, isVideo ? 'in.mp4' : 'in.jpg');
            const out = path.join(dir, 'sticker.webp');
            fs.writeFileSync(src, buffer);

            const ff = await ffmpegPath();
            await toSticker(ff, src, out, isVideo);

            const data = addExif(fs.readFileSync(out), packName);
            await client.sendMessage(chat, { sticker: data }, { quoted: message });
        } catch (e) {
            console.error('[STICKER]:', e.message);
            await say(`> *Impossible de créer le sticker : ${e.message}*`);
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    }
};
