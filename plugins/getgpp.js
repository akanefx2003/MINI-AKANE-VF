// plugins/getgpp.js
// {prefix}getgpp  -> photo du groupe actuel
import sendPP from '../lib/pp.js';

export default {
    name: 'getgpp',
    version: '2.0.0',
    description: 'Récupère la photo du groupe',
    commands: ['getgpp'],
    category: 'groupe',

    async handler(client, message) {
        const chat = message.key.remoteJid;
        if (!chat.endsWith('@g.us')) {
            return client.sendMessage(chat, { text: '> *Commande réservée aux groupes.*' }, { quoted: message });
        }
        await sendPP(client, chat, message, [chat], '> *Photo du groupe*');
    }
};
