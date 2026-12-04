// Version: 1.1.0
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../!DEV-dsocket-tools.user.js'), 'utf8');
const storageKey = 'dealerSocketAutoSearch';
const messageType = 'dealerSocketAutoSearch';
const term = '555-123-4567';

function createPage({ hash = '', store = new Map(), parent = null } = {}) {
    let input = null;
    let additionalInput = null;
    const listeners = {};
    const timers = new Map();
    const frames = [];
    const documentListeners = {};
    const warnings = [];
    let clock = 100000;
    let nextTimer = 0;
    const location = {
        hash, pathname: '/', search: '', origin: 'https://bb.dealersocket.com',
        href: `https://bb.dealersocket.com/${hash}`
    };
    const document = {
        body: null,
        addEventListener(type, handler) { documentListeners[type] = handler; },
        removeEventListener(type, handler) {
            if (documentListeners[type] === handler) delete documentListeners[type];
        },
        querySelector: selector => selector === '#searchTermAll' ? input : null,
        querySelectorAll: selector => selector === '#searchTermAll' ? [input, additionalInput].filter(Boolean) :
            selector === 'iframe' || selector === '*' ? frames : []
    };
    const window = {
        location, document,
        addEventListener: (type, callback) => { listeners[type] = callback; }
    };
    window.parent = parent || window;
    window.top = parent || window;
    const sessionStorage = {
        getItem: key => store.get(key) || null,
        setItem: (key, value) => store.set(key, value),
        removeItem: key => store.delete(key)
    };
    const context = {
        window, document, sessionStorage, URL, URLSearchParams,
        Date: class extends Date { static now() { return clock; } },
        console: { info() {}, warn(message) { warnings.push(message); }, error() {} },
        setInterval(callback) { const id = ++nextTimer; timers.set(id, callback); return id; },
        clearInterval(id) { timers.delete(id); }
    };
    vm.runInNewContext(source, context);

    return {
        window, document, frames, timers, store, documentListeners, warnings,
        tick(elapsed = 1000) { clock += elapsed; [...timers.values()].forEach(callback => callback()); },
        activity(type, isTrusted = true) { documentListeners[type]?.({ type, isTrusted }); },
        receive(event) { listeners.message(event); },
        setInput(value = '', additional = false) {
            class Input {
                constructor() {
                    this.tagName = 'INPUT';
                    this.disabled = false;
                    this.visible = true;
                    this.value = value;
                    this.events = [];
                    this.ownerDocument = document;
                }
                getClientRects() { return this.visible ? [1] : []; }
                focus() {}
                blur() {}
                dispatchEvent(event) { this.events.push(event.type); }
            }
            document.defaultView = { location, HTMLInputElement: Input, Event: class { constructor(type) { this.type = type; } } };
            const created = new Input();
            if (additional) additionalInput = created;
            else input = created;
            return created;
        }
    };
}

const page = createPage({ hash: `#/crm/search?dssearch=${term}` });
page.tick();
assert.equal(page.timers.size, 1, 'Search stopped before its field was available');
const queuedTick = [...page.timers.values()][0];
const searchInput = page.setInput();
page.tick();
assert.equal(searchInput.value, term, 'Contact search was not populated');
assert.deepEqual(searchInput.events, ['input', 'change']);
assert.equal(page.timers.size, 1, 'Search did not remain active during stabilization');
searchInput.value = '';
page.tick();
assert.equal(searchInput.value, term, 'A site reset was not repaired');
const remountedInput = page.setInput();
page.tick();
assert.equal(remountedInput.value, term, 'A remounted search field was not populated');
page.tick();
assert.equal(page.timers.size, 0, 'Search polling did not stop after stabilization');
assert.equal(JSON.parse(page.store.get(storageKey)).completed, true, 'Search completion was not persisted');
const vehicleInput = page.setInput('Jeep');
page.tick();
queuedTick();
assert.equal(vehicleInput.value, 'Jeep', 'A later vehicle field was overwritten');

const userEdit = createPage({ hash: `#/crm/search?dssearch=${term}` });
const userInput = userEdit.setInput();
userEdit.tick();
userEdit.activity('input', false);
assert.equal(userEdit.timers.size, 1, 'Synthetic input stopped stabilization');
userInput.value = 'User edit';
userEdit.activity('input');
assert.equal(userEdit.timers.size, 0, 'User input did not stop stabilization');
userEdit.tick();
assert.equal(userInput.value, 'User edit', 'A user edit was overwritten');
assert.equal(userEdit.documentListeners.input, undefined, 'User activity listener was not removed');

const routeChange = createPage({ hash: `#/crm/search?dssearch=${term}` });
routeChange.setInput();
routeChange.tick();
routeChange.window.location.hash = '#/vehicles';
const changedPageInput = routeChange.setInput('Vehicle of interest');
routeChange.tick();
assert.equal(changedPageInput.value, 'Vehicle of interest', 'A field on a new route was overwritten');
assert.equal(routeChange.timers.size, 0, 'Search continued after navigation');

const inaccessible = createPage({ hash: `#/crm/search?dssearch=${term}` });
inaccessible.setInput();
inaccessible.tick();
Object.defineProperty(inaccessible.window.location, 'pathname', { get() { throw new Error('Cross-origin navigation'); } });
inaccessible.tick();
assert.equal(inaccessible.timers.size, 0, 'Search continued after the frame became inaccessible');
assert.equal(inaccessible.warnings.length, 1, 'An inaccessible frame was not reported');

const hidden = createPage({ hash: `#/crm/search?dssearch=${term}` });
const hiddenInput = hidden.setInput();
hiddenInput.visible = false;
hidden.tick();
assert.equal(hiddenInput.value, '', 'A hidden field was populated');
hiddenInput.visible = true;
hidden.tick();
assert.equal(hiddenInput.value, term, 'The visible search field was not populated');

const duplicates = createPage({ hash: `#/crm/search?dssearch=${term}` });
const hiddenDuplicate = duplicates.setInput();
hiddenDuplicate.visible = false;
const visibleDuplicate = duplicates.setInput('', true);
duplicates.tick();
assert.equal(hiddenDuplicate.value, '', 'A hidden duplicate was populated');
assert.equal(visibleDuplicate.value, term, 'A visible search field behind a hidden duplicate was missed');

const late = createPage({ hash: `#/crm/search?dssearch=${term}` });
const lateInput = late.setInput();
late.tick();
lateInput.value = '';
late.tick(5000);
assert.equal(lateInput.value, '', 'Search was retried after the stabilization window');
assert.equal(late.timers.size, 0, 'Search continued after its deadline');
assert.equal(late.warnings.length, 1, 'A field that lost the search term was not reported');

const reloaded = createPage({ hash: `#/crm/search?dssearch=${term}`, store: page.store });
const reloadedInput = reloaded.setInput('Existing value');
reloaded.tick();
assert.equal(reloadedInput.value, 'Existing value', 'Completed URL search repeated after reload');

const messages = [];
const child = { postMessage: (data, origin) => messages.push({ data, origin }) };
const parentPage = createPage({ hash: `#/crm/search?dssearch=${term}` });
parentPage.frames.push({ tagName: 'IFRAME', src: 'https://crm.dealersocket.com/', contentWindow: child });
parentPage.tick();
assert.equal(messages[0].data.term, term, 'Search term was not relayed to the CRM frame');
parentPage.receive({ source: {}, origin: 'https://crm.dealersocket.com', data: { type: messageType, term, completed: true } });
assert.equal(parentPage.timers.size, 1, 'Unrelated window stopped the search');
parentPage.receive({ source: child, origin: 'https://crm.dealersocket.com', data: { type: messageType, term, completed: true } });
assert.equal(parentPage.timers.size, 0, 'Child completion did not stop parent polling');
assert.equal(messages[1].data.completed, true, 'Completion was not propagated to child frames');
const laterInput = parentPage.setInput('Vehicle of interest');
parentPage.tick();
assert.equal(laterInput.value, 'Vehicle of interest', 'Child completion did not prevent later writes');

const parentMessages = [];
const parent = { postMessage: (data, origin) => parentMessages.push({ data, origin }) };
const childPage = createPage({ parent });
childPage.receive({ source: parent, origin: 'https://bb.dealersocket.com', data: { type: messageType, term } });
const childInput = childPage.setInput();
childPage.tick();
assert.equal(childInput.value, term, 'Relayed search was not populated in the child');
for (let index = 0; index < 3; index++) childPage.tick();
assert.equal(parentMessages[0].data.completed, true, 'Child did not notify its parent of success');
assert.equal(parentMessages[0].origin, 'https://bb.dealersocket.com', 'Completion was sent to the wrong origin');
childPage.receive({ source: parent, origin: 'https://bb.dealersocket.com', data: { type: messageType, term } });
assert.equal(childPage.timers.size, 0, 'A stale relay restarted a completed search');

console.log('DealerSocket auto-search tests passed');
