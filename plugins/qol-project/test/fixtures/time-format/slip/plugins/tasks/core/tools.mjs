function two(value) {
    return String(value).padStart(2, '0');
}

export function callTool(word, now = new Date()) {
    const at = `${two(now.getHours())}:${two(now.getMinutes())}`;
    return `task ${word} at ${at}`;
}
