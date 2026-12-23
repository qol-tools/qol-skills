import {pinOf} from './pins.mjs';
const NAMES = {type: 'array', items: {type: 'string'}};

export function pinRefusal(pins) {
    const bad = pins.find(pin => pinOf(pin) == null);
    return bad == null ? null : `pin ${bad.label ?? bad.url ?? 'without a label'} needs a label and an http or https url`;
}
