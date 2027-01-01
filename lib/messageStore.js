export const messageStore = new Map();
export const storeKey = (jid, id) => `${jid}:${id}`;

export function getStoredMessage(jid, id) {
    return messageStore.get(storeKey(jid, id));
}

export function saveMessage(msg) {
    if (!msg?.key?.id || !msg?.key?.remoteJid) return;
    messageStore.set(storeKey(msg.key.remoteJid, msg.key.id), msg);
    if (messageStore.size > 1000) {
        const firstKey = messageStore.keys().next().value;
        messageStore.delete(firstKey);
    }
}