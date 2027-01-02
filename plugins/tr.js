// plugins/tr.js
// .tr bonjour        -> traduit en anglais
// .tr es bonjour     -> traduit en espagnol
// En répondant à un message :
// .tr merci à toi    -> ta phrase traduite part en réponse à ce message
// .tr es merci       -> pareil, en espagnol
// .tr fr             -> traduit SON message en français, en réponse à ce message
// .trdm ...          -> le résultat arrive seulement dans ton DM
import { normalizeMessageContent } from 'akane-baileys';

// liste fermée : « .tr je suis là » ne doit pas prendre « je » pour une langue
const LANGS = ['fr', 'en', 'es', 'de', 'it', 'pt', 'nl', 'ar', 'ru', 'zh', 'ja', 'ko', 'hi', 'tr', 'wo', 'ff', 'bm', 'ha', 'sw', 'yo', 'ln', 'pl', 'uk', 'vi', 'th', 'id'];

async function getJson(url) {
    const res = await fetch(url, { signal: AbortSignal.timeout(10000) });
    if (!res.ok) throw new Error(`service indisponible (${res.status})`);
    return res.json();
}

// deux services : si le premier refuse (trop de requêtes), on essaie le second
const SERVICES = [
    async (text, to) => {
        const code = to === 'zh' ? 'zh-CN' : to;
        const data = await getJson(`https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${code}&dt=t&q=${encodeURIComponent(text)}`);
        return data[0].map((part) => part[0]).join('');
    },
    async (text, to) => {
        const pair = encodeURIComponent(`Autodetect|${to}`);
        const data = await getJson(`https://api.mymemory.translated.net/get?q=${encodeURIComponent(text)}&langpair=${pair}`);
        if (Number(data.responseStatus) !== 200) throw new Error('service de secours indisponible');
        return data.responseData.translatedText;
    },
];

async function translate(text, to) {
    let last;
    for (const service of SERVICES) {
        try {
            const out = await service(text, to);
            if (out) return out;
        } catch (e) { last = e; console.error('[TRADUIRE]:', e.message); }
    }
    throw last || new Error('aucune traduction');
}

const textOf = (msg) => {
    const m = normalizeMessageContent(msg);
    return m?.conversation || m?.extendedTextMessage?.text || m?.imageMessage?.caption || m?.videoMessage?.caption || '';
};

export default {
    name: 'traduire',
    commands: ['tr', 'translate', 'traduit', 'trdm'],
    category: 'outils',
    async handler(client, message) {
        const chat = message.key.remoteJid;
        const own = normalizeMessageContent(message.message);
        const [first = '', ...words] = textOf(own).trim().split(/[ \t]+/);
        const isDM = first.toLowerCase().endsWith('trdm');
        let texte = words.join(' ').trim();

        const ctx = (own?.extendedTextMessage || own?.imageMessage || own?.videoMessage)?.contextInfo;
        const quotedText = ctx?.quotedMessage ? textOf(ctx.quotedMessage) : '';

        let to = 'en';
        const code = texte.split(/\s+/)[0].toLowerCase();
        // un code seul, sans message cité, reste un texte à traduire
        if (LANGS.includes(code) && (texte.length > code.length || quotedText)) {
            to = code;
            texte = texte.slice(code.length).trim();
        }
        texte = texte || quotedText;

        const me = String(client.user?.id || '').replace(/:\d+(?=@)/, '');
        const dm = message.key.fromMe ? me : (message.key.participantPn || message.key.participant || chat).replace(/:\d+(?=@)/, '');

        // envoi brut : pas de bouton « Voir la chaîne »
        const send = (jid, text, contextInfo) => client.relayMessage(jid,
            { extendedTextMessage: { text, ...(contextInfo && { contextInfo }) } },
            { messageId: '3EB0' + Math.random().toString(16).slice(2, 20).toUpperCase() });

        try { await client.sendMessage(chat, { delete: message.key }); }
        catch (e) { console.error('[SUPPRESSION]:', e.message); }

        // les erreurs vont dans ton DM, la personne ne les voit pas
        if (!texte) return send(dm, 'Écris un texte après .tr ou réponds à un message.');
        try {
            const result = await translate(texte, to);
            // si tu avais répondu à quelqu'un, la traduction répond à son message
            const quote = !isDM && ctx?.stanzaId
                ? { stanzaId: ctx.stanzaId, participant: ctx.participant, quotedMessage: ctx.quotedMessage }
                : undefined;
            await send(isDM ? dm : chat, result, quote);
        } catch (e) {
            await send(dm, `Traduction impossible : ${e.message.slice(0, 150)}`);
        }
    }
};
