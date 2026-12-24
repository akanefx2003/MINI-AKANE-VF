// lib/pp.js — récupère et envoie une photo de profil

export default async function sendPP(client, chat, message, jids, caption, mentions = []) {
    let reason = 'aucune photo';

    for (const jid of [...new Set(jids.filter(Boolean))]) {
        for (const type of ['image', 'preview']) {
            try {
                console.log('[PP] essai :', jid, type);
                const url = await client.profilePictureUrl(jid, type, 10000);
                if (!url) continue;

                const res = await fetch(url, { signal: AbortSignal.timeout(20000) });
                if (!res.ok) throw new Error('téléchargement ' + res.status);
                const image = Buffer.from(await res.arrayBuffer());

                // miniature = la version 'preview' de la photo (évite de dépendre de sharp)
                let thumb;
                try {
                    const small = await client.profilePictureUrl(jid, 'preview', 10000);
                    const r = await fetch(small, { signal: AbortSignal.timeout(10000) });
                    if (r.ok) thumb = Buffer.from(await r.arrayBuffer());
                } catch {}

                const content = { image, caption, mentions, mimetype: 'image/jpeg' };
                if (thumb) Object.assign(content, { jpegThumbnail: thumb.toString('base64'), width: 640, height: 640 });

                const sent = await client.sendMessage(chat, content, { quoted: message });
                console.log('[PP] envoyée :', image.length, 'octets | miniature :', !!thumb, '| id :', sent?.key?.id);

                // affiche la réponse de WhatsApp pour ce message
                const watch = (updates) => {
                    for (const u of updates) {
                        if (u.key?.id === sent?.key?.id) console.log('[PP] statut :', JSON.stringify(u.update));
                    }
                };
                client.ev.on('messages.update', watch);
                setTimeout(() => client.ev.off('messages.update', watch), 30000);
                return;
            } catch (e) {
                reason = e.message;
                console.error('[PP]:', jid, type, e.message);
            }
        }
    }

    await client.sendMessage(chat, { text: `> *Photo introuvable.*\nRaison : ${reason}` }, { quoted: message });
}
