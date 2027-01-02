'use strict';

const test = require('node:test');
const assert = require('node:assert');

const told = require('../bin/told.cjs');

const ID = 'clear';

function plugin(files) {
    return told.readPlugin(Object.keys(files), file => files[file]);
}

function queued(files) {
    return told.queuedAt(plugin(files), ID);
}

const PARSER = body => `fn parse(request: &Request) -> ReadResult<Command> {
    match request.action.as_str() {
        "clear" => ${body},
        _ => ReadResult::Fallback,
    }
}
`;

const TRANSLATED = own => `enum Reply<C> { Run(C), Wait(Box<dyn FnOnce(Answer) -> C>), Done }

fn action(name: &str) -> Option<Action> {
    match name {
        "clear" => Some(Action::Clear),
        _ => None,
    }
}

fn dispatch(action: Action) -> Reply<Command> {
    match action {
        Action::Clear => ${own},
    }
}

fn read_result<C>(reply: Reply<C>) -> ReadResult<C> {
    match reply {
        Reply::Run(command) => ReadResult::Command(command),
        Reply::Wait(command) => ReadResult::ask(command),
        Reply::Done => ReadResult::Handled,
    }
}
`;

test('a command that is only queued is found, however it gets there', () => {
    const cases = {
        'in the arm': { 'src/main.rs': PARSER('ReadResult::Command(Command::Clear)') },
        'in a block': { 'src/main.rs': PARSER('{ log(); ReadResult::Command(Command::Clear) }') },
        'through a constructor passed on': { 'src/main.rs': PARSER('parsed().map_or_else(ReadResult::Error, ReadResult::Command)') },
        'through a helper': { 'src/main.rs': `${PARSER('clear()')}\nfn clear() -> ReadResult<Command> { ReadResult::Command(Command::Clear) }\n` },
        'through a helper in another file': { 'src/main.rs': PARSER('clear()'), 'src/clear.rs': 'fn clear() -> ReadResult<Command> { ReadResult::Command(Command::Clear) }\n' },
        'through a reply type of its own': { 'src/main.rs': TRANSLATED('Reply::Run(Command::Clear)') },
        'through a catch-all': { 'src/main.rs': 'fn parse(action: &str) -> ReadResult<Command> { match action { "ping" => ReadResult::Handled, other => ReadResult::Command(Command::Named(other.into())), } }\n' },
    };
    const parsed = body => ({
        'src/cli.rs': 'fn parse_action(id: &str) -> Option<Action> { match id { "clear" => Some(Action::Clear), _ => None, } }\n',
        'src/main.rs': `fn parse(id: &str) -> ReadResult<Command> { match parse_action(id) { None => ReadResult::Fallback, Some(action) => ${body}, } }\n`,
    });
    cases['after the id was parsed elsewhere'] = parsed('ReadResult::Command(Command::Run(action))');
    for (const [name, files] of Object.entries(cases)) assert.ok(queued(files), name);
    assert.equal(queued(parsed('ReadResult::ask(|answer| Command::Run(action, answer))')), null);
});

test('a command that says what came of it passes', () => {
    const cases = {
        'asks for an answer': { 'src/main.rs': PARSER('ReadResult::ask(Command::Clear)') },
        'builds the command around the answer': { 'src/main.rs': PARSER('ReadResult::ask(|answer| Command::Clear(answer))') },
        'tells at once': { 'src/main.rs': PARSER('ReadResult::Told(Told::says("Cleared"))') },
        'is done when it returns': { 'src/main.rs': PARSER('ReadResult::Handled') },
        'asks through a reply type of its own': { 'src/main.rs': TRANSLATED('Reply::Wait(Box::new(Command::Clear))') },
        'queues another action only': { 'src/main.rs': `fn parse(action: &str) -> ReadResult<Command> { match action { "clear" => ReadResult::Handled, "open" => ReadResult::Command(Command::Open), _ => ReadResult::Fallback, } }\n` },
    };
    for (const [name, files] of Object.entries(cases)) assert.equal(queued(files), null, name);
});

test('the finding names the line that queues the command', () => {
    assert.deepEqual(queued({ 'src/main.rs': PARSER('ReadResult::Command(Command::Clear)') }), { file: 'src/main.rs', line: 3 });
});

test('a card the action shows itself is found, and a failure is not one', () => {
    const shows = card => told.cardAt(plugin({ 'src/main.rs': `${PARSER('clear()')}\nfn clear() -> ReadResult<Command> { ${card}; ReadResult::Handled }\n` }), ID);
    assert.ok(shows('send_banner("Cleared", "", None)'));
    assert.ok(shows('send_notification("Cleared", "")'));
    assert.equal(shows('send_failure(&failure)'), null);
});

test('the verbs whose result shows by itself come from the one list', () => {
    const list = `impl Verb {
    pub(super) fn seen(self) -> Seen {
        match self {
            Self::Open | Self::SnapLeft => Seen::OnScreen,
            Self::Copy => Seen::Hidden,
        }
    }
}
`;
    assert.deepEqual([...told.shownVerbs(list)], ['open', 'snap-left']);
    assert.equal(told.shownVerbs('impl Verb {}'), null);
});
