// mini-akane — bot WhatsApp à plugins (Baileys itsliaaa / akane-baileys)
// Usage : node index.js   (OWNER_NUMBER=242xxxxxxxxx pour le pairing code)

import { makeWASocket, useMultiFileAuthState, fetchLatestBaileysVersion, DisconnectReason, Browsers } from 'akane-baileys';
import pino from 'pino';
import fs from 'fs';
import path from 'path';
import readline from 'readline';
import http from 'http';
import os from 'os';
import { fileURLToPath, pathToFileURL } from 'url';
import { exportDeployScript } from './export.js';
import anticall from './lib/anticall.js';
import { saveMessage, getStoredMessage } from './lib/messageStore.js';

const __dirname   = path.dirname(fileURLToPath(import.meta.url));
const BASE_DIR    = process.env.INSTANCE_DIR ? path.resolve(process.env.INSTANCE_DIR) : __dirname;
const PLUGINS_DIR = path.join(__dirname, 'plugins');
const DB_DIR      = path.join(BASE_DIR, 'database');
const CONFIG_FILE = path.join(DB_DIR, 'config.json');
const MENU_IMAGE  = 'https://tinyurl.com/2de82ldk';
const BOT_NAME    = 'mini-akane';
const VERSION     = '1.0.0';
const DEV         = 'akane x light';
const PAIR_CODE   = 'AKANEMD9';
const DEFAULT_LANG = 'fr';
const CHANNEL_URL = 'https://whatsapp.com/channel/0029VbE3PI53WHTgnzuQ4Z2l';

fs.mkdirSync(PLUGINS_DIR, { recursive: true });
fs.mkdirSync(DB_DIR, { recursive: true });

// ─── Identité navigateur (Web pour le pairing, Android une fois enregistré) ──
function pickBrowser(registered, creds) {
    let b = ['Ubuntu', 'Edge', '20.0.04']; // identité Web pendant le pairing
    if (registered) {
        const biz = /smb/i.test(String(creds?.platform || ''));
        const smb = biz && Browsers && (Browsers.SMB_ANDROID || Browsers.smbAndroid);
        if (smb) {
            b = typeof smb === 'function' ? smb('13') : smb;
        } else if (Browsers && typeof Browsers.android === 'function') {
            b = Browsers.android('13');
        }
    }
    return b;
}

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
const FOOT = '> *𝙼𝚒𝚗𝚒-𝚊𝚔𝚊𝚗𝚎 _⚉_*';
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
function themeMedia(th) {
    if (process.env.BOT_THEME_IMAGE) return { url: process.env.BOT_THEME_IMAGE };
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
const menuImage = () => ({ url: MENU_IMAGE });
const menuVideo = (cfg = loadConfig()) => (cfg.menuVideo || null);
const botName = () => BOT_NAME;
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

const CORE_SETTINGS = ['ping', 'restart', 'private', 'public', 'runtime', 'liens', 'pair', 'unpair', 'setprefix', 'fwd'];

function buildMenu(cfg) {
    const info = (k, v) => `*╎▸ ${k} :* _{${v}}_`;
    const cmdsOf = (cat) => [...new Set([...plugins.values()].filter((p) => p.category === cat && p.enabled !== false).flatMap((p) => p.commands))];
    const bloc = (title, cmds) => (cmds.length ? ['*╭⊷─────────◈*', `*┣➣ \`${title}\`*`, ...cmds.map((c) => `*│${c}*`), '*╰⊷─────────◈*'] : []);
    return [
        '*┌──────────◈*',
        info('NAME', 'mini akane'),
        info('DEV', DEV),
        info('VERSION', VERSION),
        info('THEME', 'lookism'),
        info('PLUGINS', plugins.size),
        info('RUNTIME', fmtUptime(process.uptime())),
        info('PREFIXE', cfg.prefix),
        '*└──────────◈*',
        ...bloc('settings', [...new Set([...CORE_SETTINGS, ...[...plugins.values()].filter((p) => !['groupe', 'media'].includes(p.category) && p.enabled !== false).flatMap((p) => p.commands)])]),
        ...bloc('groupe', cmdsOf('groupe')),
        ...bloc('media-ia', cmdsOf('media')),
        '> *𝙼𝚒𝚗𝚒-𝚊𝚔𝚊𝚗𝚎 _Ⓐ_*',
    ].join('\n');
}

function botCard(client) {
    const num = String(client.user.id).split('@')[0].split(':')[0];
    return {
        key: { remoteJid: 'status@broadcast', participant: `${num}@s.whatsapp.net`, fromMe: false, id: `CARD${Date.now()}` },
        message: { contactMessage: { displayName: BOT_NAME, vcard: `BEGIN:VCARD\nVERSION:3.0\nFN:${BOT_NAME}\nTEL;waid=${num}:+${num}\nEND:VCARD` } }
    };
}

const PREVIEW_TTL = 20 * 60 * 1000;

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
        case 'menu': {
            const card = { quoted: botCard(client) };
            if (menuVideo(cfg)) {
                try { return await client.sendMessage(jid, { video: { url: menuVideo(cfg) }, mimetype: 'video/mp4', gifPlayback: true, caption: buildMenu(cfg) }, card); }
                catch (e) { console.error('menu vidéo :', e.message); }
            }
            try { return await client.sendMessage(jid, { image: menuImage(), caption: buildMenu(cfg), footer: BOT_NAME, nativeFlow: [{ text: chanBtn(), url: CHANNEL_URL }] }, card); }
            catch (e) { console.error('menu image :', e.message); return client.sendMessage(jid, { text: buildMenu(cfg) }, card); }
        }
        case 'fwd': {
            const ctx = message.message.extendedTextMessage?.contextInfo;
            if (!ctx?.quotedMessage) return client.sendMessage(jid, { text: box('🅵🆆🅳', tr(`réponds à un message avec ${cfg.prefix}fwd`, `reply to a message with ${cfg.prefix}fwd`)) }, q);
            const quoted = { key: { remoteJid: jid, id: ctx.stanzaId, participant: ctx.participant, fromMe: false }, message: ctx.quotedMessage };
            return client.sendMessage(jid, { forward: quoted, force: true });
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
const CORE = ['menu', 'ping', 'runtime', 'private', 'public', 'restart', 'liens', 'pair', 'unpair', 'setprefix', 'fwd'];
const CORE_OPEN = ['menu', 'ping', 'runtime', 'liens'];

// ─── Handler principal ──────────────────────────────────────────────────────
async function handleMessage(client, event, sid = 'main') {
    const cfg = loadConfig();
    for (const message of event.messages) {
        if (!message.message) continue;
        const reply = message.message.interactiveResponseMessage?.nativeFlowResponseMessage?.paramsJson;
        const body = ((reply && JSON.parse(reply).id) || message.message.extendedTextMessage?.text || message.message.conversation || message.message.imageMessage?.caption || message.message.videoMessage?.caption || '').trim();
        const chat = message.key.remoteJid;
        const sender = message.key.participant || chat;
        const fromMe = message.key.fromMe;
        const digits = (j) => String(j || '').split('@')[0].split(':')[0].replace(/\D/g, '');
        const ownerNums = (sid === 'main' ? [cfg.owner, ...(cfg.sudoList || [])] : [sid]).map(digits).filter(Boolean);
        const k = message.key;
        const cands = [k.participant, k.participantAlt, k.remoteJid, k.remoteJidAlt, k.senderPn, k.participantPn].map(digits);
        const isOwner = fromMe || cands.some((c) => c && ownerNums.includes(c));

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
                if (cmd !== 'pair') {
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

// ─── Connexion (multi-sessions) ─────────────────────────────────────────────
const SESS_DIR = path.join(BASE_DIR, 'sessions');
const sessions = new Map();
const pairCooldown = new Map();

const SKIP = ['linkPreview', 'react', 'poll', 'pollResult', 'pollUpdate', 'groupInvite', 'headerText', 'sticker', 'audio', 'document', 'delete', 'edit', 'forward', 'contacts', 'location', 'buttonReply', 'listReply', 'flowReply'];
const NOT_THEMED = ['linkPreview', 'image', 'video', 'audio', 'sticker', 'document', 'react', 'poll', 'pollResult', 'edit', 'delete', 'forward', 'contacts', 'location', '