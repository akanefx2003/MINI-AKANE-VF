// plugins/dl.js
// {prefix}dl <link> or reply to a message containing a link
// - YouTube, TikTok, Instagram, Telegram, Pinterest... → 🎬 Video / 🎵 Audio buttons (best quality)
// - public GitHub repo → zip
// - MediaFire link → file (apk, zip, js...)
import ytdl from 'youtube-dl-exec';   // installs yt-dlp automatically with the package
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';

// ffmpeg: merges the best video (picture + sound). Without it, a lower quality is used.
let FFMPEG = null;
try { FFMPEG = (await import('ffmpeg-static')).default || null; } catch {}

const CAPTION = '> *𝙼𝚒𝚗𝚒-𝚊𝚔𝚊𝚗𝚎 _Ⓐ_*';
const MAX_MB = 90;          // above this, WhatsApp refuses it or the download uses too much RAM
const MAX_BYTES = MAX_MB * 1024 * 1024;
const TIMEOUT_MS = 5 * 60 * 1000;
const TOKEN_TTL = 30 * 60 * 1000;
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';

// cookies.txt (Netscape format) next to index.js: access to sites that require a login (YouTube...)
const COOKIES = process.env.COOKIES_FILE || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'cookies.txt');
const cookiesFlag = () => (fs.existsSync(COOKIES) ? { cookies: COOKIES } : {});

// links waiting for a choice: short token → { url, who, at }. A link stays usable for 30 min (both buttons work).
const pending = new Map();
function remember(url, who) {
    const now = Date.now();
    for (const [k, v] of pending) if (now - v.at > TOKEN_TTL) pending.delete(k);
    const token = Math.random().toString(36).slice(2, 10);
    pending.set(token, { url, who, at: now });
    return token;
}

// runs yt-dlp with a maximum delay
function run(url, flags) {
    let timer;
    const timeout = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('timed out')), TIMEOUT_MS); });
    return Promise.race([ytdl(url, flags), timeout]).finally(() => clearTimeout(timer));
}

// yt-dlp checks whether the link contains a video (without downloading it)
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

// first http(s) link found in a text, without trailing punctuation
function findUrl(text = '') {
    const m = String(text).match(/https?:\/\/[^\s<>"']+/i);
    return m ? m[0].replace(/[),.;!?]+$/, '') : null;
}

const decode = (s) => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');

// reads the page tags: main video and image
async function pageMedia(url) {
    const r = await fetch(url, { redirect: 'follow', headers: { 'user-agent': UA, 'accept-language': 'en,fr;q=0.8' }, signal: AbortSignal.timeout(20000) });
    if (!r.ok) throw new Error(`page unreachable (HTTP ${r.status})`);
    const html = await r.text();
    const meta = (prop) => {
        const tag = html.match(new RegExp(`<meta[^>]+(?:property|name)=["']${prop}["'][^>]*>`, 'i'))?.[0];
        const c = tag?.match(/content=["']([^"']+)["']/i);
        return c ? decode(c[1]) : null;
    };
    // Pinterest: the video is not in og:video but in the page JSON (pinimg .mp4 files)
    const pinVideo = html.replace(/\\\//g, '/').match(/https:\/\/v\d*\.pinimg\.com\/videos\/[^"'\s<>\\]+?\.mp4/i)?.[0];
    const og = meta('og:image:secure_url') || meta('og:image') || null;
    // TikTok photo: all the slides are in the page JSON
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

// downloads a remote file into dir, rejects it if too big
async function download(src, dir, name) {
    const r = await fetch(src, { redirect: 'follow', headers: { 'user-agent': UA }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (!r.ok) throw new Error(`download refused (HTTP ${r.status})`);
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length > MAX_BYTES) throw new Error(`file too large (> ${MAX_MB} MB)`);
    const full = path.join(dir, name);
    fs.writeFileSync(full, buf);
    return full;
}

const extOf = (u, fallback) => {
    const e = (path.extname(new URL(u).pathname) || '').slice(1).toLowerCase();
    return /^[a-z0-9]{2,4}$/.test(e) ? e : fallback;
};

// ─── GitHub ────────────────────────────────────────────────────────────────
// github.com/owner/repo (or /tree/branch) → zip of the branch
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
        if (!r.ok) throw new Error(r.status === 404 ? 'repo not found or private' : `GitHub unreachable (HTTP ${r.status})`);
        branch = (await r.json()).default_branch || 'main';
    }
    const src = `https://github.com/${info.owner}/${info.repo}/archive/refs/heads/${branch}.zip`;
    return download(src, dir, `${info.repo}-${branch.replace(/[^\w.-]/g, '_')}.zip`);
}

// ─── MediaFire ─────────────────────────────────────────────────────────────
function isMediafire(url) {
    try { return /(^|\.)mediafire\.com$/i.test(new URL(url).hostname); } catch { return false; }
}

// the MediaFire page contains the real download link ("downloadButton")
async function mediafireFile(url, dir) {
    const r = await fetch(url, { redirect: 'follow', headers: { 'user-agent': UA }, signal: AbortSignal.timeout(20000) });
    if (!r.ok) throw new Error(`MediaFire unreachable (HTTP ${r.status})`);
    const html = await r.text();
    const tag = html.match(/<a[^>]+id=["']downloadButton["'][^>]*>/i)?.[0];
    const href = tag?.match(/href=["']([^"']+)["']/i)?.[1];
    const link = href && /^https?:\/\//.test(href) ? decode(href) : html.match(/https?:\/\/download[^"'\s<>]+mediafire\.com\/[^"'\s<>]+/i)?.[0];
    if (!link) throw new Error('MediaFire download link not found');
    const name = decodeURIComponent(path.basename(new URL(link).pathname)) || 'mediafire-file';
    return download(link, dir, name.replace(/[\\/]/g, '_'));
}

// ─── Sending ───────────────────────────────────────────────────────────────
const DOC_MIME = { zip: 'application/zip', apk: 'application/vnd.android.package-archive', js: 'application/javascript', pdf: 'application/pdf' };

// sends a file according to its type
async function sendFile(client, chat, quoted, file) {
    const buffer = fs.readFileSync(file);
    const ext = path.extname(file).slice(1).toLowerCase();
    const caption = CAPTION;
    if (['jpg', 'jpeg', 'png', 'webp'].includes(ext)) {
        await client.sendMessage(chat, { image: buffer, caption }, { quoted });
    } else if (['mp4', 'mkv', 'webm', 'mov'].includes(ext)) {
        await client.sendMessage(chat, { video: buffer, caption, mimetype: ext === 'mp4' ? 'video/mp4' : `video/${ext}` }, { quoted });
    } else if (['mp3', 'm4a', 'opus', 'ogg', 'wav', 'aac'].includes(ext)) {
        const mime = { mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac' }[ext] || `audio/${ext}`;
        await client.sendMessage(chat, { audio: buffer, mimetype: mime }, { quoted });
    } else {
        await client.sendMessage(chat, { document: buffer, fileName: path.basename(file), mimetype: DOC_MIME[ext] || 'application/octet-stream', caption }, { quoted });
    }
}

// sends several photos: 1 or 2 one by one, more than 2 as a carousel
async function sendPhotos(client, chat, quoted, files) {
    if (files.length <= 2) {
        for (const file of files) await sendFile(client, chat, quoted, file);
        return;
    }
    await client.sendMessage(chat, {
        text: CAPTION,
        linkPreview: null,          // avoids the channel button added automatically
        cards: files.map((file) => ({ image: fs.readFileSync(file), caption: '', footer: 'mini-akane' })),
    }, { quoted });
}

// downloads the photos of a page (without asking for a choice)
async function downloadPhotosAndSend(client, chat, quoted, urls) {
    const say = (text) => client.sendMessage(chat, { text }, { quoted });
    await client.sendMessage(chat, { react: { text: '⏳', key: quoted.key } });
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dl-'));
    try {
        const files = [];
        for (const [i, u] of urls.entries()) {
            try { files.push(await download(u, dir, `photo-${i + 1}.${extOf(u, 'jpg')}`)); } catch (e) { console.error('[DL] photo:', e.message); }
        }
        if (!files.length) throw new Error('photos not found');
        await sendPhotos(client, chat, quoted, files);
        await client.sendMessage(chat, { react: { text: '✅', key: quoted.key } });
    } catch (e) {
        console.error('[DL]:', e.message);
        await say(`> *Download failed: ${e.message}*`);
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
}

// downloads a YouTube/TikTok/... link and sends it. mode: 'video' (best quality) or 'audio' (best sound)
async function downloadAndSend(client, chat, quoted, url, mode) {
    const say = (text) => client.sendMessage(chat, { text }, { quoted });
    await client.sendMessage(chat, { react: { text: '⏳', key: quoted.key } });
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dl-'));
    try {
        let file = null;
        let ytErr = null;
        try {
            const video = FFMPEG
                ? 'bv*[ext=mp4]+ba[ext=m4a]/bv*+ba/b'          // best picture + best sound, merged by ffmpeg
                : 'b[height<=720][ext=mp4]/b[height<=720]/b';  // without ffmpeg: single file, 720p max
            await run(url, {
                noPlaylist: true,
                noWarnings: true,
                quiet: true,
                format: mode === 'audio' ? 'ba[ext=m4a]/ba/b' : video,
                ...(FFMPEG && mode !== 'audio' ? { mergeOutputFormat: 'mp4', ffmpegLocation: FFMPEG } : {}),
                concurrentFragments: 4,
                // YouTube needs a small JS script to read the formats
                jsRuntimes: 'node',
                remoteComponents: 'ejs:github',
                output: path.join(dir, 'media.%(ext)s'),
                ...cookiesFlag(),
            });
            file = fs.readdirSync(dir).map((f) => path.join(dir, f))[0] || null;
            if (file && fs.statSync(file).size > MAX_BYTES) throw new Error(`file too large (> ${MAX_MB} MB)`);
        } catch (e) {
            ytErr = e;
        }

        // yt-dlp found nothing (photo, page without video...): read the page
        if (!file) {
            const media = await pageMedia(url).catch((e) => { throw ytErr || e; });
            if (media.video) {
                file = await download(media.video, dir, `media.${extOf(media.video, 'mp4')}`);
            } else if (media.image) {
                file = await download(media.image, dir, `media.${extOf(media.image, 'jpg')}`);
            } else {
                throw ytErr || new Error('no media found on this page');
            }
        }

        await sendFile(client, chat, quoted, file);
        await client.sendMessage(chat, { react: { text: '✅', key: quoted.key } });
    } catch (e) {
        console.error('[DL]:', e.message);
        await say(`> *Download failed: ${e.message}*`);
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
}

// downloads a GitHub repo (zip) or a MediaFire file and sends it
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
        await say(`> *Download failed: ${e.message}*`);
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
}

// id of the clicked button (several formats possible depending on WhatsApp)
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
    description: 'Downloads video, audio, photo, GitHub repo (zip) or MediaFire file',
    commands: ['dl'],
    category: 'media',

    // receives the click on a 🎬 / 🎵 button (the link stays valid 30 min, both can be chosen)
    async onMessage(client, message) {
        const id = buttonId(message);
        if (!id || !id.startsWith('dl:')) return;
        const [, mode, token] = id.split(':');
        const item = pending.get(token);
        if (!item || Date.now() - item.at > TOKEN_TTL) return;
        const who = message.key.participant || message.key.remoteJid;
        if (who !== item.who) return;              // only the person who asked can choose
        const chat = message.key.remoteJid;
        await downloadAndSend(client, chat, message, item.url, mode === 'a' ? 'audio' : 'video');
    },

    async handler(client, message, args) {
        const chat = message.key.remoteJid;
        const say = (text) => client.sendMessage(chat, { text }, { quoted: message });

        // link: in the command, otherwise in the replied message (surrounding text is ignored)
        const quoted = message.message?.extendedTextMessage?.contextInfo?.quotedMessage;
        const quotedText = quoted && (quoted.conversation || quoted.extendedTextMessage?.text || quoted.imageMessage?.caption || quoted.videoMessage?.caption || '');
        const url = findUrl(args.join(' ')) || findUrl(quotedText);

        if (!url) return say('> *Usage: dl https://... (or reply to a message containing a link)*');

        if (githubRepo(url) || isMediafire(url)) return downloadFileAndSend(client, chat, message, url);

        // page with photos but no video: direct download, no button
        if (!(await hasVideo(url))) {
            const probe = await pageMedia(url).catch(() => null);
            if (probe && !probe.video && probe.images?.length) return downloadPhotosAndSend(client, chat, message, probe.images);
            if (!probe?.video) return say('> *Download failed: no media found on this page.*');
        }

        const who = message.key.participant || message.key.remoteJid;
        const token = remember(url, who);
        await client.sendMessage(chat, {
            text: '> *Choose what you want to download*',
            footer: 'mini-akane',
            nativeFlow: [
                { text: '🎬 Video', id: `dl:v:${token}` },
                { text: '🎵 Audio', id: `dl:a:${token}` },
            ],
        }, { quoted: message });
    }
};
