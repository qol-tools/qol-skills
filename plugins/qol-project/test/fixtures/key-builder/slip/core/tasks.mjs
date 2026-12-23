function partyKey(party) {
    return `${party.kind}:${party.name.toLowerCase()}`;
}

export function keptParties(task, parties) {
    const gone = new Set(parties.map(partyKey));
    return task.parties.filter(party => !gone.has(partyKey(party)));
}
