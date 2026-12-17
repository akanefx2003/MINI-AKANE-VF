// plugins/mail.js
// Email temporaire via mail.tm (API publique, gratuite, documentée)

import axios from 'axios';

const API_BASE = 'https://api.mail.tm';
const mailSessions = new Map();

// ==================== CLASSE ====================

class TempMail {
    constructor(email, password, id) {
        this.email     = email;
        this.password  = password;
        this.id        = id;
        this.createdAt = Date.now();
        this.messages  = [];
        this.token     = null;
    }

    getAge() {
        return Math.floor((Date.now() - this.createdAt) / 60000);
    }

    isExpired() {
        return this.getAge() > 60;
    }
}

// ==================== EXTRACTION DE CODES ====================

function extractMainCode(text) {
    const codes = [];

    const otpMatches = text.match(/\b\d{4,8}\b/g) || [];
    if (otpMatches.length > 0) {
        const firstOtp = otpMatches[0];
        if (!firstOtp.startsWith('20') && !firstOtp.startsWith('19')) {
            codes.push({ type: 'OTP', value: firstOtp, emoji: '🔐' });
            return codes;
        }
    }

    const alphaMatches = text.match(/\b[A-Z]{4,10}\b/g) || [];
    if (alphaMatches.length > 0) {
        codes.push({ type: 'CODE', value: alphaMatches[0], emoji: '📝' });
        return codes;
    }

    if (otpMatches.length > 0) {
        codes.push({ type: 'OTP', value: otpMatches[0], emoji: '🔐' });
    }

    return codes;
}

// ==================== API mail.tm ====================

async function createTempEmail() {
    try {
        const domainRes = await axios.get(`${API_BASE}/domains`, { timeout: 8000 });
        const domain = domainRes.data['hydra:member'][0].domain;

        const randomName = Math.random().toString(36).substring(2, 12);
        const email    = `${randomName}@${domain}`;
        const password = Math.random().toString(36).substring(2, 15);

        const res = await axios.post(`${API_BASE}/accounts`, { address: email, password }, { timeout: 8000 });
        if (res.data?.id) return { email, password, id: res.data.id };
        return null;
    } catch (e) {
        console.error('mail creation error:', e.response?.data || e.message);
        return null;
    }
}

async function getToken(email, password) {
    try {
        const res = await axios.post(`${API_BASE}/token`, { address: email, password }, { timeout: 8000 });
        return res.data.token;
    } catch {
        return null;
    }
}

async function getMessages(token) {
    try {
        const res = await axios.get(`${API_BASE}/messages`, {
            headers: { Authorization: `Bearer ${token}` },
            timeout: 8000
        });
        const messages = res.data['hydra:member'] || [];
        messages.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
        return messages;
    } catch {
        return [];
    }
}

async function getMessageContent(token, id) {
    try {
        const res = await axios.get(`${API_BASE}/messages/${id}`, {
            headers: { Authorization: `Bearer ${token}` },
            timeout: 8000
        });
        return res.data;
    } catch {
        return null;
    }
}

export default {
    name: 'mail',
    version: '1.0.0',
    description: 'Creates a temporary email address and receives its messages, via mail.tm',
    commands: ['mail'],
    category: 'media',
    usage: '.mail <gen|inbox|read [number]|delete>',
    tips: [
        '.mail gen creates an address valid for 1 hour',
        '.mail inbox shows received messages',
        '.mail read 1 shows message #1 and extracts its code if any',
        '.mail delete removes the current session'
    ],
    async handler(client, message, args, { box, S }) {
        const sender = message.key.participant || message.key.remoteJid;
        const sub = args[0]?.toLowerCase();

        // ===== HELP =====
        if (!sub || sub === 'help') {
            return client.sendMessage(sender, {
                text: box(
                    `│ *📧 TEMPORARY EMAIL*`, `│`,
                    `│ *.mail gen* — create an address`,
                    `│ *.mail inbox* — see messages`,
                    `│ *.mail read [no.]* — read a message`,
                    `│ *.mail delete* — delete the address`
                ),
                nativeFlow: S.chan
            });
        }

        // ===== GEN =====
        if (['gen', 'generate', 'new'].includes(sub)) {
            const old = mailSessions.get(sender);
            if (old && !old.isExpired()) {
                return client.sendMessage(sender, {
                    text: box(
                        `│ *⚠️ Email already active*`, `│`,
                        `│ *📧 ${old.email}*`, `│`,
                        `│ *⏱️ Expires in ${60 - old.getAge()}m*`
                    ),
                    nativeFlow: S.chan
                });
            }

            await client.sendMessage(sender, { text: box(`│ *🔄 Creating...*`) });

            const data = await createTempEmail();
            if (!data) {
                return client.sendMessage(sender, { text: box(`│ *❌ Creation failed*`), nativeFlow: S.chan });
            }

            const session = new TempMail(data.email, data.password, data.id);
            mailSessions.set(sender, session);

            return client.sendMessage(sender, {
                text: box(
                    `│ *✅ Email created !*`, `│`,
                    `│ *📧 ${data.email}*`,
                    `│ *🔑 ${data.password}*`, `│`,
                    `│ *⏳ Duration : 1 hour*`, `│`,
                    `│ *.mail inbox* — *.mail read 1*`
                ),
                nativeFlow: [
                    { text: '📧 Copy email', copy: data.email },
                    { text: '🔑 Copy password', copy: data.password },
                    ...S.chan
                ]
            });
        }

        // ===== INBOX =====
        if (['inbox', 'messages', 'list'].includes(sub)) {
            const s = mailSessions.get(sender);
            if (!s) {
                return client.sendMessage(sender, { text: box(`│ *❌ No active email. Use .mail gen first*`), nativeFlow: S.chan });
            }
            if (s.isExpired()) {
                mailSessions.delete(sender);
                return client.sendMessage(sender, { text: box(`│ *❌ Email expired. Use .mail gen*`), nativeFlow: S.chan });
            }

            await client.sendMessage(sender, { text: box(`│ *📥 Fetching...*`) });

            if (!s.token) s.token = await getToken(s.email, s.password);
            const msgs = await getMessages(s.token);
            s.messages = msgs;

            if (!msgs.length) {
                return client.sendMessage(sender, {
                    text: box(
                        `│ *📭 No message*`, `│`,
                        `│ *📧 ${s.email}*`, `│`,
                        `│ *⏱️ Expires in ${60 - s.getAge()}m*`
                    ),
                    nativeFlow: S.chan
                });
            }

            const lines = [`│ *📥 Inbox (${msgs.length})*`, `│`];
            msgs.slice(0, 10).forEach((m, i) => {
                lines.push(
                    `│ ${i + 1}. ${m.subject || 'No subject'}`,
                    `│    From : ${m.from?.address || 'Unknown'}`,
                    `│    → .mail read ${i + 1}`, `│`
                );
            });

            return client.sendMessage(sender, { text: box(...lines), nativeFlow: S.chan });
        }

        // ===== READ =====
        if (sub === 'read') {
            const num = parseInt(args[1]);
            const s = mailSessions.get(sender);
            if (!s) {
                return client.sendMessage(sender, { text: box(`│ *❌ No active email*`), nativeFlow: S.chan });
            }
            if (!s.token) s.token = await getToken(s.email, s.password);

            let msgs = s.messages;
            if (!msgs.length) {
                msgs = await getMessages(s.token);
                s.messages = msgs;
            }
            if (!msgs[num - 1]) {
                return client.sendMessage(sender, { text: box(`│ *❌ Message not found*`), nativeFlow: S.chan });
            }

            const full = await getMessageContent(s.token, msgs[num - 1].id);
            if (!full) {
                return client.sendMessage(sender, { text: box(`│ *❌ Unable to read this message*`), nativeFlow: S.chan });
            }

            let content = full.text || full.html || '';
            if (Array.isArray(content)) content = content[0] || '';
            content = String(content).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

            const codes = extractMainCode(content);
            const clean = content.length > 800 ? content.slice(0, 800) + '...' : content;

            const lines = [
                `│ *📧 Message #${num}*`, `│`,
                `│ *From : ${full.from?.address || 'Unknown'}*`,
                `│ *Subject : ${full.subject || 'No subject'}*`, `│`,
                `│ ${clean}`
            ];

            const buttons = [...S.chan];
            if (codes.length > 0) {
                const mainCode = codes[0];
                lines.push(`│`, `│ *🔑 ${mainCode.type} : ${mainCode.value}*`);
                buttons.unshift({ text: `${mainCode.emoji} Copy ${mainCode.type}`, copy: mainCode.value });
            }

            return client.sendMessage(sender, { text: box(...lines), nativeFlow: buttons });
        }

        // ===== DELETE =====
        if (['delete', 'del'].includes(sub)) {
            const s = mailSessions.get(sender);
            if (!s) {
                return client.sendMessage(sender, { text: box(`│ *❌ No active email*`), nativeFlow: S.chan });
            }
            mailSessions.delete(sender);
            return client.sendMessage(sender, {
                text: box(
                    `│ *✅ Email deleted*`, `│`,
                    `│ *📧 ${s.email}*`, `│`,
                    `│ *Use .mail gen to create a new one*`
                ),
                nativeFlow: S.chan
            });
        }

        return client.sendMessage(sender, { text: box(`│ *❌ Invalid command. Use .mail help*`), nativeFlow: S.chan });
    }
};
