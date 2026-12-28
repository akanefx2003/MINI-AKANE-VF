// plugins/dl.js
// {prefix}dl <lien> ou réponds à un message contenant un lien
// - YouTube, TikTok, Instagram, Telegram, Pinterest... → boutons 🎬 Vidéo / 🎵 Audio (meilleure qualité)
// - repo GitHub public → zip
// - lien MediaFire → fichier (apk, zip, js...)
import ytdl from 'youtube-dl-exec';   // installe yt-dlp tout seul à l'installation du package
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';

// ffmpeg : sert à assembler la meilleure vidéo (image + son). S'il manque, on garde une qualité plus basse.
let FFMPEG = null;
try { FFMPEG = (await import('ffmpeg-static')).default || null; } catch {}

const CHANNEL_URL = 'https://whatsapp.com/channel/0029VbE3PI53WHTgnzuQ4Z2l';

const MAX_MB = 90;          // au-delà, WhatsApp refuse ou le téléchargement prend trop de RAM
const MAX_BYTES = MAX_MB * 1024 * 1024;
const TIMEOUT_MS = 5 * 60 * 1000;
const TOKEN_TTL = 30 * 60 * 1000;
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';

// cookies.txt (format Netscape) placé à côté de index.js : donne accès aux sites qui demandent une connexion (YouTube...)
const COOKIES = process.env.COOKIES_FILE || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'cookies.txt');
const cookiesFlag = () => (fs.existsSync(COOKIES) ? { cookies: COOKIES } : {});

// liens en attente de choix : token court → { url, who, at }. Un lien reste utilisable 30 min (les deux boutons marchent).
const pending = new Map();
function remember(url, who) {
    const now = Date.now();
    for (const [k, v] of pending) if (now - v.at > TOKEN_TTL) pending.delete(k);
    const token = Math.random().toString(36).slice(2, 10);
    pending.set(token, { url, who, at: now });
    return token;
}

// lance yt-dlp avec un délai maximum
function run(url, flags) {
    let timer;
    const timeout = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('délai dépassé')), TIMEOUT_MS); });
    return Promise.race([ytdl(url, flags), timeout]).finally(() => clearTimeout(timer));
}

// yt-dlp regarde si le lien contient une vidéo (sans la télécharger)
async function hasVideo(url) {
    try {
        const info = await run(url, {
            dumpSingleJson: true, noWarnings: true, quiet: true, noPlaylist: true,
            jsRuntimes: 'node', remoteComponents: 'ejs:github', ...cookiesFlag(),
        });
        return !!info && Array.isArray(info.formats) && info.formats.some((x) => x.vcodec && x.vcodec !== 'none');
    } catch {
        return false;
    }
}

// premier lien http(s) trouvé dans un texte, sans la ponctuation collée à la fin
function findUrl(text = '') {
    const m = String(text).match(/https?:\/\/[^\s<>"']+/i);
    return m ? m[0].replace(/[),.;!?]+$/, '') : null;
}

const decode = (s) => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');

// lit les balises de la page : vidéo et image principales
async function pageMedia(url) {
    const r = await fetch(url, { redirect: 'follow', headers: { 'user-agent': UA, 'accept-language': 'en,fr;q=0.8' }, signal: AbortSignal.timeout(20000) });
    if (!r.ok) throw new Error(`page inaccessible (HTTP ${r.status})`);
    const html = await r.text();
    const meta = (prop) => {
        const tag = html.match(new RegExp(`<meta[^>]+(?:property|name)=["']${prop}["'][^>]*>`, 'i'))?.[0];
        const c = tag?.match(/content=["']([^"']+)["']/i);
        return c ? decode(c[1]) : null;
    };
    // Pinterest : la vidéo n'est pas dans og:video mais dans le JSON de la page (fichiers .mp4 pinimg)
    const pinVideo = html.replace(/\\\//g, '/').match(/https:\/\/v\d*\.pinimg\.com\/videos\/[^"'\s<>\\]+?\.mp4/i)?.[0];
    const og = meta('og:image:secure_url') || meta('og:image') || null;
    // TikTok photo : toutes les diapositives sont dans le JSON de la page
    const clean = html.replace(/\\\//g, '/').replace(/\\u002F/gi, '/');
    const tt = [...clean.matchAll(/https:\/\/[^"'\s<>]+?(?:tiktokcdn|byteimg)[^"'\s<>]*?\.(?:jpeg|jpg|webp|png)[^"'\s<>]*/gi)]
        .map((m) => m[0]).filter((u) => !/avt|avatar|music/i.test(u));
    const images = [...new Set([og, ...tt].filter(Boolean))].slice(0, 10);
    return {
        video: meta('og:video:secure_url') || meta('og:video:url') || meta('og:video') || pinVideo || null,
        image: og,
        images,
    };
}

// télécharge un fichier distant dans dir, refuse si trop gros
async function download(src, dir, name) {
    const r = await fetch(src, { redirect: 'follow', headers: { 'user-agent': UA }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!r.ok) throw new Error(`téléchargement refusé (HTTP ${r.status})`);
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length > MAX_BYTES) throw new Error(`fichier trop lourd (> ${MAX_MB} Mo)`);
    const full = path.join(dir, name);
    fs.writeFileSync(full, buf);
    return full;
}

const extOf = (u, fallback) => {
    const e = (path.extname(new URL(u).pathname) || '').slice(1).toLowerCase();
    return /^[a-z0-9]{2,4}$/.test(e) ? e : fallback;
};

// ─── GitHub ────────────────────────────────────────────────────────────────
// github.com/owner/repo (ou /tree/branche) → zip de la branche
function githubRepo(url) {
    const u = new URL(url);
    if (!/(^|\.)github\.com$/i.test(u.hostname)) return null;
    const [owner, repoRaw, kw, branch] = u.pathname.split('/').filter(Boolean);
    if (!owner || !repoRaw) return null;
    return { owner, repo: repoRaw.replace(/\.git$/, ''), branch: kw === 'tree' ? branch : null };
}

async function githubZip(info, dir) {
    let branch = info.branch;
    if (!branch) {
        const r = await fetch(`https://api.github.com/repos/${info.owner}/${info.repo}`, { headers: { 'user-agent': UA, accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(20000) });
        if (!r.ok) throw new Error(r.status === 404 ? 'repo introuvable ou privé' : `GitHub inaccessible (HTTP ${r.status})`);
        branch = (await r.json()).default_branch || 'main';
    }
    const src = `https://github.com/${info.owner}/${info.repo}/archive/refs/heads/${branch}.zip`;
    return download(src, dir, `${info.repo}-${branch.replace(/[^\w.-]/g, '_')}.zip`);
}

// ─── MediaFire ─────────────────────────────────────────────────────────────
function isMediafire(url) {
    try { return /(^|\.)mediafire\.com$/i.test(new URL(url).hostname); } catch { return false; }
}

// la page MediaFire contient le vrai lien de téléchargement (bouton « downloadButton »)
async function mediafireFile(url, dir) {
    const r = await fetch(url, { redirect: 'follow', headers: { 'user-agent': UA }, signal: AbortSignal.timeout(20000) });
    if (!r.ok) throw new Error(`MediaFire inaccessible (HTTP ${r.status})`);
    const html = await r.text();
    const tag = html.match(/<a[^>]+id=["']downloadButton["'][^>]*>/i)?.[0];
    const href = tag?.match(/href=["']([^"']+)["']/i)?.[1];
    const link = href && /^https?:\/\//.test(href) ? decode(href) : html.match(/https?:\/\/download[^"'\s<>]+mediafire\.com\/[^"'\s<>]+/i)?.[0];
    if (!link) throw new Error('lien de téléchargement MediaFire introuvable');
    const name = decodeURIComponent(path.basename(new URL(link).pathname)) || 'mediafire-file';
    return download(link, dir, name.replace(/[\\/]/g, '_'));
}

// ─── Envoi ─────────────────────────────────────────────────────────────────
const DOC_MIME = { zip: 'application/zip', apk: 'application/vnd.android.package-archive', js: 'application/javascript', pdf: 'application/pdf' };

// envoie un fichier selon son type
async function sendFile(client, chat, quoted, file) {
    const buffer = fs.readFileSync(file);
    const ext = path.extname(file).slice(1).toLowerCase();
    const caption = '> *𝙼𝚒𝚗𝚒-𝚊𝚔𝚊𝚗𝚎 _Ⓐ_*';
    if (['jpg', 'jpeg', 'png', 'webp'].includes(ext)) {
        await client.sendMessage(chat, { image: buffer, caption }, { quoted });
    } else if (['mp4', 'mkv', 'webm', 'mov'].includes(ext)) {
        await client.sendMessage(chat, { video: buffer, caption, mimetype: ext === 'mp4' ? 'video/mp4' : `video/${ext}`, nativeFlow: [{ text: 'VOIR LA CHAÎNE 🍁', url: CHANNEL_URL }] }, { quoted });
    } else if (['mp3', 'm4a', 'opus', 'ogg', 'wav', 'aac'].includes(ext)) {
        const mime = { mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac' }[ext] || `audio/${ext}`;
        await client.sendMessage(chat, { audio: buffer, mimetype: mime }, { quoted });
    } else {
        await client.sendMessage(chat, { document: buffer, fileName: path.basename(file), mimetype: DOC_MIME[ext] || 'application/octet-stream', caption }, { quoted });
    }
}

// envoie plusieurs photos : 1 à 2 une par une, plus de 2 en carrousel
async function sendPhotos(client, chat, quoted, files) {
    if (files.length <= 2) {
        for (const file of files) await sendFile(client, chat, quoted, file);
        return;
    }
    await client.sendMessage(chat, {
        text: '> *𝙼𝚒𝚗𝚒-𝚊𝚔𝚊𝚗𝚎 _Ⓐ_*',
        linkPreview: null,          // évite le bouton de chaîne ajouté automatiquement
        cards: files.map((file) => ({ image: fs.readFileSync(file), caption: '', footer: 'mini-akane' })),
    }, { quoted });
}

// télécharge les photos d'une page (sans demander de choix)
async function downloadPhotosAndSend(client, chat, quoted, urls) {
    const say = (text) => client.sendMessage(chat, { text }, { quoted });
    await client.sendMessage(chat, { react: { text: '⏳', key: quoted.key } });
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dl-'));
    try {
        const files = [];
        for (const [i, u] of urls.entries()) {
            try { files.push(await download(u, dir, `photo-${i + 1}.${extOf(u, 'jpg')}`)); } catch (e) { console.error('[DL] photo :', e.message); }
        }
        if (!files.length) throw new Error('photos introuvables');
        await sendPhotos(client, chat, quoted, files);
        await client.sendMessage(chat, { react: { text: '✅', key: quoted.key } });
    } catch (e) {
        console.error('[DL]:', e.message);
        await say(`> *Échec du téléchargement : ${e.message}*`);
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
}

// télécharge un lien YouTube/TikTok/... et l'envoie. mode : 'video' (meilleure qualité) ou 'audio' (meilleur son)
async function downloadAndSend(client, chat, quoted, url, mode) {
    const say = (text) => client.sendMessage(chat, { text }, { quoted });
    await client.sendMessage(chat, { react: { text: '⏳', key: quoted.key } });
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dl-'));
    try {
        let file = null;
        let ytErr = null;
        try {
            // 720p max, 30 images/s max : les 1080p/4K et 60 fps lagguent sur WhatsApp
            const video = FFMPEG
                ? 'bv*[height<=720][fps<=30]+ba/bv*[height<=720]+ba/b[height<=720]/b'  // image + son assemblés par ffmpeg
                : 'b[height<=720][ext=mp4]/b[height<=720]/b';                          // sans ffmpeg : fichier unique
            await run(url, {
                noPlaylist: true,
                noWarnings: true,
                quiet: true,
                format: mode === 'audio' ? 'ba[ext=m4a]/ba/b' : video,
                // H.264 + AAC : lecture fluide sur WhatsApp (VP9/AV1 lagguent sur beaucoup de téléphones)
                ...(mode !== 'audio' ? { formatSort: 'res:720,vcodec:h264,acodec:aac' } : {}),
                ...(FFMPEG && mode !== 'audio' ? { mergeOutputFormat: 'mp4', ffmpegLocation: FFMPEG } : {}),
                concurrentFragments: 4,
                // YouTube demande un petit script JS pour lire les formats
                jsRuntimes: 'node',
                remoteComponents: 'ejs:github',
                output: path.join(dir, 'media.%(ext)s'),
                ...cookiesFlag(),
            });
            file = fs.readdirSync(dir).map((f) => path.join(dir, f))[0] || null;
            if (file && fs.statSync(file).size > MAX_BYTES) throw new Error(`fichier trop lourd (> ${MAX_MB} Mo)`);
        } catch (e) {
            ytErr = e;
        }

        // yt-dlp n'a rien trouvé (photo, page sans vidéo...) : on lit la page
        if (!file) {
            const media = await pageMedia(url).catch((e) => { throw ytErr || e; });
            if (media.video) {
                file = await download(media.video, dir, `media.${extOf(media.video, 'mp4')}`);
            } else if (media.image) {
                file = await download(media.image, dir, `media.${extOf(media.image, 'jpg')}`);
            } else {
                throw ytErr || new Error('aucun média trouvé sur cette page');
            }
        }

        await sendFile(client, chat, quoted, file);
        await client.sendMessage(chat, { react: { text: '✅', key: quoted.key } });
    } catch (e) {
        console.error('[DL]:', e.message);
        await say(`> *Échec du téléchargement : ${e.message}*`);
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
}

// télécharge un repo GitHub (zip) ou un fichier MediaFire et l'envoie
async function downloadFileAndSend(client, chat, quoted, url) {
    const say = (text) => client.sendMessage(chat, { text }, { quoted });
    await client.sendMessage(chat, { react: { text: '⏳', key: quoted.key } });
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dl-'));
    try {
        const gh = githubRepo(url);
        const file = gh ? await githubZip(gh, dir) : await mediafireFile(url, dir);
        await sendFile(client, chat, quoted, file);
        await client.sendMessage(chat, { react: { text: '✅', key: quoted.key } });
    } catch (e) {
        console.error('[DL]:', e.message);
        await say(`> *Échec du téléchargement : ${e.message}*`);
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
}

// identifiant du bouton cliqué (plusieurs formats possibles selon WhatsApp)
function buttonId(message) {
    const m = message.message || {};
    const id = m.buttonsResponseMessage?.selectedButtonId || m.templateButtonReplyMessage?.selectedId || m.listResponseMessage?.singleSelectReply?.selectedRowId;
    if (id) return id;
    const pj = m.interactiveResponseMessage?.nativeFlowResponseMessage?.paramsJson;
    if (pj) { try { return JSON.parse(pj).id || null; } catch { return null; } }
    return null;
}

export default {
    name: 'dl',
    version: '2.3.0',
    description: 'Télécharge vidéo, audio, photo, repo GitHub (zip) ou fichier MediaFire',
    commands: ['dl'],
    category: 'media',

    // reçoit le clic sur un bouton 🎬 / 🎵 (le lien reste valable 30 min, on peut choisir les deux)
    async onMessage(client, message) {
        const id = buttonId(message);
        if (!id || !id.startsWith('dl:')) return;
        const [, mode, token] = id.split(':');
        const item = pending.get(token);
        if (!item || Date.now() - item.at > TOKEN_TTL) return;
        const who = message.key.participant || message.key.remoteJid;
        if (who !== item.who) return;              // seul celui qui a demandé peut choisir
        const chat = message.key.remoteJid;
        await downloadAndSend(client, chat, message, item.url, mode === 'a' ? 'audio' : 'video');
    },

    async handler(client, message, args) {
        const chat = message.key.remoteJid;
        const say = (text) => client.sendMessage(chat, { text }, { quoted: message });

        // lien : dans la commande, sinon dans le message auquel on répond (le texte autour est ignoré)
        const quoted = message.message?.extendedTextMessage?.contextInfo?.quotedMessage;
        const quotedText = quoted && (quoted.conversation || quoted.extendedTextMessage?.text || quoted.imageMessage?.caption || quoted.videoMessage?.caption || '');
        const url = findUrl(args.join(' ')) || findUrl(quotedText);

        if (!url) return say('> *Utilisation : dl https://... (ou réponds à un message contenant un lien)*');

        if (githubRepo(url) || isMediafire(url)) return downloadFileAndSend(client, chat, message, url);

        // page avec photos mais sans vidéo : téléchargement direct, sans bouton
        if (!(await hasVideo(url))) {
            const probe = await pageMedia(url).catch(() => null);
            if (probe && !probe.video && probe.images?.length) return downloadPhotosAndSend(client, chat, message, probe.images);
            if (!probe?.video) return say('> *Échec du téléchargement : aucun média trouvé sur cette page.*');
        }

        const who = message.key.participant || message.key.remoteJid;
        const token = remember(url, who);
        await client.sendMessage(chat, {
            text: '> *Choisis ce que tu veux télécharger*',
            footer: 'mini-akane',
            nativeFlow: [
                { text: '🎬 Vidéo', id: `dl:v:${token}` },
                { text: '🎵 Audio', id: `dl:a:${token}` },
            ],
        }, { quoted: message });
    }
};
