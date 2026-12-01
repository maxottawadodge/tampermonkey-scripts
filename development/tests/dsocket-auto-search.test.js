// Version: 1.0.0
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
    const listeners = {};
    const timers = new Map();
    const frames = [];
    let nextTimer = 0;
    const location = {
        hash, search: '', origin: 'https://bb.dealersocket.com',
        href: `https://bb.dealersocket.com/${hash}`
    };
    const document = {
        body: null,
        addEventListener() {},
        querySelector: selector => selector === '#searchTermAll' ? input : null,
        querySelectorAll: selector => selector === 'iframe' || selector === '*' ? frames : []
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
        console: { info() {}, warn() {}, error() {} },
        setInterval(callback) { const id = ++nextTimer; timers.set(id, callback); return id; },
        clearInterval(id) { timers.delete(id); }
    };
    vm.runInNewContext(source, context);

    return {
        window, document, frames, timers, store,
        tick() { [...timers.values()].forEach(callback => callback()); },
        receive(event) { listeners.message(event); },
        setInput(value = '') {
            class Input {
                constructor() {
                    this.tagName = 'INPUT';
                    this.disabled = false;
                    this.value = value;
                    this.events = [];
                    this.ownerDocument = { defaultView: { HTMLInputElement: Input, Event: class { constructor(type) { this.type = type; } } } };
                }
                focus() {}
                blur() {}
                dispatchEvent(event) { this.events.push(event.type); }
            }
            input = new Input();
            return input;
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
assert.equal(page.timers.size, 0, 'Search polling continued after success');
assert.equal(JSON.parse(page.store.get(storageKey)).completed, true, 'Search completion was not persisted');
const vehicleInput = page.setInput('Jeep');
page.tick();
queuedTick();
assert.equal(vehicleInput.value, 'Jeep', 'A later vehicle field was overwritten');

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
assert.equal(parentMessages[0].data.completed, true, 'Child did not notify its parent of success');
assert.equal(parentMessages[0].origin, 'https://bb.dealersocket.com', 'Completion was sent to the wrong origin');
childPage.receive({ source: parent, origin: 'https://bb.dealersocket.com', data: { type: messageType, term } });
assert.equal(childPage.timers.size, 0, 'A stale relay restarted a completed search');

console.log('DealerSocket auto-search tests passed');
