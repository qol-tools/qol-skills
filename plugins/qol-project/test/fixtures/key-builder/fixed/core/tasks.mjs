import {refKey} from './turn.mjs';

export function keptParties(task, parties) {
    const gone = new Set(parties.map(refKey));
    return task.parties.filter(party => !gone.has(refKey(party)));
}
