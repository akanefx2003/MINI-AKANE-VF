// commands/song.js
// @cat: media

import yts from 'yt-search';
import axios from 'axios';
import fs from 'fs';

// Clés RapidAPI (la variable RAPIDAPI_KEYS, si définie, a la priorité)
const DEFAULT_KEYS = [
    '25222978fdmshe6b4366767fb8e6p18086bjsnee54a88ff976',
    '5b1f7e8168msh62ce2d53951cc9ap1678a4jsn7af1076e73c6'
];
const ENV_KEYS = (process.env.RAPIDAPI_KEYS || '').split(',').map(k => k.trim()).filter(Boolean);
const API_KEYS = ENV_KEYS.length ? ENV_KEYS : DEFAULT_KEYS;

const API_HOST = 'youtube-mp36.p.rapidapi.com';
const COUNTER_FILE = './song_counter.json';

// ── Compteur en mémoire (source de vérité) ──────────────────────────────────
// Le disque n'est qu'un best-effort pour survivre à un redémarrage ; si le
// disque est plein (ENOSPC), on ne bloque/crash plus jamais le bot pour ça.
let memCounter = null;

function getCounter() {
    if (memCounter !== null) return memCounter;
    try {
        if (fs.existsSync(COUNTER_FILE)) {
            const data = JSON.parse(fs.readFileSync(COUNTER_FILE, 'utf-8'));
            memCounter = data.index || 0;
            return memCounter;
        }
    } catch { /* fichier corrompu/illisible → on repart de 0 */ }
    memCounter = 0;
    return memCounter;
}

function saveCounter(index) {
    memCounter = index; // toujours à jour en mémoire, même si le disque échoue
    try {
        fs.writeFileSync(COUNTER_FILE, JSON.stringify({ index }, null, 2));
    } catch (err) {
        console.warn('⚠️ song_counter.json not saved (disk full?) :', err.code || err.message);
    }
}

function getCurrentApiKey() {
    const counter = getCounter();
    const apiKey = API_KEYS[counter % API_KEYS.length];
    return { apiKey, counter };
}

function nextKey() {
    const counter = getCounter();
    const nextIndex = counter + 1;
    saveCounter(nextIndex);
    return API_KEYS[nextIndex % API_KEYS.length];
}

export async function getAudioBuffer(videoId) {
    if (!API_KEYS.length) throw new Error('RAPIDAPI_KEYS not configured');
    const { apiKey, counter } = getCurrentApiKey();
    const keyNumber = (counter % API_KEYS.length) + 1;
    console.log(`🔑 KEY ${keyNumber}/${API_KEYS.length}`);

    const dlRes = await axios.get('https://youtube-mp36.p.rapidapi.com/dl', {
        params: { id: videoId },
        headers: { 'x-rapidapi-key': apiKey, 'x-rapidapi-host': API_HOST },
        timeout: 30000
    });

    const data = dlRes.data;

    if (data?.status === 'processing') {
        await new Promise(r => setTimeout(r, 3000));
        return getAudioBuffer(videoId);
    }

    if (data?.status !== 'ok' || !data?.link) throw new Error('DOWNLOAD ERROR');

    const audioRes = await axios.get(data.link, {
        responseType: 'arraybuffer',
        timeout: 60000,
        maxContentLength: 50 * 1024 * 1024, // 50 Mo max — évite de saturer la RAM/disque sur un gros fichier
        headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
            'Referer': 'https://youtube-mp36.p.rapidapi.com/'
        }
    });

    nextKey();
    return { buffer: Buffer.from(audioRes.data), title: data.title };
}

export default {
    name: 'song',
    version: '1.0.0',
    description: 'Download music from YouTube',
    commands: ['song'],
    category: 'media',
    async handler(client, message, args, { box, S, menuImage }) {
        const jid   = message.key.remoteJid;
        const query = args.join(' ').trim();

        if (!query) {
            try {
                return await client.sendMessage(jid, {
                    image: menuImage,
                    caption: box(
                        `│ *🎵 AUDIO DOWNLOADER*`, `│`,
                        `│ *USAGE :* .song [TITLE]`, `│`,
                        `│ *EXAMPLE :* .song black clover opening*`
                    )
                });
            } catch (err) {
                console.error('song help error:', err);
                return;
            }
        }

        try {
            await client.sendMessage(jid, { text: '🔍 *Searching...*' });
        } catch (e) {
            console.error('loading message error:', e);
        }

        try {
            const resultat = await yts(query);
            if (!resultat?.videos?.length) {
                return client.sendMessage(jid, { text: box(`│ *❌ "${query}" not found on YouTube*`) });
            }

            const video   = resultat.videos[0];
            const videoId = video.videoId;

            await client.sendMessage(jid, { text: '⏳ *Downloading...*' }, { quoted: message });

            const { buffer, title } = await getAudioBuffer(videoId);

            const card = box(
                `│ *✅ MUSIC DOWNLOADED !*`, `│`,
                `│ *🎵 ${title}*`,
                `│ *⏱️ ${video.seconds}s*`
            );

            // Carte avec lecteur audio dans le pied + boutons (copier le titre, voir sur YouTube)
            try {
                await client.sendMessage(jid, {
                    text: card,
                    audioFooter: buffer,
                    nativeFlow: [
                        { text: '📋 Copy title', copy: title },
                        { text: '▶️ Watch on YouTube', url: video.url }
                    ]
                }, { quoted: message });
            } catch (e) {
                console.error('song audio card:', e.message);
                await client.sendMessage(jid, {
                    audio: buffer,
                    mimetype: 'audio/mpeg',
                    fileName: `${title}.mp3`
                }, { quoted: message });
            }

        } catch (err) {
            console.error('❌ song error:', err.message);
            await client.sendMessage(jid, { text: box(`│ *❌ Error : ${err.message}*`) });
        }
    }
};
