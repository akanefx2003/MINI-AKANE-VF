// plugins/tg.js — Télécharge un pack de stickers Telegram et l'envoie sur WhatsApp
import axios from 'axios';

// Token du bot Telegram (la variable TG_TOKEN, si définie, a la priorité)
const TG_TOKEN = process.env.TG_TOKEN || '8823306433:AAF8JlA3CAxsCxcnzvGPHhLpjQp1v7xMGVo';
const TG_API   = `https://api.telegram.org/bot${TG_TOKEN}`;
const TG_FILE  = `https://api.telegram.org/file/bot${TG_TOKEN}`;

const sessions = new Map();

async function getPack(name) {
    const r = await axios.get(`${TG_API}/getStickerSet`, { params: { name }, timeout: 15000 });
    if (!r.data?.ok) throw new Error('Pack not found');
    return r.data.result;
}
async function dl(fileId) {
    const info = await axios.get(`${TG_API}/getFile`, { params: { file_id: fileId }, timeout: 10000 });
    if (!info.data?.ok) throw new Error('Unable to fetch the file');
    const f = await axios.get(`${TG_FILE}/${info.data.result.file_path}`, { responseType: 'arraybuffer', timeout: 30000 });
    return Buffer.from(f.data);
}

export default {
    name: 'tg',
    version: '1.0.0',
    description: 'Download a Telegram sticker pack',
    commands: ['tg', 'stelegram'],
    category: 'media',

    async handler(client, message, args, { box, config }) {
        const jid = message.key.remoteJid;
        const sender = message.key.participant || jid;
        const input = args[0]?.trim();
        const reply = (text) => client.sendMessage(jid, { text }, { quoted: message });
        const p = config.prefix;

        if (input === 'stop') {
            if (sessions.has(sender)) { sessions.set(sender, { stopped: true }); return reply(box(`│ *⛔ DOWNLOAD STOPPED*`)); }
            return reply(box(`│ *❌ NO DOWNLOAD RUNNING*`));
        }
        if (!input) {
            return reply(box(`│ *🎭 TG STICKER*`, `│`, `│ *USAGE :* ${p}tg [pack link]`, `│ *EXAMPLE :* ${p}tg https://t.me/addstickers/name`, `│ *STOP :* ${p}tg stop`));
        }
        if (sessions.has(sender)) return reply(box(`│ *⏳ ALREADY RUNNING*`, `│ *${p}tg stop to cancel*`));

        const m = input.match(/t\.me\/addstickers\/([^\s/]+)/);
        const packName = m ? m[1] : input;
        await reply(box(`│ *🔍 FETCHING PACK*`, `│ *${packName}*`));

        try {
            const pack = await getPack(packName);
            const all = pack.stickers || [];
            const stat = all.filter((s) => !s.is_animated && !s.is_video);
            const vid  = all.filter((s) => s.is_video);
            const anim = all.filter((s) => s.is_animated);
            const list = [...stat, ...vid];

            await client.sendMessage(jid, { text: box(
                `│ *🎭 PACK : ${pack.title}*`, `│`,
                `│ *🖼️ Static : ${stat.length}*`,
                `│ *🎬 Video : ${vid.length}*`,
                `│ *✨ Animated .tgs (skipped) : ${anim.length}*`,
                `│ *📊 Total to send : ${list.length}*`
            ) });
            if (!list.length) return client.sendMessage(jid, { text: box(`│ *❌ NO COMPATIBLE STICKER*`) });

            sessions.set(sender, { stopped: false });
            let ok = 0, ko = 0;
            for (const st of list) {
                if (sessions.get(sender)?.stopped) {
                    sessions.delete(sender);
                    return client.sendMessage(jid, { text: box(`│ *⛔ STOPPED*`, `│ *${ok} sent, ${ko} failed*`) });
                }
                try {
                    const buf = await dl(st.file_id);
                    await client.sendMessage(jid, st.is_video ? { sticker: buf, mimetype: 'video/mp4', isAnimated: true } : { sticker: buf, mimetype: 'image/webp' });
                    ok++;
                    await new Promise((r) => setTimeout(r, 600));
                } catch (e) { console.error('[TG] sticker failed:', e.message); ko++; }
            }
            sessions.delete(sender);
            return client.sendMessage(jid, { text: box(`│ *✅ PACK COMPLETE*`, `│ *${ok} sent, ${ko} failed*`) });
        } catch (e) {
            sessions.delete(sender);
            console.error('[TG] error:', e.message);
            return reply(box(`│ *❌ PACK NOT FOUND*`, `│ *${packName}*`, `│ *Check that the link is correct*`));
        }
    }
};
