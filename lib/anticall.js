// lib/anticall.js — rejette les appels des numéros non enregistrés
import fs from 'fs';
import path from 'path';

const num = (jid) => (jid || '').split('@')[0].split(':')[0];

export default function anticall(sock, dir) {
    const file = path.join(dir, 'contacts.json'); // une liste par session

    let saved = new Set();
    try { saved = new Set(JSON.parse(fs.readFileSync(file, 'utf-8'))); } catch {}

    const add = (contacts) => {
        let changed = false;
        for (const c of contacts) {
            if (!c.name) continue; // name = enregistré dans le répertoire
            for (const id of [c.id, c.lid, c.phoneNumber]) {
                if (id && !saved.has(num(id))) { saved.add(num(id)); changed = true; }
            }
        }
        if (!changed) return;
        try {
            fs.mkdirSync(dir, { recursive: true });
            fs.writeFileSync(file, JSON.stringify([...saved]));
        } catch (e) { console.error('[ANTICALL]:', e.message); }
    };
    // État on/off (actif par défaut), utilisé par plugins/anticall.js
    const stateFile = path.join(dir, 'anticall.json');
    let enabled = true;
    try { enabled = JSON.parse(fs.readFileSync(stateFile, 'utf-8')).enabled !== false; } catch {}
    sock.anticall = {
        get enabled() { return enabled; },
        get contacts() { return saved.size; },
        set(value) {
            enabled = value;
            fs.mkdirSync(dir, { recursive: true });
            fs.writeFileSync(stateFile, JSON.stringify({ enabled }));
        }
    };

    sock.ev.on('contacts.upsert', add);
    sock.ev.on('contacts.update', add);

    sock.ev.on('call', async (calls) => {
        for (const call of calls) {
            if (!enabled || call.status !== 'offer' || call.isGroup) continue;
            if (!saved.size) continue; // liste vide : on ne rejette personne

            try {
                const ids = [call.from, call.callerPn];
                if (call.from.endsWith('@lid')) {
                    ids.push(await sock.signalRepository.lidMapping.getPNForLID(call.from));
                }
                if (ids.some((id) => id && saved.has(num(id)))) continue;
                await sock.rejectCall(call.id, call.from);
            } catch (e) { console.error('[ANTICALL]:', e.message); }
        }
    });
}
