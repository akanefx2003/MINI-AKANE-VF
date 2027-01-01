import { normalizeMessageContent } from 'akane-baileys';
import { fetchMedia, unwrap } from '../utils/viewOnceReveal.js';

export default {
    name: 'viewonce',
    commands: ['vv', 'viewonce'],
    category: 'media',
    async handler(client, message) {
        const chat = message.key.remoteJid;
        const say = (text) => client.sendMessage(chat, { text }, { quoted: message });

        const own = normalizeMessageContent(message.message);
        const ctx = own?.extendedTextMessage?.contextInfo
            || own?.imageMessage?.contextInfo
            || own?.videoMessage?.contextInfo;

        if (!ctx?.quotedMessage) {
            return say('> *Réponds à un message view-once avec la commande .vv*');
        }

        const targetMsg = ctx.quotedMessage;
        const unwrapped = unwrap(targetMsg);
        const isMedia = ['imageMessage', 'videoMessage', 'audioMessage', 'documentMessage']
            .some((k) => unwrapped[k]);

        if (!isMedia) {
            return say('> *Ce message ne contient pas de média view-once.*');
        }

        const q = {
            id: ctx.stanzaId,
            sender: ctx.participant || chat,
            fromMe: false,
            fakeObj: { message: targetMsg }
        };

        const m = {
            from: chat,
            isGroup: chat.endsWith('@g.us'),
            key: message.key
        };

        try {
            const { buffer, type, node } = await fetchMedia(client, m, q);
            const caption = '🔓 *View-once débloqué*';

            if (type === 'image') {
                await client.sendMessage(chat, { image: buffer, caption }, { quoted: message });
            } else if (type === 'video') {
                await client.sendMessage(chat, { video: buffer, caption }, { quoted: message });
            } else if (type === 'audio') {
                await client.sendMessage(chat, {
                    audio: buffer,
                    mimetype: node.mimetype || 'audio/mp4',
                    ptt: true
                }, { quoted: message });
            } else if (type === 'document') {
                await client.sendMessage(chat, {
                    document: buffer,
                    mimetype: node.mimetype || 'application/octet-stream',
                    fileName: node.fileName || 'viewonce'
                }, { quoted: message });
            }
        } catch (e) {
            console.error('[VV]:', e);
            await say(`> *${e.message}*`);
        }
    }
};