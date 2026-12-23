import {linkOf, urlOf} from './links.mjs';
import {clean, nowIso} from './text.mjs';

export const DONE_SHOWN_DAYS = 3;
const DAY_MS = 86400000;
const WEB_LINK = /^https?:\/\/\S+$/i;

export function pinOf({label, url, note = null}, now = Date.now()) {
    const pin = {label: clean(label), url: clean(url), note: clean(note) || null, at: nowIso(now)};
    return pin.label !== '' && WEB_LINK.test(pin.url) ? pin : null;
}

