// plugins/clean.js
// {prefix}clean -> vide la discussion (côté compte du bot uniquement)

export default {
    name: 'clean',
    version: '2.0.0',
    description: 'Efface la discussion',
    commands: ['clean'],
    category: 'groupe',

    async handler(client, message) {
        const chat = message.key.remoteJid;

        // Réservé au compte du bot : cela efface SON historique
        if (!message.key.fromMe) {
            return client.sendMessage(chat, { text: '> *Commande réservée au propriétaire.*' }, { quoted: message });
        }

        try {
            await client.chatModify({
                clear: true,
                lastMessages: [{ key: message.key, messageTimestamp: message.messageTimestamp }]
            }, chat);
        } catch (e) {
            console.error('[CLEAN]:', e.message);
            await client.sendMessage(chat, { text: '> *Impossible d\'effacer la discussion.*' });
        }
    }
};
