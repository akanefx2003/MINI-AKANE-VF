// plugins/getpp.js
// {prefix}getpp  (en réponse, mention, numéro, ou seul)
import sendPP from '../lib/pp.js';

const num = (jid) => (jid || '').split('@')[0].split(':')[0];

export default {
    name: 'getpp',
    version: '2.0.0',
    description: 'Récupère la photo de profil d\'une personne',
    commands: ['getpp'],
    category: 'settings',

    async handler(client, message, args) {
        const chat = message.key.remoteJid;
        const ctx = message.message?.extendedTextMessage?.contextInfo || {};
        const typed = args.join('').replace(/\D/g, '');

        const target = ctx.mentionedJid?.[0]
            || (typed.length >= 8 ? `${typed}@s.whatsapp.net` : null)
            || ctx.participant
            || (chat.endsWith('@g.us') ? message.key.participant : chat);

        // essaie aussi l'autre identifiant (numéro <-> LID)
        let other = {};
        try { other = await client.findUserId(target); } catch {}

        await sendPP(client, chat, message, [target, other?.phoneNumber, other?.lid], `> *Photo de @${num(target)}*`, [target]);
    }
};
