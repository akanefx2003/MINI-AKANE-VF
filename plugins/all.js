// plugins/tous.js
// -tous [message] -> @tous natif de WhatsApp (ouvert à tous)
import { normalizeMessageContent } from 'akane-baileys';

export default {
    name: 'tous',
    commands: ['tous', 'all', 'tagall'],
    category: 'groupe',
    async handler(client, message, args = []) {
        const chat = message.key.remoteJid;
        const say = (text) => client.sendMessage(chat, { text }, { quoted: message });
        if (!chat.endsWith('@g.us')) return say('> *Commande réservée aux groupes*');

        // sans texte après la commande, on reprend le message auquel on répond
        const own = normalizeMessageContent(message.message);
        const quoted = normalizeMessageContent(own?.extendedTextMessage?.contextInfo?.quotedMessage);
        const texte = args.join(' ').trim() || quoted?.conversation || quoted?.extendedTextMessage?.text || '';

        try {
            await client.sendMentionAll(chat, texte);
        } catch (e) {
            console.error('[TOUS]:', e.message);
            await say(`> *Mention impossible : ${e.message.slice(0, 150)}*`);
        }
    }
};
