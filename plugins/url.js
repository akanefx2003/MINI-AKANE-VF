// Raccourcisseur TinyURL (sans clé) — si ça échoue on garde le lien complet
async function shortenUrl(longUrl) {
    try {
        const res = await fetch(`https://tinyurl.com/api-create.php?url=${encodeURIComponent(longUrl)}`);
        const short = (await res.text()).trim();
        return short.startsWith('http') ? short : longUrl;
    } catch { return longUrl; }
}

export default {
    name:        'url',
    version:     '1.0.0',
    description: 'Upload a media and get its direct CDN link',
    author:      'AkaneMD',
    commands:    ['url'],
    category:    'media',

    async handler(client, message, args, { box, S }) {
        const jid    = message.key.remoteJid;
        const sender = message.key.participant || message.key.remoteJid;

        const quoted = message.message?.extendedTextMessage?.contextInfo?.quotedMessage;

        // ── Pas de média cité ──────────────────────────────────────────────
        if (!quoted) {
            return client.sendMessage(jid, {
                text: box(
                    `│ *🔗 URL UPLOADER*`, `│`,
                    `│ *⚠️ REPLY TO A MEDIA*`,
                    `│ *TO GET ITS LINK !*`, `│`,
                    `│ *📁 SUPPORTED :*`,
                    `│ 🖼️ Image • 🎥 Video`,
                    `│ 🎵 Audio • 📄 Document`, `│`,
                    `│ *💡 Reply to a media then type .url*`,
                ),
                nativeFlow: S.chan
            }, { quoted: message });
        }

        const mediaData = quoted.imageMessage
            || quoted.videoMessage
            || quoted.audioMessage
            || quoted.documentMessage;

        if (!mediaData) {
            return client.sendMessage(jid, {
                text: box(`│ *❌ UNSUPPORTED MEDIA*`, `│`, `│ *Reply to an image, video,*`, `│ *audio or document.*`),
                nativeFlow: S.chan
            }, { quoted: message });
        }

        // Réaction d'attente
        await client.sendMessage(jid, { react: { text: '⏳', key: message.key } });

        try {
            // ── Télécharger le média du message cité ──────────────────────
            const { downloadMediaMessage } = await import('@itsliaaa/baileys');
            const fakeMsg = { key: { ...message.key }, message: quoted };
            const buffer  = await downloadMediaMessage(fakeMsg, 'buffer', {});

            if (!buffer || buffer.length === 0) throw new Error('Unable to download the media');

            // ── Déterminer l'extension ────────────────────────────────────
            let extension = 'bin';
            try {
                const { fileTypeFromBuffer } = await import('file-type');
                const type = await fileTypeFromBuffer(buffer);
                extension  = type?.ext || quoted.documentMessage?.fileName?.split('.').pop() || 'bin';
            } catch (e) {
                extension = quoted.documentMessage?.fileName?.split('.').pop() || 'bin';
            }

            // ── Upload vers CDN Crysnovax ─────────────────────────────────
            const fileName = `akane_${Date.now()}.${extension}`;
            const boundary = '----FormBoundary' + Math.random().toString(36).slice(2);

            // Construire le multipart/form-data manuellement (sans axios ni form-data)
            const header = Buffer.from(
                `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${fileName}"\r\nContent-Type: application/octet-stream\r\n\r\n`
            );
            const footer  = Buffer.from(`\r\n--${boundary}--\r\n`);
            const body    = Buffer.concat([header, buffer, footer]);

            const ctrl    = new AbortController();
            const timeout = setTimeout(() => ctrl.abort(), 20000);

            const res = await fetch('https://cdn.crysnovax.link/upload', {
                method:  'POST',
                signal:  ctrl.signal,
                headers: { 'Content-Type': `multipart/form-data; boundary=${boundary}` },
                body,
            });
            clearTimeout(timeout);

            const data = await res.json();
            let link   = data?.url || data?.link || (typeof data === 'string' ? data : null);
            if (typeof link === 'object') link = link?.url || link?.link;
            if (!link) throw new Error('CDN did not return a link');
            link = await shortenUrl(link.trim());

            const sizeMB = (buffer.length / 1024 / 1024).toFixed(2);
            await client.sendMessage(jid, { react: { text: '✅', key: message.key } });

            const typeLabel = quoted.imageMessage ? '🖼️ Image'
                : quoted.videoMessage   ? '🎥 Video'
                : quoted.audioMessage   ? '🎵 Audio'
                : `📄 ${quoted.documentMessage?.fileName || `file.${extension}`}`;

            // Texte seul (le média n'est pas renvoyé) + bouton pour copier le lien
            await client.sendMessage(jid, {
                text: box(
                    `│ *✅ LINK GENERATED !*`, `│`,
                    `│ *${typeLabel} • ${sizeMB} MB*`, `│`,
                    `│ *🌐 LINK :*`,
                    `│ ${link}`,
                ),
                nativeFlow: [{ text: '📋 Copy link', copy: link }]
            }, { quoted: message });

        } catch (error) {
            await client.sendMessage(jid, { react: { text: '❌', key: message.key } });
            await client.sendMessage(jid, {
                text: box(
                    `│ *❌ UPLOAD FAILED*`, `│`,
                    `│ *${error.message}*`, `│`,
                    `│ *💡 Try again in a few seconds*`,
                ),
                nativeFlow: S.chan
            }, { quoted: message });
        }
    }
};
