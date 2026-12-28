// plugins/video.js
// {prefix}video <recherche> → cherche sur YouTube, prend la vidéo la plus pertinente (≤ 10 min) et l'envoie
import yts from 'yt-search';
import ytdl from 'youtube-dl-exec';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';

const CHANNEL_URL = 'https://whatsapp.com/channel/0029VbE3PI53WHTgnzuQ4Z2l';

const MAX_MB = 90;
const MAX_BYTES = MAX_MB * 1024 * 1024;
const MAX_SECONDS = 600;     // on ignore les vidéos plus longues que 10 min (trop lourdes)
const TIMEOUT_MS = 5 * 60 * 1000;

// cookies.txt à côté de index.js (même fichier que dl)
const COOKIES = process.env.COOKIES_FILE || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'cookies.txt');
const cookiesFlag = () => (fs.existsSync(COOKIES) ? { cookies: COOKIES } : {});

function run(url, flags) {
    let timer;
    const timeout = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('délai dépassé')), TIMEOUT_MS); });
    return Promise.race([ytdl(url, flags), timeout]).finally(() => clearTimeout(timer));
}

export default {
    name: 'video',
    version: '1.0.0',
    description: 'Cherche une vidéo YouTube par texte et l\'envoie',
    commands: ['video'],
    category: 'media',

    async handler(client, message, args) {
        const chat = message.key.remoteJid;
        const say = (text) => client.sendMessage(chat, { text }, { quoted: message });
        const query = args.join(' ').trim();
        if (!query) return say('> *Utilisation : video <recherche>*\n> *ex : video one piece opening 1*');

        await client.sendMessage(chat, { react: { text: '🔎', key: message.key } });
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'video-'));
        try {
            const res = await yts(query);
            // première vidéo pertinente, pas un live ni une vidéo trop longue
            const pick = (res.videos || []).find((v) => v.url && v.seconds > 0 && v.seconds <= MAX_SECONDS);
            if (!pick) return say('> *Aucune vidéo trouvée (ou trop longue) pour cette recherche.*');

            await run(pick.url, {
                noPlaylist: true,
                noWarnings: true,
                quiet: true,
                format: 'b[height<=720][ext=mp4]/b[height<=720]/b',
                concurrentFragments: 4,
                jsRuntimes: 'node',
                remoteComponents: 'ejs:github',
                output: path.join(dir, 'video.%(ext)s'),
                ...cookiesFlag(),
            });
            const file = fs.readdirSync(dir).map((f) => path.join(dir, f))[0];
            if (!file) throw new Error('aucun fichier téléchargé');
            if (fs.statSync(file).size > MAX_BYTES) throw new Error(`fichier trop lourd (> ${MAX_MB} Mo)`);

            const caption = `> *${pick.title}*\n> ${pick.timestamp} • ${pick.url}`;
            await client.sendMessage(chat, { video: fs.readFileSync(file), caption, mimetype: 'video/mp4', nativeFlow: [{ text: 'VOIR LA CHAÎNE 🍁', url: CHANNEL_URL }] }, { quoted: message });
            await client.sendMessage(chat, { react: { text: '✅', key: message.key } });
        } catch (e) {
            console.error('[VIDEO]:', e.message);
            await say(`> *Échec : ${e.message}*`);
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    }
};
