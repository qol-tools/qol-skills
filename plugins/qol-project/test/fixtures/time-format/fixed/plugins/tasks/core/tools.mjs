import {localClock} from './text.mjs';

export function callTool(word, now = new Date()) {
    const at = localClock(now);
    return `task ${word} at ${at}`;
}
