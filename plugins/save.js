// plugins/save.js
// .save -> réponds à un statut, une photo, vidéo, audio, document, sticker ou texte : il arrive dans ton DM
import { downloadMediaMessage, normalizeMessageContent } from 'akane-baileys';

const TYPES = ['imageMessage', 'videoMessage', 'audioMessage', 'documentMessage', 'stickerMessage'];

// une vue unique est faite pour n'être vue qu'une fois : on ne la copie pas
const isViewOnce = (m) => !!(m?.viewOnceMessage || m?.viewOnceMessageV2 || m?.viewOnceMessageV2Extension
    || m?.ephemeralMessage?.message && isViewOnce(m.ephemeralMessage.message)
    || TYPES.some((t) => m?.[t]?.viewOnce));

export default {
    name: 'save',
    commands: ['save'],
    category: 'media',
    async handler(client, message) {
        const chat = message.key.remoteJid;
        const me = `${client.user.id.split('@')[0].split(':')[0]}@s.whatsapp.net`;
        // le DM de la personne qui tape la commande
        const dm = message.key.fromMe ? me : (message.key.participant || chat);
        const say = (text) => client.sendMessage(dm, { text, linkPreview: null });

        const ctx = normalizeMessageContent(message.message)?.extendedTextMessage?.contextInfo;
        const quoted = ctx?.quotedMessage;

        try {
            if (!quoted) await say('> *Réponds à un statut, un média ou un sticker avec .save*');
            else if (isViewOnce(quoted)) await say('> *Les messages à vue unique ne sont pas enregistrés.*');
            else {
                // un sticker avec son est rangé dans une enveloppe à part
                const content = normalizeMessageContent(quoted.audioStickerMessage?.message || quoted);
                const type = TYPES.find((t) => content?.[t]);
                if (!type) {
                    const text = content?.conversation || content?.extendedTextMessage?.text;
                    await say(text || '> *Ce type de message ne peut pas être enregistré.*');
                } else {
                    const key = { remoteJid: ctx.remoteJid || chat, id: ctx.stanzaId, participant: ctx.participant };
                    const get = (part) => downloadMediaMessage({ key, message: part }, 'buffer', {});
                    const media = content[type];
                    const file = await get({ [type]: media });
                    const out = {
                        imageMessage: () => ({ image: file, caption: media.caption || '' }),
                        videoMessage: () => ({ video: file, caption: media.caption || '', gifPlayback: !!media.gifPlayback }),
                        audioMessage: () => ({ audio: file, mimetype: media.mimetype, ptt: !!media.ptt }),
                        documentMessage: () => ({ document: file, mimetype: media.mimetype, fileName: media.fileName || 'fichier', caption: media.caption || '' }),
                        stickerMessage: () => ({ sticker: file, isAnimated: !!media.isAnimated }),
                    }[type]();
                    if (type === 'stickerMessage' && media.audioMessage) out.sound = await get({ audioMessage: media.audioMessage });
                    await client.sendMessage(dm, out);
                }
            }
        } catch (e) {
            console.error('[SAVE]:', e.message);
            await say('> *Enregistrement impossible : le média a peut-être expiré.*').catch(() => {});
        }

        // efface la commande (dans un groupe, le bot doit être admin pour effacer celle d'un autre)
        await client.sendMessage(chat, { delete: message.key }).catch((e) => console.error('[SAVE] suppression :', e.message));
    }
};
