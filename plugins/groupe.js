// plugins/groupe.js — tagall, kickall, kick, hidtag, mute, umute, automute, invite
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const T = {
    desc: 'Outils de gestion de groupe',
    groupOnly: '❌ COMMANDE RÉSERVÉE AUX GROUPES', adminsOnly: '❌ RÉSERVÉ AUX ADMINS', attention: 'Attention tout le monde',
    kickUsage: (p) => [`│ *Usage : ${p}kick @membre*`, `│ *ou réponds à son message*`],
    removed: 'MEMBRE(S) RETIRÉ(S)', noMember: 'Aucun membre à retirer',
    needAdmin: '❌ Impossible : le bot doit être admin',
    autoStatus: (e, tz) => [`│ *🕐 Ouverture : ${e.open}*`, `│ *🔒 Fermeture : ${e.close}*`, `│ *Fuseau : ${tz}*`],
    autoNone: [`│ *⏰ AUTOMUTE désactivé*`],
    autoUsage: (p) => [`│`, `│ *${p}automute 08:30,22:00*`, `│ *(ouverture 08:30, fermeture 22:00)*`, `│ *${p}automute 08:30 22:00*`, `│ *${p}automute 07:00-22:45*`, `│ *${p}automute off pour arrêter*`],
    autoOff: '✅ AUTOMUTE DÉSACTIVÉ', autoOn: '✅ AUTOMUTE ACTIVÉ', autoBad: '❌ Horaires invalides',
    revoked: '♻️ ANCIEN LIEN RÉVOQUÉ', newLink: 'nouveau lien généré', join: '👋🏻 Rejoins notre groupe !', inviteTitle: '🔗 LIEN D’INVITATION'
};

const IMG_CLOSED = 'https://tinyurl.com/26x2emsj';   // envoyée quand le groupe est fermé
const IMG_OPEN = 'https://tinyurl.com/2cxzgjo2';     // envoyée quand le groupe est ouvert

const num = (j) => (j || '').split('@')[0].split(':')[0].replace(/\D/g, '');
const same = (p, ...jids) => {
    const c = [p.id, p.lid, p.phoneNumber].filter(Boolean).map(num);
    return jids.filter(Boolean).map(num).some((t) => c.includes(t));
};

async function ctx(client, message) {
    const chat = message.key.remoteJid;
    if (!chat.endsWith('@g.us')) return { err: T.groupOnly };
    const meta = await client.groupMetadata(chat);
    const sender = message.key.participant || chat;
    const me = client.user.id;
    const isAdmin = message.key.fromMe || meta.participants.some((p) => p.admin && same(p, sender));
    return { chat, meta, sender, me, isAdmin };
}

// ── Fermer / ouvrir le groupe + annonce avec photo ──────────────────────────
async function setClosed(client, chat, closed) {
    await client.groupSettingUpdate(chat, closed ? 'announcement' : 'not_announcement');
    const caption = closed ? '> *MUTED*' : '> *UMUTED🍒*';
    try { await client.sendMessage(chat, { image: { url: closed ? IMG_CLOSED : IMG_OPEN }, caption }); }
    catch (e) { console.error('photo mute :', e.message); await client.sendMessage(chat, { text: caption }); }
}

// ── Automute : horaires enregistrés par groupe (database/automute.json) ─────
let TZ = process.env.BOT_TZ || 'Africa/Dakar';
try { new Intl.DateTimeFormat('en-GB', { timeZone: TZ }); } catch { TZ = 'UTC'; }
const DB_FILE = path.join(
    process.env.INSTANCE_DIR ? path.resolve(process.env.INSTANCE_DIR) : path.join(path.dirname(fileURLToPath(import.meta.url)), '..'),
    'database', 'automute.json'
);
let db = null;
const load = () => db || (db = (() => { try { return JSON.parse(fs.readFileSync(DB_FILE, 'utf8')); } catch { return {}; } })());
const save = () => { try { fs.mkdirSync(path.dirname(DB_FILE), { recursive: true }); fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2)); } catch {} };
const nowParts = () => {
    const f = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
    const p = Object.fromEntries(f.formatToParts(new Date()).map((x) => [x.type, x.value]));
    return { day: `${p.year}-${p.month}-${p.day}`, hm: `${p.hour}:${p.minute}` };
};
// "08:30", "8h30", "22h", "7:05" -> deux heures (ouverture, fermeture), quel que soit le séparateur (virgule, espace, tiret…)
function parseTimes(raw) {
    const t = [...raw.matchAll(/(\d{1,2})\s*[:hH](\d{2})?/g)].map((m) => [Number(m[1]), Number(m[2] ?? 0)]);
    if (t.length !== 2 || t.some(([h, m]) => h > 23 || m > 59)) return null;
    const f = ([h, m]) => String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0');
    return { open: f(t[0]), close: f(t[1]) };
}

const clients = new Map();   // numéro du bot -> socket (mis à jour à chaque message reçu)
let timer = null;
async function tick() {
    const d = load();
    let now;
    try { now = nowParts(); } catch { return; }
    for (const [chat, e] of Object.entries(d)) {
        const client = clients.get(e.bot) || [...clients.values()][0];
        if (!client) continue;
        for (const [kind, at] of [['open', e.open], ['close', e.close]]) {
            if (now.hm !== at || e.last?.[kind] === now.day) continue;
            e.last = { ...e.last, [kind]: now.day };
            save();
            try { await setClosed(client, chat, kind === 'close'); }
            catch (err) { console.error('automute :', err.message); }
        }
    }
}

export default {
    name: 'groupe',
    version: '1.1.0',
    description: T.desc,
    commands: ['tagall', 'kickall', 'kick', 'hidtag', 'mute', 'umute', 'automute', 'invite'],
    category: 'groupe',

    // Le planificateur démarre dès que le bot reçoit un message (il récupère ainsi la connexion active)
    async onMessage(client) {
        try { if (client?.user?.id) clients.set(num(client.user.id), client); } catch {}
        if (!timer) timer = setInterval(() => tick().catch(() => {}), 20000);
    },

    async handler(client, message, args, { box, config }) {
        const p = config.prefix || '.';
        const cmd = (message.message?.extendedTextMessage?.text || message.message?.conversation || '')
            .slice(p.length).trim().split(/\s+/)[0].toLowerCase();
        const c = await ctx(client, message);
        const reply = (t, extra = {}) => client.sendMessage(message.key.remoteJid, { text: t, ...extra }, { quoted: message });
        if (c.err) return reply(box(`│ *${c.err}*`));
        if (!c.isAdmin) return reply(box(`│ *${T.adminsOnly}*`));
        const { chat, meta, me } = c;
        const ids = meta.participants.map((x) => x.id);

        switch (cmd) {
            case 'tagall': {
                const note = args.join(' ') || T.attention;
                const lines = [`│ *📢 ${note}*`, `│`, ...ids.map((j) => `│ @${num(j)}`)];
                return reply(box(...lines), { mentions: ids });
            }
            case 'hidtag': {
                const q = message.message?.extendedTextMessage?.contextInfo?.quotedMessage;
                const text = args.join(' ') || q?.conversation || q?.extendedTextMessage?.text || '👀';
                return client.sendMessage(chat, { text, mentions: ids });
            }
            case 'kick': {
                const ci = message.message?.extendedTextMessage?.contextInfo;
                const targets = [...(ci?.mentionedJid || []), ...(ci?.participant && !ci.mentionedJid?.length ? [ci.participant] : [])];
                if (!targets.length) return reply(box(...T.kickUsage(p)));
                const ok = targets.filter((t) => !same({ id: me }, t));
                await client.groupParticipantsUpdate(chat, ok, 'remove');
                return reply(box(`│ *✅ ${ok.length} ${T.removed}*`));
            }
            case 'kickall': {
                const victims = meta.participants.filter((x) => !x.admin && !same(x, me)).map((x) => x.id);
                if (!victims.length) return reply(box(`│ *${T.noMember}*`));
                for (let i = 0; i < victims.length; i += 10) {
                    await client.groupParticipantsUpdate(chat, victims.slice(i, i + 10), 'remove').catch(() => {});
                    await new Promise((r) => setTimeout(r, 1500));
                }
                return reply(box(`│ *✅ ${victims.length} ${T.removed}*`));
            }
            case 'mute':
            case 'umute': {
                const open = cmd === 'umute' || (args[0] || '').toLowerCase() === 'off';
                try { return await setClosed(client, chat, !open); }
                catch (e) { console.error('mute :', e.message); return reply(box(`│ *${T.needAdmin}*`)); }
            }
            case 'automute': {
                const raw = args.join(' ').trim();
                const d = load();
                if (!raw) {
                    const e = d[chat];
                    return reply(box(...(e ? T.autoStatus(e, TZ) : T.autoNone), ...T.autoUsage(p)));
                }
                if (/^(off|stop|0|non|no|disable|desactiver|désactiver)$/i.test(raw)) {
                    delete d[chat]; save();
                    return reply(box(`│ *${T.autoOff}*`));
                }
                const t = parseTimes(raw);
                if (!t || t.open === t.close) return reply(box(`│ *${T.autoBad}*`, ...T.autoUsage(p)));
                d[chat] = { open: t.open, close: t.close, bot: num(me), last: {} };
                save();
                return reply(box(`│ *${T.autoOn}*`, ...T.autoStatus(d[chat], TZ)));
            }
            case 'invite': {
                if ((args[0] || '').toLowerCase() === 'reset') {
                    await client.groupRevokeInvite(chat);
                    await reply(box(`│ *${T.revoked}*`, `│ *${T.newLink}*`));
                }
                const code = await client.groupInviteCode(chat);
                try {
                    return await client.sendMessage(chat, {
                        groupInvite: {
                            inviteCode: code,
                            inviteExpiration: Date.now() + 86400000,
                            text: T.join,
                            jid: chat,
                            subject: meta.subject
                        }
                    }, { quoted: message });
                } catch (e) {
                    console.error('groupInvite :', e.message);
                    return reply(box(`│ *${T.inviteTitle}*`, `│`, `│ https://chat.whatsapp.com/${code}`));
                }
            }
        }
    }
};
