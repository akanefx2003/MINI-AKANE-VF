// plugins/anticall.js
// {prefix}anticall on | off | (rien = statut)

export default {
    name: 'anticall',
    version: '1.0.0',
    description: 'Rejette les appels des numéros non enregistrés',
    commands: ['anticall'],
    category: 'owner',

    async handler(client, message, args, { config }) {
        const chat = message.key.remoteJid;
        const say = (text) => client.sendMessage(chat, { text }, { quoted: message });
        const p = config?.prefix || '.';

        if (!message.key.fromMe) return say('> *Commande réservée au propriétaire.*');
        if (!client.anticall) return say('> *Anticall non chargé.*');

        const sub = (args[0] || '').toLowerCase();
        if (sub === 'on' || sub === 'off') {
            client.anticall.set(sub === 'on');
            return say(sub === 'on' ? '> *ANTICALL ACTIVÉ 🍒*' : '> *ANTICALL DESACTIVÉ 🍓*');
        }

        return say(
            `> *ANTICALL : ${client.anticall.enabled ? 'ACTIVÉ' : 'DESACTIVÉ'}*\n` +
            `Numéros enregistrés connus : ${client.anticall.contacts}\n` +
            `${p}anticall on / ${p}anticall off`
        );
    }
};
