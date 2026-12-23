import { spawnSync } from 'node:child_process';
import { readJson, writeJsonAtomic } from './json-file.mjs';

export function askForge(urls, { spawn = spawnSync } = {}) {
    const ran = spawn('gh', ['api', 'graphql', '-f', `query=${urls.join(' ')}`], { encoding: 'utf8' });
    return ran.status === 0 ? JSON.parse(ran.stdout).data : null;
}

function storedLinks(file) {
    const parsed = readJson(file);
    return parsed?.links ?? {};
}

export function refreshLinks({ urls, file, at = Date.now(), ask = askForge }) {
    const before = storedLinks(file);
    const stale = urls.filter(url => !(at - before[url]?.at < 120000));
    if (stale.length > 0) {
        const answers = ask(stale);
        const stored = storedLinks(file);
        const read = Object.fromEntries(stale.map((url, index) => [url, { at, thing: answers?.[index] ?? stored[url]?.thing ?? null }]));
        writeJsonAtomic(file, { version: 1, links: { ...stored, ...read } });
    }
}
