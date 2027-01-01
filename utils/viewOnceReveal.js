import * as B from 'akane-baileys';
import pino from 'pino';
import { getStoredMessage } from '../lib/messageStore.js';

const logger = pino({ level: 'silent' });

const WRAPPERS = [
    'ephemeralMessage',
    'viewOnceMessage',
    'viewOnceMessageV2',
    'viewOnceMessageV2Extension',
    'documentWithCaptionMessage',
    'editedMessage'
];

export function unwrap(msg) {
    let cur = msg || {};
    for (let i = 0; i < 6; i++) {
        const w = WRAPPERS.find((k) => cur && cur[k] && cur[k].message);
        if (!w) break;
        cur = cur[w].message;
    }
    return cur;
}

export const REDACTED_TEXT =
    "❌ WhatsApp ne m'a pas envoyé ce média view-once. Réponds-y à nouveau avec le bot connecté en Android.";

async function download(sock, key, cur, node, type) {
    try {
        return await B.downloadMediaMessage(
            { key, message: cur },
            'buffer',
            {},
            {
                logger,
                reuploadRequest: (msg) => sock.updateMediaMessage(msg)
            }
        );
    } catch {
        const stream = await B.downloadContentFromMessage(node, type);
        const chunks = [];
        for await (const c of stream) chunks.push(c);
        return Buffer.concat(chunks);
    }
}

export async function fetchMedia(sock, m, q) {
    const key = {
        remoteJid: m.from || m.key.remoteJid,
        id: q.id,
        fromMe: !!q.fromMe,
        ...(m.isGroup ? { participant: q.sender } : {})
    };

    const sources = [];

    try {
        const orig = getStoredMessage(key.remoteJid, q.id);
        if (orig?.message) sources.push(orig.message);
    } catch {}

    if (q.fakeObj?.message) sources.push(q.fakeObj.message);

    let sawShell = false;
    let lastErr = null;

    for (const src of sources) {
        const content = unwrap(src);
        const type = Object.keys(content || {}).find((k) =>
            ['imageMessage', 'videoMessage', 'audioMessage', 'documentMessage'].includes(k)
        );
        if (!type) continue;

        const node = content[type];

        if (!(node.mediaKey && node.mediaKey.length && (node.url || node.directPath))) {
            sawShell = true;
            continue;
        }

        try {
            const buffer = await download(sock, key, content, node, type.replace('Message', ''));
            if (buffer && buffer.length) {
                return { buffer, type: type.replace('Message', ''), node };
            }
        } catch (e) {
            lastErr = e;
        }
    }

    const err = new Error(
        sawShell && !lastErr
            ? REDACTED_TEXT
            : "Impossible de télécharger le média. Réponds au view-once AVANT de l'ouvrir sur ton téléphone."
    );
    err.redacted = sawShell && !lastErr;
    throw err;
}