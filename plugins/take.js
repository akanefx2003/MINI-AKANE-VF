// plugins/take.js
// .take <nom> -> réponds à un sticker : renvoie le même sticker avec ce nom de pack
import { downloadMediaMessage, normalizeMessageContent } from 'akane-baileys';

// découpe un fichier WebP en blocs [type, données]
function readChunks(webp) {
    if (webp.toString('ascii', 0, 4) !== 'RIFF' || webp.toString('ascii', 8, 12) !== 'WEBP') throw new Error('ce sticker n\'est pas au format WebP');
    const chunks = [];
    for (let i = 12; i + 8 <= webp.length;) {
        const size = webp.readUInt32LE(i + 4);
        chunks.push([webp.toString('ascii', i, i + 4), webp.subarray(i + 8, i + 8 + size)]);
        i += 8 + size + (size % 2);
    }
    return chunks;
}

// remplace le nom du pack, sans toucher à l'image ni à l'animation
export function rename(webp, packname) {
    const chunks = readChunks(webp).filter(([type]) => type !== 'EXIF');

    // un sticker fixe simple n'a pas l'en-tête VP8X, obligatoire pour les métadonnées
    if (!chunks.some(([type]) => type === 'VP8X')) {
        const [type, data] = chunks.find(([t]) => t === 'VP8 ' || t === 'VP8L') || [];
        if (!type) throw new Error('sticker illisible');
        let width, height, flags = 0;
        if (type === 'VP8 ') {
            width = data.readUInt16LE(6) & 0x3fff;
            height = data.readUInt16LE(8) & 0x3fff;
        } else {
            const bits = data.readUInt32LE(1);
            width = (bits & 0x3fff) + 1;
            height = ((bits >>> 14) & 0x3fff) + 1;
            if ((bits >>> 28) & 1) flags |= 0x10;      // transparence
        }
        const header = Buffer.alloc(10);
        header[0] = flags;
        header.writeUIntLE(width - 1, 4, 3);
        header.writeUIntLE(height - 1, 7, 3);
        chunks.unshift(['VP8X', header]);
    }

    const json = Buffer.from(JSON.stringify({
        'sticker-pack-id': 'akane-sticker-pack',
        'sticker-pack-name': packname,
        'sticker-pack-publisher': '',
        emojis: [],
    }), 'utf8');
    const head = Buffer.from([0x49, 0x49, 0x2A, 0x00, 0x08, 0x00, 0x00, 0x00, 0x01, 0x00, 0x41, 0x57, 0x07, 0x00, 0x00, 0x00, 0x00, 0x00, 0x16, 0x00, 0x00, 0x00]);
    head.writeUInt32LE(json.length, 14);
    chunks.push(['EXIF', Buffer.concat([head, json])]);

    const body = Buffer.concat(chunks.map(([type, data]) => {
        const chunk = Buffer.alloc(8 + data.length + (data.length % 2));
        chunk.write(type, 0, 'ascii');
        chunk.writeUInt32LE(data.length, 4);
        chunk.set(data, 8);
        if (type === 'VP8X') chunk[8] |= 0x08;          // drapeau métadonnées
        return chunk;
    }));
    const riff = Buffer.alloc(12);
    riff.write('RIFF', 0, 'ascii');
    riff.writeUInt32LE(body.length + 4, 4);
    riff.write('WEBP', 8, 'ascii');
    return Buffer.concat([riff, body]);
}

export default {
    name: 'take',
    commands: ['take'],
    category: 'media',
    async handler(client, message, args = []) {
        const chat = message.key.remoteJid;
        const say = (text) => client.sendMessage(chat, { text }, { quoted: message });
        const ctx = normalizeMessageContent(message.message)?.extendedTextMessage?.contextInfo;
        // un sticker avec son est rangé dans une enveloppe à part
        const raw = ctx?.quotedMessage?.audioStickerMessage?.message || ctx?.quotedMessage;
        const sticker = normalizeMessageContent(raw)?.stickerMessage;
        const name = args.join(' ').trim().slice(0, 40);

        if (!sticker) return say('> *Réponds à un sticker avec .take nom*');
        if (!name) return say('> *Écris le nom : .take boruto*');
        if (sticker.isLottie) return say('> *Ce type de sticker ne peut pas être renommé.*');

        try {
            const key = { remoteJid: chat, id: ctx.stanzaId, participant: ctx.participant };
            const get = (content) => downloadMediaMessage({ key, message: content }, 'buffer', {});
            const data = rename(await get({ stickerMessage: sticker }), name);
            const sound = sticker.audioMessage ? await get({ audioMessage: sticker.audioMessage }) : null;
            await client.sendMessage(chat, { sticker: data, isAnimated: !!sticker.isAnimated, ...(sound ? { sound } : {}) }, { quoted: message });
        } catch (e) {
            console.error('[TAKE]:', e.message);
            await say(`> *Impossible de renommer : ${e.message.slice(0, 150)}*`);
        }
    }
};
