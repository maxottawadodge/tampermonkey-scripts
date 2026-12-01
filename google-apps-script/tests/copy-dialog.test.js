// Version: 1.2.0
function assert(condition, message) {
    if (!condition) throw new Error(message);
}

function setupDialog(mode, text = 'current row\tcurrent price\n"quoted"') {
    const elements = {
        'copy-text': {
            value: text,
            hidden: true,
            focus() { this.focused = true; },
            select() { this.selected = true; }
        },
        status: { textContent: '' }
    };
    let clipboardData;
    let closeCount = 0;
    let nextTimerId = 0;
    const timers = new Map();
    globalThis.document = {
        getElementById: id => elements[id],
        execCommand: command => {
            assert(command === 'copy', 'Unexpected browser command');
            if (mode === 'command-error') throw new Error('Copy blocked');
            if (mode === 'command-success') {
                clipboardData = elements['copy-text'].value;
                return true;
            }
            return false;
        }
    };
    globalThis.google = { script: { host: { close() { closeCount++; } } } };
    globalThis.window = {
        setInterval(callback, delay) {
            const id = ++nextTimerId;
            timers.set(id, { callback, delay });
            return id;
        },
        clearInterval(id) { timers.delete(id); }
    };
    globalThis.console = { warn() {} };
    globalThis.navigator = mode === 'clipboard-success'
        ? { clipboard: { writeText: async value => { clipboardData = value; } } }
        : mode === 'clipboard-blocked'
            ? { clipboard: { writeText: async () => { throw new Error('Permission denied'); } } }
            : {};
    const html = readFile('google-apps-script/copy-tracker-row.html');
    assert(!html.includes('id="copy-button"'), 'Dialog still requires a copy button');
    assert(html.includes('><?= copiedText ?></textarea>'), 'Copied text is not rendered as textarea content');
    new Function(html.match(/<script>([\s\S]*?)<\/script>/)[1])();
    return {
        elements, timers,
        getClipboard: () => clipboardData,
        getCloseCount: () => closeCount,
        tick() { [...timers.values()].forEach(timer => timer.callback()); }
    };
}

async function runTests() {
    const automatic = setupDialog('command-success');
    assert(automatic.getClipboard() === 'current row\tcurrent price\n"quoted"', 'Dialog did not copy the full row automatically');
    assert(automatic.elements['copy-text'].hidden, 'Copied text remained visible');
    assert(automatic.elements.status.textContent.includes('10 seconds'), 'Countdown did not start at 10');
    assert([...automatic.timers.values()][0].delay === 1000, 'Countdown interval is not one second');
    automatic.tick();
    assert(automatic.elements.status.textContent.includes('9 seconds'), 'Countdown did not advance to 9');
    automatic.tick();
    assert(automatic.elements.status.textContent.includes('8 seconds'), 'Countdown did not advance to 8');
    for (let index = 0; index < 7; index++) automatic.tick();
    assert(automatic.getCloseCount() === 0, 'Dialog closed before 10 seconds');
    assert(automatic.elements.status.textContent.includes('1 second'), 'Countdown did not reach 1');
    automatic.tick();
    assert(automatic.getCloseCount() === 1 && automatic.timers.size === 0, 'Dialog did not close at 10 seconds');

    const clipboard = setupDialog('clipboard-success');
    await Promise.resolve();
    assert(clipboard.getClipboard() === 'current row\tcurrent price\n"quoted"', 'Clipboard API fallback did not copy the row');
    assert(clipboard.elements.status.textContent.includes('10 seconds'), 'Clipboard API success did not start the countdown');

    for (const mode of ['fallback', 'command-error', 'clipboard-blocked']) {
        const blocked = setupDialog(mode);
        await Promise.resolve();
        assert(blocked.elements['copy-text'].selected && !blocked.elements['copy-text'].hidden, 'Manual fallback was not selected');
        assert(blocked.elements.status.textContent.includes('Command+C'), 'Manual fallback was not explained');
        assert(blocked.timers.size === 0 && blocked.getCloseCount() === 0, 'Failed copy started a close timer');
    }

    const missing = setupDialog('fallback', '');
    assert(missing.elements.status.textContent.includes('Update the shared tracker library'), 'Missing row was not reported');
    assert(missing.timers.size === 0 && missing.getCloseCount() === 0, 'Missing row started a close timer');
}

let failure;
let finished = false;
runTests().then(() => { finished = true; print('Copy dialog tests passed'); }, error => { failure = error; });
drainMicrotasks();
if (failure) throw failure;
if (!finished) throw new Error('Copy dialog tests did not finish.');
