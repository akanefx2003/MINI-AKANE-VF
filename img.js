// plugins/img.js
// {prefix}img <recherche>          → 5 photos
// {prefix}img <nombre> <recherche> → ce nombre de photos (1 à 20)
// Pinterest (avec cookies.txt) trié par enregistrements/réactions, sinon Bing (ordre de pertinence).
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';
const DEFAULT_COUNT = 5;
const MAX_COUNT = 20;
const MIN_WIDTH = 600;
const MAX_BYTES = 15 * 1024 * 1024;

const BAD = /fanart|fan-art|deviantart|pixiv|artstation|tumblr|reddit|midjourney|stable-?diffusion|novelai|\bai[-_]|ai-generated|aiart|ai_art|generated|wallpapercave|tiktok/i;

const COOKIES = process.env.COOKIES_FILE || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'cookies.txt');

function cookiesFor(domain) {
    const out = {};
    if (!fs.existsSync(COOKIES)) return out;
    for (const line of fs.readFileSync(COOKIES, 'utf8').split('\n')) {
        if (!line || line.startsWith('#')) continue;
        const [host, , , , , name, ...rest] = line.split('\t');
        if (name && host && host.replace(/^\./, '').endsWith(domain)) out[name] = rest.join('\t').trim();
    }
    return out;
}

const decode = (s) => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\\\//g, '/');

// Pinterest : chaque épingle a un id (lien de la page), une image et des compteurs (enregistrements, réactions)
async function pinterestImages(query) {
    const ck = cookiesFor('pinterest.com');
    if (!Object.keys(ck).length) return [];
    const cookie = Object.entries(ck).map(([k, v]) => `${k}=${v}`).join('; ');
    const data = JSON.stringify({ options: { query, scope: 'pins', page_size: 50 }, context: {} });
    const url = `https://www.pinterest.com/resource/BaseSearchResource/get/?source_url=${encodeURIComponent(`/search/pins/?q=${query}`)}&data=${encodeURIComponent(data)}`;
    const r = await fetch(url, {
        headers: {
            'user-agent': UA, accept: 'application/json', cookie,
            'x-requested-with': 'XMLHttpRequest', 'x-pinterest-pws-handler': 'www/search/[scope].js',
            ...(ck.csrftoken ? { 'x-csrftoken': ck.csrftoken } : {}),
        },
        signal: AbortSignal.timeout(20000),
    });
    if (!r.ok) throw new Error(`Pinterest HTTP ${r.status}`);
    const json = await r.json();
    const found = new Map();
    const walk = (o) => {
        if (!o || typeof o !== 'object') return;
        if (o.id && o.images && typeof o.images === 'object') {
            const u = o.images.orig?.url || o.images['736x']?.url;
            const desc = `${o.description || ''} ${o.title || ''}`;
            if (typeof u === 'string' && /^https:\/\/i\.pinimg\.com\//.test(u) && !BAD.test(desc) && !found.has(u)) {
                const s = o.aggregated_pin_data?.aggregated_stats || {};
                const likes = (o.reaction_counts ? Object.values(o.reaction_counts).reduce((a, b) => a + (+b || 0), 0) : 0)
                    + (+o.reaction_count || 0);
                const score = (+o.repin_count || 0) + (+s.saves || 0) + (+s.done || 0) + likes;
                found.set(u, { url: u, link: `https://www.pinterest.com/pin/${o.id}/`, score });
            }
        }
        for (const v of Object.values(o)) walk(v);
    };
    walk(json);
    // le plus enregistré / aimé en premier
    return [...found.values()].sort((a, b) => b.score - a.score);
}

// Bing : murl = image, purl = page source. Pas de compteur de vues/likes : ordre de pertinence Bing
async function bingImages(query) {
    const r = await fetch(`https://www.bing.com/images/search?q=${encodeURIComponent(query)}&form=HDRSC2&first=1`, {
        headers: { 'user-agent': UA, 'accept-language': 'en,fr;q=0.8' },
        signal: AbortSignal.timeout(20000),
    });
    if (!r.ok) throw new Error(`recherche indisponible (HTTP ${r.status})`);
    const html = await r.text();
    const out = [];
    const seen = new Set();
    for (const m of html.matchAll(/ m="([^"]+)"/g)) {
        try {
            const j = JSON.parse(decode(m[1]));
            const u = j.murl;
            if (!u || seen.has(u) || !/\.(?:jpe?g|png|webp)(\?|$)/i.test(u) || !/^https?:\/\//.test(u) || BAD.test(u)) continue;
            if (j.ow && j.ow < MIN_WIDTH) continue;
            seen.add(u);
            out.push({ url: u, link: j.purl || u });
        } catch {}
    }
    return out;
}

async function download(src, dir, name) {
    const r = await fetch(src, { headers: { 'user-agent': UA }, redirect: 'follow', signal: AbortSignal.timeout(20000) });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    if (!(r.headers.get('content-type') || '').startsWith('image/')) throw new Error('pas une image');
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length > MAX_BYTES) throw new Error('image trop lourde');
    if (buf.length < 20 * 1024) throw new Error('image trop petite');
    const full = path.join(dir, name);
    fs.writeFileSync(full, buf);
    return full;
}

export default {
    name: 'img',
    version: '1.5.0',
    description: 'Cherche des photos d\'anime/manga par texte (5 par défaut, img 15 <recherche> pour plus)',
    commands: ['img'],
    category: 'media',

    async handler(client, message, args) {
        const chat = message.key.remoteJid;
        const say = (text) => client.sendMessage(chat, { text }, { quoted: message });

        let count = DEFAULT_COUNT;
        let words = [...args];
        if (words.length && /^\d+$/.test(words[0])) {
            count = Math.min(MAX_COUNT, Math.max(1, parseInt(words[0], 10)));
            words = words.slice(1);
        }
        const query = words.join(' ').trim();
        if (!query) return say('> *Utilisation : img <recherche>  ou  img 10 <recherche>*\n> *ex : img naruto   |   img 15 naruto*');

        const search = `${query} anime official art`;
        await client.sendMessage(chat, { react: { text: '🔎', key: message.key } });
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'img-'));
        try {
            let items = [];
            try { items = await pinterestImages(search); } catch (e) { console.error('[IMG] pinterest :', e.message); }
            if (items.length < count) {
                const seen = new Set(items.map((i) => i.url));
                items = [...items, ...(await bingImages(search)).filter((i) => !seen.has(i.url))];
            }
            items = items.slice(0, count + 15);

            const files = [];
            for (const [i, it] of items.entries()) {
                if (files.length >= count) break;
                try {
                    const ext = (path.extname(new URL(it.url).pathname) || '.jpg').slice(1);
                    files.push({ file: await download(it.url, dir, `img-${i + 1}.${ext}`), link: it.link });
                } catch (e) { console.error('[IMG]:', e.message); }
            }
            if (!files.length) return say('> *Aucune photo trouvée pour cette recherche.*');

            // 1) album (groupé) ; 2) si refusé par WhatsApp/Baileys : une par une
            const caption = (link) => `> *${query}*\n> 🔗 ${link}`;
            try {
                if (files.length < 2) throw new Error('moins de 2 photos');
                await client.sendMessage(chat, {
                    album: files.map(({ file, link }) => ({ image: { url: file }, caption: caption(link) }))
                }, { quoted: message });
            } catch (e) {
                console.error('[IMG] album refusé, envoi une par une :', e.message);
                for (const { file, link } of files) {
                    await client.sendMessage(chat, { image: fs.readFileSync(file), caption: caption(link) }, { quoted: message });
                }
            }
            await client.sendMessage(chat, { react: { text: '✅', key: message.key } });
        } catch (e) {
            console.error('[IMG]:', e.message);
            await say(`> *Échec : ${e.message}*`);
        } finally {
            fs.rmSync(dir, { recursive: true, force: true });
        }
    }
};