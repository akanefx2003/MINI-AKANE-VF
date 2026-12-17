// plugins/tiktok.js — Télécharge une vidéo TikTok (sans filigrane)
import axios from 'axios';

const clean = (t) => String(t ?? '').replace(/[*_~`]/g, '').replace(/\s+/g, ' ').trim();
const abbreviate = (t) => { const w = clean(t).split(' ').filter(Boolean); return !w.length ? '—' : w.length <= 3 ? w.join(' ') : w.slice(0, 3).join(' ') + '...'; };

export default {
    name: 'tiktok',
    version: '1.0.0',
    description: 'Download a TikTok video',
    commands: ['tiktok'],
    category: 'media',

    async handler(client, message, args, { box, config, channel }) {
        const jid = message.key.remoteJid;
        const link = (args.join(' ').match(/https?:\/\/\S+/) || [])[0];

        if (!link || !link.includes('tiktok.com')) {
            return client.sendMessage(jid, { text: box(
                `│ *🎵 TIKTOK DOWNLOADER*`, `│`,
                `│ *USAGE :* ${config.prefix}tiktok [link]`,
                `│ *EXAMPLE :* ${config.prefix}tiktok https://vm.tiktok.com/xxxx`
            ) }, { quoted: message });
        }

        try {
            const r = await axios.get(`https://www.tikwm.com/api/?url=${encodeURIComponent(link)}`, { timeout: 15000 });
            const data = r.data?.data;
            if (!data?.play) return client.sendMessage(jid, { text: box(`│ *❌ NO VIDEO FOUND*`) }, { quoted: message });

            const v = await axios.get(data.play, { responseType: 'arraybuffer', timeout: 60000 });
            return client.sendMessage(jid, {
                video: Buffer.from(v.data),
                caption: box(
                    `│ *✅ TIKTOK DOWNLOADED*`, `│`,
                    `│ *TITLE :* ${abbreviate(data.title || 'TikTok Video')}`,
                    `│ *AUTHOR :* @${String(data.author?.unique_id || 'unknown').replace(/[*~`\s]/g, '')}`,
                    `│ *CHANNEL :* ${channel}`
                )
            }, { quoted: message });
        } catch (err) {
            console.error('❌ tiktok :', err.message);
            return client.sendMessage(jid, { text: box(`│ *❌ ERROR : ${err.message}*`) }, { quoted: message });
        }
    }
};
