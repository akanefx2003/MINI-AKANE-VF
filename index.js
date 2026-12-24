// mini-akane — bot WhatsApp à plugins (Baileys itsliaaa)
// Usage : node index.js   (OWNER_NUMBER=242xxxxxxxxx pour le pairing code)

import { makeWASocket, useMultiFileAuthState, fetchLatestBaileysVersion, DisconnectReason, Browsers, prepareWAMessageMedia } from '@itsliaaa/baileys';
import pino from 'pino';
import fs from 'fs';
import path from 'path';
import readline from 'readline';
import http from 'http';
import axios from 'axios';
import os from 'os';
import { fileURLToPath, pathToFileURL } from 'url';
import { exportDeployScript } from './export.js';
import anticall from './lib/anticall.js';

const __dirname   = path.dirname(fileURLToPath(import.meta.url));
const BASE_DIR    = process.env.INSTANCE_DIR ? path.resolve(process.env.INSTANCE_DIR) : __dirname; // dossier de données (un par numéro sur le site de déploiement)
const PLUGINS_DIR = path.join(__dirname, 'plugins');
const DB_DIR      = path.join(BASE_DIR, 'database');
const CONFIG_FILE = path.join(DB_DIR, 'config.json');
const MENU_IMAGE  = 'https://tinyurl.com/2bckn3d9';
// Vidéo du menu (MP4, lue sans son). Autre vidéo : "menuVideo": "https://..." dans config.json ; retour à la photo du thème : "menuVideo": false
const MENU_VIDEO  = 'https://cdn.crysnovax.link/files/1797901890620-f66aa90f-a21d-43f8-bf59-b041edd0a189.mp4';
const BOT_NAME    = 'mini-akane';
const VERSION     = '1.0.0';
const DEV         = 'akane x light';
const PAIR_CODE   = 'AKANEMD9';
const DEFAULT_LANG = 'en';   // 'fr' ou 'en' ("lang" dans config.json est prioritaire)
const CHANNEL_URL = 'https://whatsapp.com/channel/0029VbE3PI53WHTgnzuQ4Z2l';

fs.mkdirSync(PLUGINS_DIR, { recursive: true });
fs.mkdirSync(DB_DIR, { recursive: true });

// ─── Config ─────────────────────────────────────────────────────────────────
let _cfg = null;
function loadConfig() {
    if (_cfg) return _cfg;
    try { _cfg = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf-8')); } catch {
        _cfg = { prefix: '.', publicMode: false, sudoList: [], reaction: '🌹' };
        saveConfig(_cfg);
    }
    return _cfg;
}
// Prefix chosen on the website (applied when it changes, so that setprefix still works)
function applySitePrefix() {
    const p = process.env.BOT_PREFIX;
    if (!p) return;
    const c = loadConfig();
    if (c.sitePrefix !== p) { c.prefix = p; c.sitePrefix = p; saveConfig(c); }
}
function saveConfig(c) {
    _cfg = c;
    try { fs.writeFileSync(CONFIG_FILE, JSON.stringify(c, null, 2)); } catch {}
}

// ─── Langue ─────────────────────────────────────────────────────────────────
const isEn = (cfg = loadConfig()) => (cfg.lang || DEFAULT_LANG) === 'en';
const tr = (fr, en) => (isEn() ? en : fr);
const chanBtn = () => tr('VOIR LA CHAÎNE 🍁', 'VIEW CHANNEL 🍁');

// ─── Style du cadre (thèmes) ────────────────────────────────────────────────
// Choisi depuis le site de déploiement (config.json : theme, botName, lang).
// Les plugins appellent box('│ *titre*', '│', '│ *ligne*') : on convertit selon le thème.
const FOOT = '> *𝙼𝚒𝚗𝚒-𝚊𝚔𝚊𝚗𝚎 _⚉_*';
// Les thèmes sont dans bot/themes.json : un thème = un perso (photo dans bot/themes/ ou lien https).
const THEMES_FILE = path.join(__dirname, 'themes.json');
const THEMES_DIR = path.join(__dirname, 'themes');
const DEFAULT_THEME = 'jinwoo';
const FALLBACK_THEME = { key: DEFAULT_THEME, head: '┠─ {t}', item: '┣ ⌬ {t}', end: '╰────────────⊷', image: 'jinwoo.jpg' };
const wrap = (tpl) => (t) => `*${String(tpl).replace('{t}', t)}*`;
function buildThemes() {
    let list = [];
    try { list = JSON.parse(fs.readFileSync(THEMES_FILE, 'utf-8')).themes || []; } catch (e) { console.error('themes.json illisible :', e.message); }
    list = list.filter((t) => t?.key && t.head && t.item && t.end);
    if (!list.length) list = [FALLBACK_THEME];
    const out = {};
    for (const t of list) out[t.key] = { head: wrap(t.head), item: wrap(t.item), end: `*${t.end}*`, image: typeof t.image === 'string' ? t.image : null, _media: undefined };
    out._default = list[0].key;
    return out;
}
const THEMES = buildThemes();
// Photo du perso prête pour Baileys : lien https => { url }, fichier de bot/themes/ => Buffer (lu une seule fois).
function themeMedia(th) {
    if (process.env.BOT_THEME_IMAGE) return { url: process.env.BOT_THEME_IMAGE }; // theme from the website
    if (!th?.image) return null;
    if (th._media !== undefined) return th._media;
    try {
        if (/^https?:\/\//.test(th.image)) th._media = { url: th.image };
        else th._media = fs.readFileSync(path.join(THEMES_DIR, path.basename(th.image)));
    } catch (e) { console.error('photo du thème introuvable :', e.message); th._media = null; }
    return th._media;
}
const S = { chan: [] };
const themeOf = (cfg = loadConfig()) => THEMES[cfg.theme] && cfg.theme !== '_default' ? THEMES[cfg.theme] : THEMES[THEMES._default];
const currentTheme = () => themeOf();
const menuImage = (cfg = loadConfig()) => themeMedia(themeOf(cfg)) || { url: MENU_IMAGE };
const menuVideo = (cfg = loadConfig()) => (cfg.menuVideo === false ? null : cfg.menuVideo || MENU_VIDEO);
const botName = () => BOT_NAME;                 // le nom du bot est fixe
const footer = () => FOOT;
function box(...lines) {
    const th = currentTheme();
    const clean = lines.map((l) => String(l).replace(/^│\s?/, '')).filter((l) => l.trim() !== '');
    const [head, ...rest] = clean;
    return [th.head(head.replace(/\*/g, '')), ...rest.map((l) => th.item(l.replace(/^\*|\*$/g, ''))), th.end, footer()].join('\n');
}

// ─── Plugins ────────────────────────────────────────────────────────────────
const plugins = new Map();
async function loadPlugins() {
    plugins.clear();
    for (const f of fs.readdirSync(PLUGINS_DIR).filter((f) => f.endsWith('.js'))) {
        try {
            const mod = await import(pathToFileURL(path.join(PLUGINS_DIR, f)).href + '?t=' + Date.now());
            const p = mod.default;
            if (!p?.name || !p?.commands || !p?.handler) throw new Error('doit exporter { name, commands, handler }');
            plugins.set(p.name, p);
        } catch (e) { console.error(`❌ plugin ${f} :`, e.message); }
    }
    console.log(`📦 ${plugins.size} plugin(s) chargé(s)`);
}
const resolve = (cmd) => [...plugins.values()].find((p) => p.commands.includes(cmd));

// ─── Utilitaires ────────────────────────────────────────────────────────────
function fmtUptime(s) {
    const h = String(Math.floor(s / 3600)).padStart(2, '0');
    const m = String(Math.floor((s % 3600) / 60)).padStart(2, '0');
    const sec = String(Math.floor(s % 60)).padStart(2, '0');
    return `${h}h:${m}min:${sec}s`;
}

const CORE_SETTINGS = ['ping', 'restart', 'private', 'public', 'runtime', 'liens', 'pair', 'unpair', 'setprefix'];

function buildMenu(cfg) {
    const th = themeOf(cfg);
    const fr = !isEn(cfg);
    const T = fr
        ? { sys: '🅂🅈🅂🅃🄴🄼🄴🅂', set: '🅂🄴🅃🅃🄸🄽🄶🅂', grp: '🄶🅁🄾🅄🄿🄴', med: '🄼🄴🄳🄸🄰' }
        : { sys: '🅂🅈🅂🅃🄴🄼🅂', set: '🅂🄴🅃🅃🄸🄽🄶🅂', grp: '🄶🅁🄾🅄🄿', med: '🄼🄴🄳🄸🄰' };
    const L = [];
    L.push(th.head(T.sys));
    L.push(th.item(`name : ${botName()}`));
    L.push(th.item(`version : ${VERSION}`));
    L.push(th.item(`dev : ${DEV}`));
    L.push(th.item(`runtime : ${fmtUptime(process.uptime())}`));
    L.push(th.item(`.${fr ? 'prefixe' : 'prefix'} : (${cfg.prefix})`));
    L.push(th.item(`.mode : ${cfg.publicMode ? 'public' : 'private'}`));

    L.push(th.head(T.set));
    CORE_SETTINGS.forEach((c) => L.push(th.item(c)));

    const cats = { groupe: T.grp, media: T.med };
    for (const [cat, title] of Object.entries(cats)) {
        const cmds = [...plugins.values()].filter((p) => p.category === cat && p.enabled !== false).flatMap((p) => p.commands);
        if (!cmds.length) continue;
        L.push(th.head(title));
        [...new Set(cmds)].forEach((c) => L.push(th.item(c)));
    }
    L.push(th.end);
    L.push('*𝙱𝚘𝚝-𝚕𝚒𝚗𝚔*');
    L.push(`*${CHANNEL_URL}*`);
    L.push(footer());
    return L.join('\n');
}

// ─── Menu : grande carte d'aperçu de lien (photo du perso en grand + petite icône) ───
// Désactivable avec "menuPreview": false dans database/config.json (retour à l'image + légende).
const PREVIEW_TTL = 20 * 60 * 1000;
const previewCache = new Map();   // thème + photo → { image, thumb, favicon, at }
async function menuPreview(client, cfg) {
    const media = menuImage(cfg);   // Buffer (fichier de bot/themes/) ou { url }
    // Forme de l'image du menu : 1 = carré (par défaut), 0.8 = portrait, 1.78 = large 16:9. Réglable : "menuImageRatio" dans database/config.json
    const ratio = Number(cfg.menuImageRatio) > 0 ? Number(cfg.menuImageRatio) : 1;
    const W = 1080, H = Math.round(W / ratio);
    const key = `${cfg.theme || ''}|${Buffer.isBuffer(media) ? 'fichier' : media.url}|${ratio}`;
    let c = previewCache.get(key);
    if (!c || Date.now() - c.at > PREVIEW_TTL) {
        const src = Buffer.isBuffer(media) ? media : Buffer.from((await axios.get(media.url, { responseType: 'arraybuffer', timeout: 15000 })).data);
        let big = null, thumb = null, favicon = null, w = 1280, h = 720;
        try {
            const sharp = (await import('sharp')).default;
            // recadrage sur la zone la plus marquante de la photo (le visage du perso), en grand
            big = await sharp(src).resize(W, H, { fit: 'cover', position: sharp.strategy.attention }).jpeg({ quality: 85 }).toBuffer();
            w = W; h = H;
            thumb = await sharp(big).resize({ width: 300 }).jpeg({ quality: 70 }).toBuffer();
            const ico = path.join(DB_DIR, `favicon-${String(cfg.theme || 'defaut').replace(/\W/g, '')}.png`);
            await sharp(src).resize(64, 64, { fit: 'cover', position: sharp.strategy.attention }).png().toFile(ico);
            favicon = ico;
        } catch (e) { console.error('menu aperçu (recadrage/miniature/icône) :', e.message); }
        const { imageMessage: image } = await prepareWAMessageMedia({ image: big || media }, { upload: client.waUploadToServer, mediaTypeOverride: 'thumbnail-link' });
        image.width = w; image.height = h;   // taille d'affichage de la grande miniature
        c = { image, thumb, favicon, at: Date.now() };
        previewCache.set(key, c);
    }
    const fr = !isEn(cfg);
    return {
        text: buildMenu(cfg),   // contient déjà le lien de la chaîne (CHANNEL_URL)
        linkPreview: {
            'matched-text': CHANNEL_URL,
            title: `${BOT_NAME} v${VERSION}`,
            description: fr ? 'Rejoins la chaîne WhatsApp' : 'Join the WhatsApp channel',
            previewType: 0,
            ...(c.thumb ? { jpegThumbnail: c.thumb } : {}),
            highQualityThumbnail: c.image,
            linkPreviewMetadata: { linkMediaDuration: 0, socialMediaPostType: 4 }   // 4 = SINGLE_IMAGE
        },
        ...(c.favicon ? { favicon: { url: c.favicon } } : {})
    };
}

// Cache des médias déjà envoyés aux serveurs WhatsApp (20 min, comme l'aperçu) : la vidéo n'est pas renvoyée à chaque .menu
function makeMediaCache(ttl = PREVIEW_TTL) {
    const store = new Map();
    return {
        get: (k) => { const e = store.get(k); if (e && Date.now() - e.at < ttl) return e.value; store.delete(k); return undefined; },
        set: (k, value) => { store.set(k, { value, at: Date.now() }); },
        del: (k) => { store.delete(k); },
        flushAll: () => store.clear(),
    };
}

// ─── Commandes intégrées ────────────────────────────────────────────────────
async function core(client, message, cmd, cfg, args = [], { sid = 'main', isOwner = false, sender = '' } = {}) {
    const jid = message.key.remoteJid;
    const q = { quoted: message };
    switch (cmd) {
        case 'menu':
            if (menuVideo(cfg)) {   // vraie vidéo (avec son) + menu en légende
                const content = { video: { url: menuVideo(cfg) }, mimetype: 'video/mp4', gifPlayback: true, caption: buildMenu(cfg) };   // démarre seule, en boucle, sans son
                const withBtn = cfg.menuButton !== false;
                try { return await client.sendMessage(jid, { ...content, ...(withBtn ? { footer: BOT_NAME, nativeFlow: [{ text: chanBtn(), url: CHANNEL_URL }] } : {}) }, q); }
                catch (e) { console.error('menu vidéo :', e.message); }   // repli : photo du thème
            }
            if (cfg.menuPreview !== false) {
                try { return await client.sendMessage(jid, await menuPreview(client, cfg), q); }
                catch (e) { console.error('menu aperçu :', e.message); }   // repli : image + légende comme avant
            }
            try {
                const withBtn = cfg.menuButton !== false;
                return await client.sendMessage(jid, {
                    image: menuImage(cfg),
                    caption: buildMenu(cfg),
                    ...(withBtn ? { footer: BOT_NAME, nativeFlow: [{ text: chanBtn(), url: CHANNEL_URL }] } : {})
                }, q);
            } catch (e) {
                console.error('menu bouton :', e.message);
                try { return await client.sendMessage(jid, { image: menuImage(cfg), caption: buildMenu(cfg) }, q); }
                catch (e2) { console.error('menu image :', e2.message); return client.sendMessage(jid, { text: buildMenu(cfg) }, q); }
            }
        case 'ping': {
            const t = Date.now();
            await client.sendMessage(jid, { react: { text: '🏓', key: message.key } });
            const ms = Date.now() - t;
            const clamp = (n) => Math.max(1, Math.min(100, Math.round(n)));
            const total = os.totalmem(), used = total - os.freemem();
            const rss = process.memoryUsage().rss;
            const cpu = (os.loadavg()[0] / (os.cpus().length || 1)) * 100;
            const up = process.uptime();
            const votes = [
                { name: `⚡ ${tr('Vitesse', 'Speed')} : ${ms}ms`, voteCount: clamp(100 - Math.min(ms, 1000) / 10) },
                { name: `🧠 ${tr('RAM système', 'System RAM')} : ${(used / 1048576).toFixed(0)}/${(total / 1048576).toFixed(0)} ${tr('Mo', 'MB')}`, voteCount: clamp((used / total) * 100) },
                { name: `📦 ${tr('RAM du bot', 'Bot RAM')} : ${(rss / 1048576).toFixed(0)} ${tr('Mo', 'MB')}`, voteCount: clamp((rss / total) * 100) },
                { name: `🔥 CPU : ${cpu.toFixed(0)}%`, voteCount: clamp(cpu) },
                { name: `⏱️ Runtime : ${fmtUptime(up)}`, voteCount: clamp((up / 86400) * 100) },
            ];
            try {
                return await client.sendMessage(jid, { pollResult: { name: '🏓 mini-akane • PING', votes, pollType: 0 } }, q);
            } catch (e) {
                console.error('pollResult :', e.message);
                return client.sendMessage(jid, { text: box('🅿🅾🅽🅶', ...votes.map((v) => `${v.name} (${v.voteCount}%)`)) }, q);
            }
        }
        case 'liens':
            try {
                return await client.sendMessage(jid, {
                    disclaimerText: botName(),
                    headerText: tr('## Liens utiles', '## Useful links'),
                    contentText: '---',
                    links: [{ text: tr('1. Chaîne mini-akane', '1. mini-akane channel'), title: tr('Rejoins la chaîne WhatsApp', 'Join the WhatsApp channel'), url: CHANNEL_URL }],
                    footerText: '---'
                }, q);
            } catch (e) {
                console.error('liens :', e.message);
                return client.sendMessage(jid, { text: box(tr('🅻🅸🅴🅽🆂', '🅻🅸🅽🅺🆂'), `${tr('chaîne', 'channel')} : ${CHANNEL_URL}`) }, q);
            }
        case 'pair': {
            if (sid !== 'main') return client.sendMessage(jid, { text: box('🅿🅰🅸🆁', tr('pair se tape sur le bot principal', 'pair must be typed on the main bot')) }, q);
            const num = (args[0] || '').replace(/\D/g, '');
            if (num.length < 8 || num.length > 15) {
                return client.sendMessage(jid, { text: box('🅿🅰🅸🆁', tr(`utilisation : ${cfg.prefix}pair 221xxxxxxxxx`, `usage: ${cfg.prefix}pair 221xxxxxxxxx`), tr('numéro complet, sans + ni espaces', 'full number, no + or spaces')) }, q);
            }
            const last = pairCooldown.get(sender) || 0;
            if (Date.now() - last < 60000) return client.sendMessage(jid, { text: box('🅿🅰🅸🆁', tr('attends 1 minute avant une nouvelle demande', 'wait 1 minute before a new request')) }, q);
            if (sessions.has(num)) return client.sendMessage(jid, { text: box('🅿🅰🅸🆁', tr(`${num} est déjà connecté`, `${num} is already connected`), tr(`${cfg.prefix}unpair ${num} pour le retirer`, `${cfg.prefix}unpair ${num} to remove it`)) }, q);
            if (sessions.size >= (cfg.maxSessions || 20)) return client.sendMessage(jid, { text: box('🅿🅰🅸🆁', tr('limite de bots connectés atteinte', 'connected bot limit reached')) }, q);
            pairCooldown.set(sender, Date.now());
            await client.sendMessage(jid, { text: box('🅿🅰🅸🆁', tr(`génération du code pour ${num}...`, `generating code for ${num}...`)) }, q);
            const code = await startSession(num, { pairNumber: num });
            if (!code) return client.sendMessage(jid, { text: box('🅿🅰🅸🆁', tr('impossible de générer le code', 'could not generate the code'), tr('vérifie le numéro et réessaie', 'check the number and try again')) }, q);
            await client.sendMessage(jid, { text: box('🅿🅰🅸🆁', tr(`numéro : ${num}`, `number: ${num}`), `code : ${code}`, tr('WhatsApp → Appareils connectés', 'WhatsApp → Linked devices'), tr('Connecter avec un numéro de téléphone', 'Link with phone number'), tr('tu as 3 minutes pour entrer le code', 'you have 3 minutes to enter the code')) }, q);
            return client.sendMessage(jid, { text: code });
        }
        case 'unpair': {
            const target = sid === 'main' ? (args[0] || '').replace(/\D/g, '') : sid;
            if (!target || target === 'main') return client.sendMessage(jid, { text: box('🆄🅽🅿🅰🅸🆁', tr(`utilisation : ${cfg.prefix}unpair 221xxxxxxxxx`, `usage: ${cfg.prefix}unpair 221xxxxxxxxx`)) }, q);
            if (!sessions.has(target)) return client.sendMessage(jid, { text: box('🆄🅽🅿🅰🅸🆁', tr(`${target} n'est pas connecté`, `${target} is not connected`)) }, q);
            await client.sendMessage(jid, { text: box('🆄🅽🅿🅰🅸🆁', tr(`${target} déconnecté`, `${target} disconnected`)) }, q);
            return removeSession(target);
        }
        case 'setprefix': {
            if (sid !== 'main') return;
            const np = (args[0] || '').trim();
            if (!np || np.length > 3 || /\s/.test(np)) {
                return client.sendMessage(jid, { text: box('🆂🅴🆃🅿🆁🅴🅵🅸🆇', tr(`utilisation : ${cfg.prefix}setprefix !`, `usage: ${cfg.prefix}setprefix !`), tr('1 à 3 caractères, sans espace', '1 to 3 characters, no spaces'), tr(`préfixe actuel : ${cfg.prefix}`, `current prefix: ${cfg.prefix}`)) }, q);
            }
            cfg.prefix = np; saveConfig(cfg);
            return client.sendMessage(jid, { text: box('🆂🅴🆃🅿🆁🅴🅵🅸🆇', tr(`préfixe changé : ${np}`, `prefix changed: ${np}`), tr(`exemple : ${np}menu`, `example: ${np}menu`)) }, q);
        }
        case 'runtime':
            return client.sendMessage(jid, { text: box('🆁🆄🅽🆃🅸🅼🅴', tr(`en ligne depuis : ${fmtUptime(process.uptime())}`, `online for: ${fmtUptime(process.uptime())}`)) }, q);
        case 'private':
            cfg.publicMode = false; saveConfig(cfg);
            return client.sendMessage(jid, { text: box('🅼🅾🅳🅴', tr('mode private activé', 'private mode enabled')) }, q);
        case 'public':
            cfg.publicMode = true; saveConfig(cfg);
            return client.sendMessage(jid, { text: box('🅼🅾🅳🅴', tr('mode public activé', 'public mode enabled')) }, q);
        case 'restart':
            await client.sendMessage(jid, { text: box('🆁🅴🆂🆃🅰🆁🆃', tr('redémarrage...', 'restarting...')) }, q);
            setTimeout(() => process.exit(0), 1000);
    }
}
const CORE = ['menu', 'ping', 'runtime', 'private', 'public', 'restart', 'liens', 'pair', 'unpair', 'setprefix'];
const CORE_OPEN = ['menu', 'ping', 'runtime', 'liens']; // accessibles à tous

// ─── Handler principal ──────────────────────────────────────────────────────
async function handleMessage(client, event, sid = 'main') {
    const cfg = loadConfig();
    for (const message of event.messages) {
        if (!message.message) continue;
        const body = (message.message.extendedTextMessage?.text || message.message.conversation || message.message.imageMessage?.caption || message.message.videoMessage?.caption || '').trim();
        const chat = message.key.remoteJid;
        const sender = message.key.participant || chat;
        const fromMe = message.key.fromMe;
        const digits = (j) => String(j || '').split('@')[0].split(':')[0].replace(/\D/g, '');
        const ownerNums = (sid === 'main' ? [cfg.owner, ...(cfg.sudoList || [])] : [sid]).map(digits).filter(Boolean);
        const k = message.key;
        const cands = [k.participant, k.participantAlt, k.remoteJid, k.remoteJidAlt, k.senderPn, k.participantPn].map(digits);
        const isOwner = fromMe || cands.some((c) => c && ownerNums.includes(c));

        // hooks passifs (antilink, antibot…)
        for (const p of plugins.values()) {
            if (typeof p.onMessage === 'function') {
                try { await p.onMessage(client, message, { config: cfg, box, S, channel: CHANNEL_URL, menuImage: menuImage(cfg) }); } catch (e) { console.error(`onMessage ${p.name}:`, e.message); }
            }
        }

        if (!body.startsWith(cfg.prefix)) continue;
        const [first, ...args] = body.slice(cfg.prefix.length).trim().split(/\s+/);
        const cmd = first.toLowerCase();
        console.log(`📩 ${cfg.prefix}${cmd} | de ${sender} | owner:${isOwner} | public:${cfg.publicMode}`);

        try {
            if (CORE.includes(cmd)) {
                if (cmd !== 'pair') {                       // pair : ouvert à tous, même en mode private
                    if (!CORE_OPEN.includes(cmd) && !isOwner) continue;
                    if (CORE_OPEN.includes(cmd) && !cfg.publicMode && !isOwner) continue;
                }
                if (['private', 'public', 'restart', 'setprefix'].includes(cmd) && sid !== 'main') continue;
                await core(client, message, cmd, cfg, args, { sid, isOwner, sender });
                continue;
            }
            const p = resolve(cmd);
            if (!p || (!cfg.publicMode && !isOwner)) continue;
            await client.sendMessage(chat, { react: { text: cfg.reaction || '🌹', key: message.key } });
            await p.handler(client, message, args, { config: cfg, box, S, channel: CHANNEL_URL, menuImage: menuImage(cfg) });
        } catch (err) {
            console.error(`❌ ${cmd} :`, err.message);
            await client.sendMessage(chat, { text: box(tr('🅴🆁🆁🅴🆄🆁', '🅴🆁🆁🅾🆁'), err.message) }).catch(() => {});
        }
    }
}

// ─── Connexion (multi-sessions : bot principal + numéros appairés via .pair) ─
const SESS_DIR = path.join(BASE_DIR, 'sessions');
const sessions = new Map();       // sid -> { sock, restarting }
const pairCooldown = new Map();   // sender -> timestamp

// Bouton « VOIR LA CHAÎNE » sur tous les messages texte (désactivable : "channelButton": false dans config.json).
// Les boutons propres aux plugins (copier, lien...) sont gardés. Les anciens formats sont ignorés.
const SKIP = ['linkPreview', 'react', 'poll', 'pollResult', 'pollUpdate', 'groupInvite', 'headerText', 'sticker', 'audio', 'document', 'delete', 'edit', 'forward', 'contacts', 'location', 'buttonReply', 'listReply', 'flowReply'];
// Réponses de commandes (texte dans le cadre du thème) → photo du perso + texte en légende.
const NOT_THEMED = ['linkPreview', 'image', 'video', 'audio', 'sticker', 'document', 'react', 'poll', 'pollResult', 'edit', 'delete', 'forward', 'contacts', 'location', 'groupInvite'];
function themedContent(c) {
    try {
        if (typeof c.text !== 'string' || c.text.length > 1000 || c.mentions?.length || NOT_THEMED.some((k) => k in c) || Object.keys(c).some((k) => /.Footer$/.test(k))) return c;
        const th = themeOf();
        if (!c.text.includes(th.end)) return c;
        const media = themeMedia(th);
        if (!media) return c;
        const { text, ...others } = c;
        return { ...others, image: media, caption: text };
    } catch { return c; }
}
function wrapSend(sock) {
    const rawSend = sock.sendMessage.bind(sock);
    sock.sendMessage = async (jid, content, opts) => {
        if (content && typeof content === 'object') {
            const { nativeFlow, ...plain } = content;
            const isText = typeof plain.text === 'string';
            const rest = themedContent(plain);
            const own = (Array.isArray(nativeFlow) ? nativeFlow : []).filter((b) => b && typeof b.text === 'string' && ['id', 'url', 'copy', 'call', 'sections'].some((k) => k in b));
            const addChan = isText && !('linkPreview' in plain) && loadConfig().channelButton !== false && !own.some((b) => b.url === CHANNEL_URL);
            const buttons = [...own, ...(addChan ? [{ text: chanBtn(), url: CHANNEL_URL }] : [])];
            const wrappable = buttons.length && !String(jid).endsWith('@newsletter') && jid !== 'status@broadcast'
                && !SKIP.some((k) => k !== 'linkPreview' && k in rest) && !rest.mentions?.length && (isText || rest.image || rest.video);
            if (wrappable) {
                try { return await rawSend(jid, { ...rest, nativeFlow: buttons }, opts); }
                catch (e) { console.error('boutons :', e.message); }
            }
            content = rest;
        }
        return rawSend(jid, content, opts);
    };
}

function removeSession(sid) {
    const sess = sessions.get(sid);
    if (sess) { sess.restarting = true; try { sess.sock.ev.removeAllListeners(); sess.sock.end(undefined); } catch {} }
    sessions.delete(sid);
    fs.rmSync(path.join(SESS_DIR, sid), { recursive: true, force: true });
}

// Démarre une session. Retourne le code de pairing si pairNumber est fourni.
async function startSession(sid, { pairNumber } = {}) {
    const dir = path.join(SESS_DIR, sid);
    const { version } = await fetchLatestBaileysVersion();
    const { state, saveCreds } = await useMultiFileAuthState(dir);

    const sock = makeWASocket({
        version, auth: state,
        logger: pino({ level: 'silent' }),
        browser: Browsers.ubuntu('Chrome'),
        markOnlineOnConnect: true,
        syncFullHistory: false,
        mediaCache: makeMediaCache(),
    });
    wrapSend(sock);
    anticall(sock, dir); // rejette les appels des numéros non enregistrés
    const sess = { sock, restarting: false };
    sessions.set(sid, sess);
    sock.ev.on('creds.update', saveCreds);

    let pairingCode = null;
    const useQR = process.env.PAIR_METHOD === 'qr' && sid === 'main';
    if (!sock.authState.creds.registered && !useQR) {
        const n = String(pairNumber || (sid === 'main' ? (loadConfig().owner || process.env.OWNER_NUMBER || '221762413172') : sid)).replace(/\D/g, '');
        await new Promise((r) => setTimeout(r, 4000));
        try {
            const code = await sock.requestPairingCode(n, PAIR_CODE);
            pairingCode = code.match(/.{1,4}/g)?.join('-') || code;
            console.log(`\n🔐 CODE DE PAIRING [${sid}] (${n}) : ${pairingCode}\n`);
            console.log(`🔐 CODE : ${pairingCode}`); // read by the website runner
        } catch (e) { console.error(`❌ pairing [${sid}] :`, e.message); if (sid !== 'main') removeSession(sid); return null; }
        // session invitée jamais validée au bout de 3 minutes → nettoyage
        if (sid !== 'main') setTimeout(() => { if (sessions.get(sid)?.sock === sock && !sock.authState.creds.registered) removeSession(sid); }, 180000);
    }

    sock.ev.on('connection.update', async ({ connection, lastDisconnect, qr }) => {
        if (qr && useQR) console.log('🔳 QR : ' + qr); // lu par le site de déploiement
        if (connection === 'open') {
            console.log(`✅ ${BOT_NAME} [${sid}] connecté`);
            // mode \"script\" (site) : on envoie le deploy.js à l'utilisateur, après avoir laissé la session se stabiliser
            if (process.env.BOT_EXPORT === '1' && sid === 'main') setTimeout(() => exportDeployScript(sock, { sessionDir: dir }).catch((e) => console.error('export:', e.message)), 20000);
            const cfg = loadConfig();
            const n = sock.user.id.split(':')[0];
            if (sid === 'main') {
                if (!cfg.owner) { cfg.owner = n; saveConfig(cfg); }
            }
            sock.sendMessage(`${n}@s.whatsapp.net`, { text: box(tr('🅲🅾🅽🅽🅴🅲🆃🅴', '🅲🅾🅽🅽🅴🅲🆃🅴🅳'), `${BOT_NAME} v${VERSION}`, `${tr('préfixe', 'prefix')} : ${cfg.prefix}`, `${tr('tape', 'type')} ${cfg.prefix}menu`) }).catch(() => {});
        }
        if (connection === 'close') {
            const code = lastDisconnect?.error?.output?.statusCode;
            console.log('🔌 Connexion fermée');
            sock.ev.removeAllListeners();
            try { sock.end(undefined); } catch {}
            if (sess.restarting || sessions.get(sid) !== sess) return;
            if (code === DisconnectReason.loggedOut) {
                if (sid === 'main') { fs.rmSync(dir, { recursive: true, force: true }); process.exit(0); }
                return removeSession(sid);
            }
            sess.restarting = true;
            setTimeout(() => startSession(sid).catch((e) => console.error(`restart [${sid}] :`, e.message)), 3000);
        }
    });

    sock.ev.on('messages.upsert', (ev) => handleMessage(sock, ev, sid).catch((e) => console.error('handleMessage :', e.message)));
    return pairingCode;
}

async function boot() {
    applySitePrefix();
    await loadPlugins();
    fs.mkdirSync(SESS_DIR, { recursive: true });
    await startSession('main');
    // relance les bots appairés via .pair
    for (const d of fs.readdirSync(SESS_DIR)) {
        if (d === 'main' || !fs.statSync(path.join(SESS_DIR, d)).isDirectory()) continue;
        if (!fs.existsSync(path.join(SESS_DIR, d, 'creds.json'))) { fs.rmSync(path.join(SESS_DIR, d), { recursive: true, force: true }); continue; }
        startSession(d).catch((e) => console.error(`session ${d} :`, e.message));
    }
}

// keep-alive HTTP (hébergeurs gratuits)
if (!process.env.INSTANCE_DIR) http.createServer((_, res) => { res.writeHead(200); res.end('mini-akane alive'); }).listen(process.env.PORT || 3000);
else setInterval(() => console.log('💓'), 60000); // signal de vie lu par le runner du site

boot();
