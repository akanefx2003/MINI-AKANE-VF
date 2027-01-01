// plugins/addpack.js
// -addpack [numéro ou nom]      (en réponse à un sticker)
// -packname [numéro] nouveau nom (en réponse à un pack, ou avec son numéro)

export default {
    name: 'addpack',
    commands: ['addpack', 'packname'],
    category: 'media',
    async handler(client, message, args = [], { config } = {}) {
        const chat = message.key.remoteJid;
        const say = (text) => client.sendMessage(chat, { text }, { quoted: message });
        const body = message.message?.extendedTextMessage?.text || message.message?.conversation || '';
        const cmd = body.slice((config?.prefix || '-').length).trim().split(/\s+/)[0].toLowerCase();
        const owner = message.key.fromMe ? client.user.id : (message.key.participant || chat);

        try {
            let result;
            if (cmd === 'packname') {
                const hasNumber = args.length > 1 && /^\d+$/.test(args[0]);
                const number = hasNumber ? Number(args[0]) : undefined;
                const name = args.slice(hasNumber ? 1 : 0).join(' ').trim();
                result = await client.renameStickerPack(message, name, number);
            } else {
                result = await client.addStickerFromMessage(message, args.join(' ').trim() || '1');
            }

            await client.sendStickerPack(chat, owner, result.number, message);
            await say(`> *Pack ${result.number} : ${result.pack.name} (${result.pack.files.length}/60)*`);
        } catch (e) {
            console.error('[ADDPACK]:', e.message);
            await say(`> *${e.message.slice(0, 150)}*`);
        }
    }
};
