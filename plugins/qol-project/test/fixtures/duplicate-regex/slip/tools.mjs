const NAMES = {type: 'array', items: {type: 'string'}};
const WEB_LINK = /^https?:\/\/\S+$/i;

export function pinRefusal(pins) {
    const bad = pins.find(pin => pin.label == null || !WEB_LINK.test(pin.url ?? ''));
    return bad == null ? null : `pin ${bad.label ?? bad.url ?? 'without a label'} needs a label and an http or https url`;
}
