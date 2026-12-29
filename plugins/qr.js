// commands/qr.js
// @cat: general
// npm i jsqr sharp

import jsQR from 'jsqr';
import sharp from 'sharp';
import { downloadContentFromMessage } from '@itsliaaa/baileys';

const FOOTER = '> _𝙼𝚒𝚗𝚒-𝚊𝚔𝚊𝚗𝚎 Ⓐ_';

// enlève les enveloppes (éphémère, vue unique, document avec légende)
function unwrap(m) {
    let w;
    while ((w = m?.ephemeralMessage || m?.viewOnceMessage || m?.viewOnceMessageV2 || m?.documentWithCaptionMessage)) m = w.message;
    return m;
}

// image du message répondu, sinon image envoyée avec la commande
function findImage(message) {
    const own = unwrap(message.message);
    const quoted = unwrap(own?.extendedTextMessage?.contextInfo?.quotedMessage);
    for (const m of [quoted, own]) {
        if (m?.imageMessage) return [m.imageMessage, 'image'];
        if (m?.stickerMessage) return [m.stickerMessage, 'sticker'];
        if (m?.documentMessage?.mimetype?.startsWith('image/')) return [m.documentMessage, 'document'];
    }
    return null;
}

async function download(media, type) {
    const chunks = [];
    for await (const chunk of await downloadContentFromMessage(media, type)) chunks.push(chunk);
    return Buffer.concat(chunks);
}

async function readQR(buffer) {
    // plusieurs tailles : un QR trop grand ou trop petit passe parfois inaperçu
    for (const width of [1000, 600, 1600]) {
        const { data, info } = await sharp(buffer)
            .flatten({ background: '#ffffff' })
            .resize({ width })
            .ensureAlpha()
            .raw()
            .toBuffer({ resolveWithObject: true });
        const qr = jsQR(new Uint8ClampedArray(data), info.width, info.height);
        if (qr?.data) return qr.data;
    }
    return null;
}

// format : WIFI:T:WPA;S:nom;P:motdepasse;H:false;;
function parseWifi(text) {
    const fields = {};
    for (const [, key, value] of text.slice(5).matchAll(/([A-Z0-9]+):((?:\\.|[^\\;])*);/gi)) {
        fields[key.toUpperCase()] = value.replace(/\\(.)/g, '$1');
    }
    return fields;
}

export default {
    name: 'qr',
    version: '1.0.0',
    description: 'Lit un QR code (Wi-Fi, lien, texte)',
    commands: ['qr', 'readqr'],
    category: 'general',
    async handler(client, message) {
        const jid = message.key.remoteJid;
        const reply = text => client.sendMessage(jid, { text }, { quoted: message });

        const found = findImage(message);
        if (!found) return reply('Réponds à une image de QR code avec *qr*.');

        try {
            const text = await readQR(await download(...found));
            if (!text) return reply('Je n’arrive pas à lire ce QR code. Essaie une image plus nette, bien cadrée.');

            if (/^WIFI:/i.test(text)) {
                const wifi = parseWifi(text);
                await reply([
                    '*╭⊷🅆🄸🄵🄸*',
                    `*┣ ⌬ Réseau :* ${wifi.S || 'inconnu'}`,
                    `*┣ ⌬ Sécurité :* ${!wifi.T || wifi.T === 'nopass' ? 'aucune' : wifi.T}`,
                    `*┣ ⌬ Mot de passe :* ${wifi.P ? 'message suivant' : 'aucun'}`,
                    '*╰⊷─────────◈*',
                    FOOTER,
                ].join('\n'));
                // seul dans son message, pour le copier d'un appui
                if (wifi.P) await reply(wifi.P);
                return;
            }

            return reply(`*Contenu du QR code :*\n${text}`);
        } catch (e) {
            console.error('qr :', e.message);
            return reply('La lecture a échoué. Renvoie l’image et réessaie.');
        }
    }
};
