function two(number) {
    return String(number).padStart(2, '0');
}

export function localDay(when = Date.now()) {
    const date = new Date(when);
    return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}

export function localClock(when = Date.now()) {
    const date = new Date(when);
    return `${two(date.getHours())}:${two(date.getMinutes())}`;
}
