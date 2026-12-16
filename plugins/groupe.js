// plugins/groupe.js — tagall, kickall, kick, hidtag, mute, invite
const num = (j) => (j || '').split('@')[0].split(':')[0].replace(/\D/g, '');
const same = (p, ...jids) => {
    const c = [p.id, p.lid, p.phoneNumber].filter(Boolean).map(num);
    return jids.filter(Boolean).map(num).some((t) => c.includes(t));
};

async function ctx(client, message) {
    const chat = message.key.remoteJid;
    if (!chat.endsWith('@g.us')) return { err: '❌ COMMANDE RÉSERVÉE AUX GROUPES' };
    const meta = await client.groupMetadata(chat);
    const sender = message.key.participant || chat;
    const me = client.user.id;
    const isAdmin = message.key.fromMe || meta.participants.some((p) => p.admin && same(p, sender));
    return { chat, meta, sender, me, isAdmin };
}

export default {
    name: 'groupe',
    version: '1.0.0',
    description: 'Outils de gestion de groupe',
    commands: ['tagall', 'kickall', 'kick', 'hidtag', 'mute', 'invite'],
    category: 'groupe',

    async handler(client, message, args, { box, config }) {
        const cmd = (message.message?.extendedTextMessage?.text || message.message?.conversation || '')
            .slice((config.prefix || '.').length).trim().split(/\s+/)[0].toLowerCase();
        const c = await ctx(client, message);
        const reply = (t, extra = {}) => client.sendMessage(message.key.remoteJid, { text: t, ...extra }, { quoted: message });
        if (c.err) return reply(box(`│ *${c.err}*`));
        if (!c.isAdmin) return reply(box(`│ *❌ RÉSERVÉ AUX ADMINS*`));
        const { chat, meta, me } = c;
        const ids = meta.participants.map((p) => p.id);

        switch (cmd) {
            case 'tagall': {
                const note = args.join(' ') || 'Attention tout le monde';
                const lines = [`│ *📢 ${note}*`, `│`, ...ids.map((j) => `│ @${num(j)}`)];
                return reply(box(...lines), { mentions: ids });
            }
            case 'hidtag': {
                const q = message.message?.extendedTextMessage?.contextInfo?.quotedMessage;
                const text = args.join(' ') || q?.conversation || q?.extendedTextMessage?.text || '👀';
                return client.sendMessage(chat, { text, mentions: ids });
            }
            case 'kick': {
                const ci = message.message?.extendedTextMessage?.contextInfo;
                const targets = [...(ci?.mentionedJid || []), ...(ci?.participant && !ci.mentionedJid?.length ? [ci.participant] : [])];
                if (!targets.length) return reply(box(`│ *Usage : ${config.prefix}kick @membre*`, `│ *ou réponds à son message*`));
                const ok = targets.filter((t) => !same({ id: me }, t));
                await client.groupParticipantsUpdate(chat, ok, 'remove');
                return reply(box(`│ *✅ ${ok.length} MEMBRE(S) EXPULSÉ(S)*`));
            }
            case 'kickall': {
                const victims = meta.participants.filter((p) => !p.admin && !same(p, me)).map((p) => p.id);
                if (!victims.length) return reply(box(`│ *Aucun membre à expulser*`));
                for (let i = 0; i < victims.length; i += 10) {
                    await client.groupParticipantsUpdate(chat, victims.slice(i, i + 10), 'remove').catch(() => {});
                    await new Promise((r) => setTimeout(r, 1500));
                }
                return reply(box(`│ *✅ ${victims.length} MEMBRE(S) EXPULSÉ(S)*`));
            }
            case 'mute': {
                const off = (args[0] || '').toLowerCase() === 'off';
                await client.groupSettingUpdate(chat, off ? 'not_announcement' : 'announcement');
                return reply(box(off ? `│ *🔊 GROUPE OUVERT À TOUS*` : `│ *🔇 GROUPE RÉSERVÉ AUX ADMINS*`, `│ *${config.prefix}mute off pour rouvrir*`));
            }
            case 'invite': {
                if ((args[0] || '').toLowerCase() === 'reset') {
                    await client.groupRevokeInvite(chat);
                    await reply(box(`│ *♻️ ANCIEN LIEN ANNULÉ*`, `│ *nouveau lien généré*`));
                }
                const code = await client.groupInviteCode(chat);
                try {
                    return await client.sendMessage(chat, {
                        groupInvite: {
                            inviteCode: code,
                            inviteExpiration: Date.now() + 86400000,
                            text: '👋🏻 Rejoins notre groupe !',
                            jid: chat,
                            subject: meta.subject
                        }
                    }, { quoted: message });
                } catch (e) {
                    console.error('groupInvite :', e.message);
                    return reply(box(`│ *🔗 LIEN D'INVITATION*`, `│`, `│ https://chat.whatsapp.com/${code}`));
                }
            }
        }
    }
};
