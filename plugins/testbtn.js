// plugins/testbtn.js
//   {prefix}testbtn -> envoie 3 boutons de test : copier, lien, réponse

export default {
    name: 'testbtn',
    version: '1.0.0',
    description: 'Teste les boutons',
    commands: ['testbtn'],
    category: 'outils',

    async handler(client, message, args, { config }) {
        await client.sendMessage(message.key.remoteJid, {
            text: 'Voici ton code',
            footer: 'mini-akane',
            nativeFlow: [
                { text: '📋 Copier', copy: 'AKANEMD9' },
                { text: '🌐 GitHub', url: 'https://github.com/akanefx2003' },
                { text: '✅ Menu', id: `${config.prefix}menu` },
            ],
        }, { quoted: message });
    },
};
