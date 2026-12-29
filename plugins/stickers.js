// plugins/sticker.js
// {prefix}sticker [nom du pack]  -> réponds à une image (statique) ou vidéo (animé, 10 s max, sans son) : envoie uniquement le sticker
import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { downloadMediaMessage } from '@itsliaaa/baileys';

const run = promisify(execFile);
const MAX_VIDEO_SECONDS = 10;
const MAX_STICKER_BYTES = 500 * 1024;

function unwrap(m) {
    let cur = m;
    for (let i = 0; i < 4 && cur; i++) {
        const inner = cur.ephemeralMessage?.message || cur.viewOnceMessage?.message
            || cur.viewOnceMessageV2?.message || cur.viewOnceMessageV2Extension?.message
            || cur.documentWithCaptionMessage?.message;
        if (!inner) break;
        cur = inner;
    }
    return cur || {};
}
