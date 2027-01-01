// plugins/traduire.js
import { normalizeMessageContent } from 'akane-baileys';
import { translate } from '@vitalets/google-translate-api';

export default {
    name: 'traduire',
    commands: ['tr', 'translate', 'traduit', 'trdm'],
    category: 'outils',
    async handler(client, message, args = []) {
        const chat = message.key.remoteJid;

        // Génère un ID pour relayMessage
        const genId = () => typeof client.generateMessageTag === 'function'
            ? client.generateMessageTag()
            : '3EB0' + Math.random().toString(16).slice(2, 20).toUpperCase();

        // Envoi brut (sans citation ni bouton "Voir la chaîne")
        const sendPlain = async (target, text) => {
            if (typeof client.relayMessage === 'function') {
                await client.relayMessage(target, {
                    extendedTextMessage: { text }
                }, { messageId: genId() });
            } else {
                await client.sendMessage(target, { text });
            }
        };

        // Nettoyage des JID (enlève :device si présent)
        const cleanJid = (j) => (j ? j.split(':')[0] : j);

        // Suppression fiable du message tapé pour tout le monde
        const deleteCmd = async () => {
            try {
                const deleteKey = {
                    remoteJid: chat,
                    fromMe: message.key.fromMe,
                    id: message.key.id,
                    ...(message.key.participant
                        ? { participant: cleanJid(message.key.participant) }
                        : {})
                };
                await client.sendMessage(chat, { delete: deleteKey });
            } catch (e) {
                console.error('[SUPPRESSION]:', e.message);
            }
        };

        // Extraction robuste du texte (normal ou légende)
        const extractText = (msg) => {
            const m = normalizeMessageContent(msg);
            if (!m) return '';
            return m.conversation
                || m.extendedTextMessage?.text
                || m.imageMessage?.caption
                || m.videoMessage?.caption
                || '';
        };

        const own = normalizeMessageContent(message.message);
        const bodyText = extractText(own);

        // Détection de la commande trdm
        const firstWord = bodyText.trim().split(/\s+/)[0] || '';
        const cleanCmd = firstWord.replace(/^[!.\/#-]+/, '').toLowerCase();
        const isDM = cleanCmd === 'trdm';

        // 1. Supprimer la commande tapée pour tout le monde
        await deleteCmd();

        // 2. Texte cité si le message est une réponse
        const quotedRaw = own?.extendedTextMessage?.contextInfo?.quotedMessage
            || own?.imageMessage?.contextInfo?.quotedMessage
            || own?.videoMessage?.contextInfo?.quotedMessage;
        const quotedText = extractText(quotedRaw);

        const isLangCode = (str) => /^[a-z]{2}(?:-[a-z]{2})?$/i.test(str);

        let targetLang = 'en'; // Anglais par défaut
        let texte = '';

        if (args.length > 1 && isLangCode(args[0])) {
            // Ex: ".tr fr hello" ou ".trdm fr hello"
            targetLang = args[0].toLowerCase();
            texte = args.slice(1).join(' ').trim();
        } else if (args.length === 1 && isLangCode(args[0]) && quotedText) {
            // Ex: répondre à un message avec ".tr fr" ou ".trdm fr"
            targetLang = args[0].toLowerCase();
            texte = quotedText;
        } else {
            // Ex: ".tr salut" ou répondre avec ".tr"
            texte = args.join(' ').trim() || quotedText;
        }

        // 3. Destination : DM pour trdm, sinon chat actuel
        const sender = message.key.participantPn
            || message.key.participant
            || (message.key.fromMe ? client.user?.id : message.key.remoteJid);

        let dmJid = cleanJid(sender);
        if (dmJid && !dmJid.includes('@')) dmJid += '@s.whatsapp.net';

        const destination = isDM ? dmJid : chat;

        if (!texte) {
            return sendPlain(destination, 'Veuillez fournir un texte à traduire ou répondre à un message.');
        }

        // 4. Traduction et envoi
        try {
            const { text: traduction } = await translate(texte, { to: targetLang });
            await sendPlain(destination, traduction);
        } catch (e) {
            console.error('[TRADUIRE]:', e);
            const errMsg = e.name === 'TooManyRequestsError'
                ? 'Trop de requêtes. Veuillez réessayer plus tard.'
                : `Erreur de traduction : ${e.message.slice(0, 150)}`;
            await sendPlain(destination, errMsg);
        }
    }
};