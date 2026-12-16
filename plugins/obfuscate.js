// plugins/obfuscate.js — Obscurcit un fichier .js (envoyé ou cité)
import { downloadMediaMessage } from '@itsliaaa/baileys';
import JavaScriptObfuscator from 'javascript-obfuscator';

// Réglages pour Node.js serveur (selfDefending / debugProtection désactivés exprès : ils font planter un bot)
const OPTIONS = {
    compact: true,
    controlFlowFlattening: true, controlFlowFlatteningThreshold: 0.75,
    deadCodeInjection: true, deadCodeInjectionThreshold: 0.3,
    identifierNamesGenerator: 'hexadecimal',
    numbersToExpressions: true, renameGlobals: false,
    selfDefending: false, debugProtection: false,
    stringArray: true, stringArrayEncoding: ['base64'], stringArrayThreshold: 0.85,
    splitStrings: true, splitStringsChunkLength: 8,
    transformObjectKeys: true, unicodeEscapeSequence: false
};

export default {
    name: 'obfuscate',
    version: '1.0.0',
    description: 'Obscurcit un fichier .js',
    commands: ['obfuscate', 'obs'],
    category: 'media',

    async handler(client, message, args, { box, config }) {
        const jid = message.key.remoteJid;
        const quoted = message.message?.extendedTextMessage?.contextInfo?.quotedMessage;
        const doc = quoted?.documentMessage || quoted?.documentWithCaptionMessage?.message?.documentMessage || message.message?.documentMessage;

        if (!doc) return client.sendMessage(jid, { text: box(`│ *🔒 OBFUSCATE*`, `│`, `│ *Réponds à un fichier .js*`, `│ *avec ${config.prefix}obfuscate*`) }, { quoted: message });
        if (!doc.fileName?.toLowerCase().endsWith('.js')) return client.sendMessage(jid, { text: box(`│ *❌ CE FICHIER N'EST PAS UN .js*`) }, { quoted: message });

        try {
            await client.sendMessage(jid, { text: box(`│ *⏳ OBSCURCISSEMENT EN COURS...*`) }, { quoted: message });
            const buffer = await downloadMediaMessage({ key: message.key, message: { documentMessage: doc } }, 'buffer', {});
            if (!buffer?.length) throw new Error('Téléchargement du fichier impossible');

            const out = JavaScriptObfuscator.obfuscate(buffer.toString('utf-8'), OPTIONS).getObfuscatedCode();
            return client.sendMessage(jid, {
                document: Buffer.from(out, 'utf-8'),
                fileName: doc.fileName.replace(/\.js$/i, '.obf.js'),
                mimetype: 'application/javascript',
                caption: box(`│ *✅ FICHIER OBSCURCI*`)
            }, { quoted: message });
        } catch (err) {
            console.error('❌ obfuscate :', err.message);
            return client.sendMessage(jid, { text: box(`│ *❌ ERREUR : ${err.message}*`) }, { quoted: message });
        }
    }
};
