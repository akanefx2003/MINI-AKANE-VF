// export.js — mode "script" : une fois le numéro associé sur le site, le bot s'envoie à lui-même un deploy.js
// (code de téléchargement du bot + session WhatsApp intégrée). Le runner l'arrête ensuite (voir finishExport).
// Activé seulement si le runner lance le bot avec BOT_EXPORT=1.
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TEMPLATE = path.join(__dirname, 'deploy-template.txt');
const EN = process.env.BOT_LANG === 'en';
let busy = false, done = false;

export function buildDeployScript({ number, sessionDir, prefix, themeImage, lang, url, public: isPublic }) {
    const files = {};
    for (const f of fs.readdirSync(sessionDir)) {
        const p = path.join(sessionDir, f);
        if (fs.statSync(p).isFile()) files[f] = fs.readFileSync(p).toString('base64');
    }
    if (!files['creds.json']) throw new Error('session not ready (no creds.json)');
    const session = zlib.gzipSync(Buffer.from(JSON.stringify(files))).toString('base64');
    const cfg = JSON.stringify({ number, prefix, themeImage, lang, url, public: !!isPublic });
    return fs.readFileSync(TEMPLATE, 'utf-8')
        .split('__NUMBER__').join(number)
        .split('__CONFIG__').join(cfg)
        .split('__SESSION__').join(session);
}

// Message d'explications envoyé AVANT le code
const GC_LINK = 'https://chat.whatsapp.com/F9yJB6Xnbks55gS6URvdX2';
const HOST_LINK = 'https://rl.katabump.fr/2def14';
export function introText({ prefix, theme }) {
    const head = `*╭⊷─────────◈*\n*┣ ⌬ mini-akane v1.0.0*\n*┣ ⌬ ${EN ? 'prefix' : 'préfixe'} : ${prefix}*\n*┣ ⌬ theme: ${theme}*\n*┣ ⌬ gc-link :* ${GC_LINK}\n`;
    const steps = EN
        ? `*┣➊ Create a Katabump account :* ${HOST_LINK}\n*┣➋ Create your server*\n*┣➌ Then open your server and create a file named* \`index.js\` *and paste the code I send right after this message*\n*┣➍ Save and start the server, then wait a few minutes*\n*┣➎ When you see "connected" in the console, your bot is deployed*\n`
        : `*┣➊ Crée un compte Katabump :* ${HOST_LINK}\n*┣➋ Crée ton serveur*\n*┣➌ Ensuite va sur ton serveur et crée un fichier que tu nommeras* \`index.js\` *puis colle dedans le code que je t'envoie juste après ce message*\n*┣➍ Enregistre et démarre le serveur, puis patiente quelques minutes*\n*┣➎ Enfin, quand tu verras "connected" dans la console, ça veut dire que le bot est déployé*\n`;
    return head + steps + '*╰⊷─────────◈*\n> *_𝙼𝚒𝚗𝚒-𝚊𝚔𝚊𝚗𝚎 ⚉_*';
}

// WhatsApp accepte ~65 000 caractères par message : au-delà, le code part en fichier index.js
const MAX_TEXT = 60000;
// Au-delà, on ne met pas le code dans un bouton « copier » (limite WhatsApp non vérifiée) : il reste dans le message suivant
const MAX_COPY_BTN = 30000;

export async function exportDeployScript(sock, { sessionDir }) {
    if (done || busy) return;
    busy = true;
    try {
        const number = sock.user.id.split(':')[0].split('@')[0];
        const url = process.env.BOT_EXPORT_URL;
        if (!url) throw new Error('BOT_EXPORT_URL missing');
        const prefix = process.env.BOT_PREFIX || '.';
        // la session est ajoutée directement dans le code
        const script = buildDeployScript({
            number, sessionDir, url, prefix,
            themeImage: process.env.BOT_THEME_IMAGE || '',
            lang: EN ? 'en' : 'fr',
            public: process.env.BOT_PUBLIC === '1'
        });
        const jid = `${number}@s.whatsapp.net`;
        // Boutons dans le même cadre que les explications : copier la session (= le code complet) et voir le tuto
        const L = EN ? { copy: '📋 COPY SESSION', tuto: 'WATCH THE TUTORIAL 🍁' } : { copy: '📋 COPIER LA SESSION', tuto: 'VOIR LE TUTO 🍁' };
        const buttons = [];
        if (script.length <= MAX_COPY_BTN) buttons.push({ text: L.copy, copy: script });
        if (/^https?:\/\//.test(process.env.BOT_TUTO_URL || '')) buttons.push({ text: L.tuto, url: process.env.BOT_TUTO_URL });
        await sock.sendMessage(jid, { text: introText({ prefix, theme: process.env.BOT_THEME || 'Aqua oshino' }), ...(buttons.length ? { nativeFlow: buttons } : {}) });
        if (script.length <= MAX_TEXT) {
            await sock.sendMessage(jid, { text: script });
        } else {
            await sock.sendMessage(jid, {
                document: Buffer.from(script, 'utf-8'), fileName: 'index.js', mimetype: 'application/javascript',
                caption: EN ? 'This is the code: upload this file as index.js on your server.' : 'Voici le code : mets ce fichier tel quel sur ton serveur (index.js).'
            });
        }
        done = true;
        console.log('📦 EXPORT_DONE'); // lu par le runner : il arrête ce bot et efface sa session
    } finally { busy = false; }
}
