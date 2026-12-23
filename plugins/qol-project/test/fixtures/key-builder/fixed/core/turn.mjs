export function refKey(ref) {
    return `${ref.kind}:${ref.name.toLowerCase()}`;
}

function distinctRefs(refs) {
    const seen = new Set();
    return refs.filter(ref => !seen.has(refKey(ref)) && seen.add(refKey(ref)));
}

export function turnOf(refs) {
    return distinctRefs(refs);
}
