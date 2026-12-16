// plugins/tiktok.js — Télécharge une vidéo TikTok (sans filigrane)
import axios from 'axios';

const clean = (t) => String(t ?? '').replace(/[*_~`]/g, '').replace(/\s+/g, ' ').trim();
const abbreviate = (t) => { const w = clean(t).split(' ').filter(Boolean); return !w.length ? '—' : w.length <= 3 ? w.join(' ') : w.slice(0, 3).join(' ') + '...'; };

export default {
    name: 'tiktok',
    version: '1.0.0',
    description: 'Télécharge une vidéo TikTok',
    commands: ['tiktok'],
    category: 'media',

    async handler(client, message, args, { box, config, channel }) {
        const jid = message.key.remoteJid;
        const link = (args.join(' ').match(/https?:\/\/\S+/) || [])[0];

        if (!link || !link.includes('tiktok.com')) {
            return client.sendMessage(jid, { text: box(
                `│ *🎵 TÉLÉCHARGEUR TIKTOK*`, `│`,
                `│ *UTILISATION :* ${config.prefix}tiktok [lien]`,
                `│ *EXEMPLE :* ${config.prefix}tiktok https://vm.tiktok.com/xxxx`
            ) }, { quoted: message });
        }

        try {
            const r = await axios.get(`https://www.tikwm.com/api/?url=${encodeURIComponent(link)}`, { timeout: 15000 });
            const data = r.data?.data;
            if (!data?.play) return client.sendMessage(jid, { text: box(`│ *❌ AUCUNE VIDÉO TROUVÉE*`) }, { quoted: message });

            const v = await axios.get(data.play, { responseType: 'arraybuffer', timeout: 60000 });
            return client.sendMessage(jid, {
                video: Buffer.from(v.data),
                caption: box(
                    `│ *✅ TIKTOK TÉLÉCHARGÉ*`, `│`,
                    `│ *TITRE :* ${abbreviate(data.title || 'TikTok Video')}`,
                    `│ *AUTEUR :* @${String(data.author?.unique_id || 'inconnu').replace(/[*~`\s]/g, '')}`,
                    `│ *CHAÎNE :* ${channel}`
                )
            }, { quoted: message });
        } catch (err) {
            console.error('❌ tiktok :', err.message);
            return client.sendMessage(jid, { text: box(`│ *❌ ERREUR : ${err.message}*`) }, { quoted: message });
        }
    }
};
