// mini-akane VF — bot WhatsApp à plugins, version française (Baileys itsliaaa 0.3.19)
// Usage : node index.js   (OWNER_NUMBER=242xxxxxxxxx pour le pairing code)

import { makeWASocket, useMultiFileAuthState, fetchLatestBaileysVersion, DisconnectReason, Browsers } from '@itsliaaa/baileys';
import pino from 'pino';
import fs from 'fs';
import path from 'path';
import readline from 'readline';
import http from 'http';
import axios from 'axios';
import os from 'os';
import { fileURLToPath, pathToFileURL } from 'url';
import { exportDeployScript } from './export.js';

const __dirname   = path.dirname(fileURLToPath(import.meta.url));
const BASE_DIR    = process.env.INSTANCE_DIR ? path.resolve(process.env.INSTANCE_DIR) : __dirname; // dossier de données (un par numéro sur le site de déploiement)
const PLUGINS_DIR = path.join(__dirname, 'plugins');
const DB_DIR      = path.join(BASE_DIR, 'database');
const CONFIG_FILE = path.join(DB_DIR, 'config.json');
const MENU_IMAGE  = 'https://tinyurl.com/2bckn3d9';
const BOT_NAME    = 'mini-akane';
const VERSION     = '1.0.0';
const DEV         = 'akane x light';
const PAIR_CODE   = 'AKANEMD9';
const CHAN_BTN    = 'VOIR LA CHAÎNE 🍀';
const CHANNEL_URL = 'https://whatsapp.com/channel/0029VbE3PI53WHTgnzuQ4Z2l';

fs.mkdirSync(PLUGINS_DIR, { recursive: true });
fs.mkdirSync(DB_DIR, { recursive: true });

// ─── Config ─────────────────────────────────────────────────────────────────
let _cfg = null;
function loadConfig() {
    if (_cfg) return _cfg;
    try { _cfg = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf-8')); } catch {
        _cfg = { prefix: '.', publicMode: false, sudoList: [], reaction: '🍀' };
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

// ─── Style du cadre (thèmes) ────────────────────────────────────────────────
// Choisi depuis le site de déploiement (config.json : theme, botName, lang).
// Les plugins appellent box('│ *titre*', '│', '│ *ligne*') : on convertit selon le thème.
const FOOT = '> *𝙼𝚒𝚗𝚒-𝚊𝚔𝚊𝚗𝚎 _⚉_*';
// Les thèmes sont dans bot/themes.json : un thème = un perso (photo dans bot/themes/ ou lien https).
const THEMES_FILE = path.join(__dirname, 'themes.json');
const THEMES_DIR = path.join(__dirname, 'themes');
const DEFAULT_THEME = 'aquaoshino';
const FALLBACK_THEME = { key: DEFAULT_THEME, head: '┠─ {t}', item: '┣ ⌬ {t}', end: '╰────────────⊷', image: '' };
const wrap = (tpl) => (t) => `*${String(tpl).replace('{t}', t)}*`;
function buildThemes() {
    let list = [];
    try { list = JSON.parse(fs.readFileSync(THEMES_FILE, 'utf-8')).themes || []; } catch (e) { console.error('cannot read themes.json:', e.message); }
    list = list.filter((t) => t?.key && t.head && t.item && t.end);
    if (!list.length) list = [FALLBACK_THEME];
    const out = {};
    for (const t of list) out[t.key] = { head: wrap(t.head), item: wrap(t.item), end: `*${t.end}*`, image: typeof t.image === 'string' ? t.image.trim() : null, _media: undefined };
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
    } catch (e) { console.error('theme picture not found:', e.message); th._media = null; }
    return th._media;
}
const S = { chan: [] };
const themeOf = (cfg = loadConfig()) => THEMES[cfg.theme] && cfg.theme !== '_default' ? THEMES[cfg.theme] : THEMES[THEMES._default];
const currentTheme = () => themeOf();
const menuImage = (cfg = loadConfig()) => themeMedia(themeOf(cfg)) || { url: MENU_IMAGE };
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
            if (!p?.name || !p?.commands || !p?.handler) throw new Error('must export { name, commands, handler }');
            plugins.set(p.name, p);
        } catch (e) { console.error(`❌ plugin ${f} :`, e.message); }
    }
    console.log(`📦 ${plugins.size} plugin(s) loaded`);
}
const resolve = (cmd) => [...plugins.values()].find((p) => p.commands.includes(cmd));

// ─── Utilitaires ────────────────────────────────────────────────────────────
function fmtUptime(s) {
    const h = String(Math.floor(s / 3600)).padStart(2, '0');
    const m = String(Math.floor((s % 3600) / 60)).padStart(2, '0');
    const sec = String(Math.floor(s % 60)).padStart(2, '0');
    return `${h}h:${m}min:${sec}s`;
}

const CORE_SETTINGS = ['ping', 'restart', 'private', 'public', 'runtime', 'links', 'pair', 'unpair', 'setprefix'];

function buildMenu(cfg) {
    const th = themeOf(cfg);
    const T = { sys: '🅂🅈🅂🅃🄴🄼', set: '🅂🄴🅃🅃🄸🄽🄶🅂', grp: '🄶🅁🄾🅄🄿', med: '🄼🄴🄳🄸🄰' };
    const L = [];
    L.push(th.head(T.sys));
    L.push(th.item(`nom : ${botName()}`));
    L.push(th.item(`version : ${VERSION}`));
    L.push(th.item(`dev : ${DEV}`));
    L.push(th.item(`durée : ${fmtUptime(process.uptime())}`));
    L.push(th.item(`.préfixe : (${cfg.prefix})`));
    L.push(th.item(`.mode : ${cfg.publicMode ? 'public' : 'privé'}`));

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

// ─── Commandes intégrées ────────────────────────────────────────────────────
async function core(client, message, cmd, cfg, args = [], { sid = 'main', isOwner = false, sender = '' } = {}) {
    const jid = message.key.remoteJid;
    const q = { quoted: message };
    switch (cmd) {
        case 'menu':
            try {
                const withBtn = cfg.menuButton !== false;
                return await client.sendMessage(jid, {
                    image: menuImage(cfg),
                    caption: buildMenu(cfg),
                    ...(withBtn ? { footer: BOT_NAME, nativeFlow: [{ text: CHAN_BTN, url: CHANNEL_URL }] } : {})
                }, q);
            } catch (e) {
                console.error('menu button:', e.message);
                try { return await client.sendMessage(jid, { image: menuImage(cfg), caption: buildMenu(cfg) }, q); }
                catch (e2) { console.error('menu image:', e2.message); return client.sendMessage(jid, { text: buildMenu(cfg) }, q); }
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
                { name: `⚡ Speed: ${ms}ms`, voteCount: clamp(100 - Math.min(ms, 1000) / 10) },
                { name: `🧠 System RAM: ${(used / 1048576).toFixed(0)}/${(total / 1048576).toFixed(0)} MB`, voteCount: clamp((used / total) * 100) },
                { name: `📦 Bot RAM: ${(rss / 1048576).toFixed(0)} MB`, voteCount: clamp((rss / total) * 100) },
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
        case 'links':
            try {
                return await client.sendMessage(jid, {
                    disclaimerText: botName(),
                    headerText: '## Liens utiles',
                    contentText: '---',
                    links: [{ text: '1. Chaîne mini-akane', title: 'Rejoindre la chaîne WhatsApp', url: CHANNEL_URL }],
                    footerText: '---'
                }, q);
            } catch (e) {
                console.error('links:', e.message);
                return client.sendMessage(jid, { text: box('🅻🅸🅽🅺🆂', `chaîne : ${CHANNEL_URL}`) }, q);
            }
        case 'pair': {
            if (sid !== 'main') return client.sendMessage(jid, { text: box('🅿🅰🅸🆁', 'utilise pair sur le bot principal') }, q);
            const num = (args[0] || '').replace(/\D/g, '');
            if (num.length < 8 || num.length > 15) {
                return client.sendMessage(jid, { text: box('🅿🅰🅸🆁', `usage : ${cfg.prefix}pair 221xxxxxxxxx`, 'numéro complet, sans + ni espaces') }, q);
            }
            const last = pairCooldown.get(sender) || 0;
            if (Date.now() - last < 60000) return client.sendMessage(jid, { text: box('🅿🅰🅸🆁', 'attends 1 minute avant une nouvelle demande') }, q);
            if (sessions.has(num)) return client.sendMessage(jid, { text: box('🅿🅰🅸🆁', `${num} est déjà connecté`, `${cfg.prefix}unpair ${num} pour le retirer`) }, q);
            if (sessions.size >= (cfg.maxSessions || 20)) return client.sendMessage(jid, { text: box('🅿🅰🅸🆁', 'limite de bots connectés atteinte') }, q);
            pairCooldown.set(sender, Date.now());
            await client.sendMessage(jid, { text: box('🅿🅰🅸🆁', `génération du code pour ${num}...`) }, q);
            const code = await startSession(num, { pairNumber: num });
            if (!code) return client.sendMessage(jid, { text: box('🅿🅰🅸🆁', 'impossible de générer le code', 'vérifie le numéro et réessaie') }, q);
            await client.sendMessage(jid, { text: box('🅿🅰🅸🆁', `numéro : ${num}`, `code : ${code}`, 'WhatsApp → Appareils connectés', 'Connecter avec un numéro de téléphone', 'tu as 3 minutes pour entrer le code') }, q);
            return client.sendMessage(jid, { text: code });
        }
        case 'unpair': {
            const target = sid === 'main' ? (args[0] || '').replace(/\D/g, '') : sid;
            if (!target || target === 'main') return client.sendMessage(jid, { text: box('🆄🅽🅿🅰🅸🆁', `usage : ${cfg.prefix}unpair 221xxxxxxxxx`) }, q);
            if (!sessions.has(target)) return client.sendMessage(jid, { text: box('🆄🅽🅿🅰🅸🆁', `${target} n’est pas connecté`) }, q);
            await client.sendMessage(jid, { text: box('🆄🅽🅿🅰🅸🆁', `${target} déconnecté`) }, q);
            return removeSession(target);
        }
        case 'setprefix': {
            if (sid !== 'main') return;
            const np = (args[0] || '').trim();
            if (!np || np.length > 3 || /\s/.test(np)) {
                return client.sendMessage(jid, { text: box('🆂🅴🆃🅿🆁🅴🅵🅸🆇', `usage : ${cfg.prefix}setprefix !`, '1 à 3 caractères, sans espace', `préfixe actuel : ${cfg.prefix}`) }, q);
            }
            cfg.prefix = np; saveConfig(cfg);
            return client.sendMessage(jid, { text: box('🆂🅴🆃🅿🆁🅴🅵🅸🆇', `préfixe modifié : ${np}`, `exemple : ${np}menu`) }, q);
        }
        case 'runtime':
            return client.sendMessage(jid, { text: box('🆁🆄🅽🆃🅸🅼🅴', `en ligne depuis : ${fmtUptime(process.uptime())}`) }, q);
        case 'private':
            cfg.publicMode = false; saveConfig(cfg);
            return client.sendMessage(jid, { text: box('🅼🅾🅳🅴', 'mode privé activé') }, q);
        case 'public':
            cfg.publicMode = true; saveConfig(cfg);
            return client.sendMessage(jid, { text: box('🅼🅾🅳🅴', 'mode public activé') }, q);
        case 'restart':
            await client.sendMessage(jid, { text: box('🆁🅴🆂🆃🅰🆁🆃', 'redémarrage...') }, q);
            setTimeout(() => process.exit(0), 1000);
    }
}
const CORE = ['menu', 'ping', 'runtime', 'private', 'public', 'restart', 'links', 'pair', 'unpair', 'setprefix'];
const CORE_OPEN = ['menu', 'ping', 'runtime', 'links']; // accessibles à tous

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
        console.log(`📩 ${cfg.prefix}${cmd} | from ${sender} | owner:${isOwner} | public:${cfg.publicMode}`);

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
            await client.sendMessage(chat, { react: { text: cfg.reaction || '🍀', key: message.key } });
            await p.handler(client, message, args, { config: cfg, box, S, channel: CHANNEL_URL, menuImage: menuImage(cfg) });
        } catch (err) {
            console.error(`❌ ${cmd} :`, err.message);
            await client.sendMessage(chat, { text: box('🅴🆁🆁🅾🆁', err.message) }).catch(() => {});
        }
    }
}

// ─── Connexion (multi-sessions : bot principal + numéros appairés via .pair) ─
const SESS_DIR = path.join(BASE_DIR, 'sessions');
const sessions = new Map();       // sid -> { sock, restarting }
const pairCooldown = new Map();   // sender -> timestamp

// Bouton « VOIR LA CHAÎNE » sur tous les messages texte (désactivable : "channelButton": false dans config.json).
// Les boutons propres aux plugins (copier, lien...) sont gardés. Les anciens formats sont ignorés.
const SKIP = ['react', 'poll', 'pollResult', 'pollUpdate', 'groupInvite', 'headerText', 'sticker', 'audio', 'video', 'document', 'delete', 'edit', 'forward', 'contacts', 'location', 'buttonReply', 'listReply', 'flowReply'];
// Réponses de commandes (texte dans le cadre du thème) → photo du perso + texte en légende.
const NOT_THEMED = ['image', 'video', 'audio', 'sticker', 'document', 'react', 'poll', 'pollResult', 'edit', 'delete', 'forward', 'contacts', 'location', 'groupInvite'];
function themedContent(c) {
    try {
        if (typeof c.text !== 'string' || c.text.length > 1000 || c.mentions?.length || NOT_THEMED.some((k) => k in c)) return c;
        const th = themeOf();
        if (!c.text.includes(th.end)) return c;
        const media = themeMedia(th);
        if (!media) return c;
        const { text, ...others } = c;
        return { ...others, image: media, caption: text };
    } catch { return c; }
}
// Le bouton « chaîne » n'est ajouté qu'aux textes de plus de 3 mots (pas aux réponses courtes type « ANTILINK ACTIVÉ »)
const MIN_WORDS_BTN = 4;
const wordCount = (t) => String(t || '').split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
function wrapSend(sock) {
    const rawSend = sock.sendMessage.bind(sock);
    sock.sendMessage = async (jid, content, opts) => {
        if (content && typeof content === 'object') {
            const { nativeFlow, ...plain } = content;
            const isText = typeof plain.text === 'string';
            const rest = themedContent(plain);
            const own = (Array.isArray(nativeFlow) ? nativeFlow : []).filter((b) => b && typeof b.text === 'string' && ['id', 'url', 'copy', 'call', 'sections'].some((k) => k in b));
            const addChan = isText && wordCount(plain.text) >= MIN_WORDS_BTN && loadConfig().channelButton !== false && !own.some((b) => b.url === CHANNEL_URL);
            const buttons = [...own, ...(addChan ? [{ text: CHAN_BTN, url: CHANNEL_URL }] : [])];
            const wrappable = buttons.length && !String(jid).endsWith('@newsletter') && jid !== 'status@broadcast'
                && !SKIP.some((k) => k in rest) && !rest.mentions?.length && (isText || rest.image);
            if (wrappable) {
                try { return await rawSend(jid, { ...rest, nativeFlow: buttons }, opts); }
                catch (e) { console.error('buttons:', e.message); }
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
    let version; try { ({ version } = await fetchLatestBaileysVersion()); } catch (e) { console.error('version WhatsApp introuvable :', e.message); }
    const { state, saveCreds } = await useMultiFileAuthState(dir);

    const sock = makeWASocket({
        ...(version ? { version } : {}), auth: state,
        logger: pino({ level: 'silent' }),
        browser: Browsers.ubuntu('Chrome'),
        markOnlineOnConnect: true,
        syncFullHistory: false,
    });
    wrapSend(sock);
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
            console.log(`\n🔐 PAIRING CODE [${sid}] (${n}) : ${pairingCode}\n`);
            console.log(`🔐 CODE : ${pairingCode}`); // read by the website runner
        } catch (e) { console.error(`❌ pairing [${sid}] :`, e.message); if (sid !== 'main') removeSession(sid); return null; }
        // session invitée jamais validée au bout de 3 minutes → nettoyage
        if (sid !== 'main') setTimeout(() => { if (sessions.get(sid)?.sock === sock && !sock.authState.creds.registered) removeSession(sid); }, 180000);
    }

    sock.ev.on('connection.update', async ({ connection, lastDisconnect, qr }) => {
        if (qr && useQR) console.log('🔳 QR : ' + qr); // lu par le site de déploiement
        if (connection === 'open') {
            console.log(`✅ ${BOT_NAME} [${sid}] connecté avec succès (connected)`);
            // mode \"script\" (site) : on envoie le deploy.js à l'utilisateur, après avoir laissé la session se stabiliser
            if (process.env.BOT_EXPORT === '1' && sid === 'main') setTimeout(() => exportDeployScript(sock, { sessionDir: dir }).catch((e) => console.error('export:', e.message)), 20000);
            const cfg = loadConfig();
            const n = sock.user.id.split(':')[0];
            if (sid === 'main') {
                if (!cfg.owner) { cfg.owner = n; saveConfig(cfg); }
            }
            sock.sendMessage(`${n}@s.whatsapp.net`, { text: box('🅲🅾🅽🅽🅴🅲🆃🅴🅳', `${BOT_NAME} v${VERSION}`, `préfixe : ${cfg.prefix}`, `tape ${cfg.prefix}menu`) }).catch(() => {});
        }
        if (connection === 'close') {
            const code = lastDisconnect?.error?.output?.statusCode;
            console.log('🔌 Connection closed (🔌 Connexion fermée)'); // the runner looks for the French text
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
