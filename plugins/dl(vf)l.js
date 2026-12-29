// plugins/dl.js
// @cat: media

export default {
    name: 'dl',
    version: '1.0.0',
    description: 'Télécharge un son ou une vidéo via le site mini-akane',
    commands: ['dl', 'dlv'],
    category: 'media',
    async handler(client, message, args) {
        const jid = message.key.remoteJid;
        const reply = text => client.sendMessage(jid, { text }, { quoted: message });
        const body = message.message?.conversation || message.message?.extendedTextMessage?.text || '';
        const video = /^\S*dlv\b/i.test(body.trim());
        const q = args.join(' ').trim();
        const { MINI_SITE, MINI_KEY, OWNER_NUMBER } = process.env;

        if (!q) return reply('Écris un titre ou un lien après la commande. *dl* envoie le son, *dlv* la vidéo.');
        if (!MINI_SITE || !MINI_KEY) return reply('Ce bot a un ancien script de déploiement. Mets-le à jour pour utiliser cette commande.');

        await client.sendMessage(jid, { react: { text: '⏳', key: message.key } });
        try {
            const res = await fetch(`${MINI_SITE}/api/download`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ number: OWNER_NUMBER, key: MINI_KEY, q, type: video ? 'video' : 'audio' }),
                signal: AbortSignal.timeout(180000),
            });
            if (!res.ok) {
                const err = await res.json().catch(() => ({}));
                return reply(err.error || 'Le site ne répond pas, réessaie dans un instant.');
            }
            const file = Buffer.from(await res.arrayBuffer());
            const title = decodeURIComponent(res.headers.get('x-title') || 'mini-akane');
            await client.sendMessage(jid, video
                ? { video: file, caption: title }
                : { audio: file, mimetype: 'audio/mp4' }, { quoted: message });
            await client.sendMessage(jid, { react: { text: '✅', key: message.key } });
        } catch (e) {
            console.error('dl :', e.message);
            return reply('Le téléchargement a échoué. Réessaie.');
        }
    }
};
