// plugins/media-tools.js — sticker, vv
import { downloadMediaMessage } from '@itsliaaa/baileys';
import { Sticker } from 'wa-sticker-formatter';

const unwrap = (q) => q?.viewOnceMessageV2?.message || q?.viewOnceMessage?.message || q?.viewOnceMessageV2Extension?.message || q;

export default {
    name: 'media-tools',
    version: '1.0.0',
    description: 'Sticker et lecture des vues uniques',
    commands: ['sticker', 's', 'vv'],
    category: 'media',

    async handler(client, message, args, { box, config }) {
        const jid = message.key.remoteJid;
        const body = message.message?.extendedTextMessage?.text || message.message?.conversation || message.message?.imageMessage?.caption || '';
        const cmd = body.slice((config.prefix || '.').length).trim().split(/\s+/)[0].toLowerCase();
        const quotedRaw = message.message?.extendedTextMessage?.contextInfo?.quotedMessage;
        const q = unwrap(quotedRaw) || unwrap(message.message);

        const type = ['imageMessage', 'videoMessage', 'audioMessage'].find((t) => q?.[t]);
        if (!type) return client.sendMessage(jid, { text: box(`│ *⚠️ RÉPONDS À UN MÉDIA*`, `│ *puis tape ${config.prefix}${cmd}*`) }, { quoted: message });

        const buffer = await downloadMediaMessage({ key: message.key, message: { [type]: q[type] } }, 'buffer', {});

        if (cmd === 'vv') {
            const k = type.replace('Message', '');
            return client.sendMessage(jid, { [k]: buffer, caption: q[type].caption || '', ...(k === 'audio' ? { mimetype: 'audio/mpeg' } : {}) }, { quoted: message });
        }

        if (type === 'audioMessage') return client.sendMessage(jid, { text: box(`│ *❌ L'audio ne peut pas devenir un sticker*`) }, { quoted: message });
        const sticker = new Sticker(buffer, { pack: 'mini-akane', author: 'akane x light', type: 'full', quality: 60 });
        return client.sendMessage(jid, await sticker.toMessage(), { quoted: message });
    }
};
