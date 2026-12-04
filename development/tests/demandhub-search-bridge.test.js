// Version: 1.2.0
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const dhubSource = fs.readFileSync(path.join(__dirname, '../!DEV-dhub-tools.user.js'), 'utf8');
const dsocketSource = fs.readFileSync(path.join(__dirname, '../!DEV-dsocket-tools.user.js'), 'utf8');

function demandHubPage(href) {
    let url = new URL(href);
    let searchInput = null;
    let createButton = null;
    let createContact = null;
    let nameInput = null;
    let nextTimer = 0;
    const timers = new Map();
    const errors = [];
    class Input {
        constructor() { this.disabled = false; this.events = []; }
        set value(value) { this._value = value; }
        get value() { return this._value; }
        getClientRects() { return [1]; }
        dispatchEvent(event) { this.events.push(event.type); }
    }
    const location = {};
    for (const key of ['href', 'pathname', 'search']) {
        Object.defineProperty(location, key, { get: () => url[key] });
    }
    const window = {
        location, HTMLInputElement: Input,
        history: { state: { unchanged: true }, replaceState(state, title, nextUrl) {
            assert.equal(state, this.state);
            url = new URL(nextUrl);
        } },
        setInterval(callback) { const id = ++nextTimer; timers.set(id, callback); return id; },
        clearInterval(id) { timers.delete(id); }
    };
    const document = {
        body: null,
        addEventListener() {},
        querySelector(selector) {
            if (selector === '#mb-nc-contact-name') return searchInput;
            return null;
        },
        getElementById(id) {
            return {
                'mb-create-new-conversation': createButton,
                'create-new-contact': createContact,
                'mb-nc-phone-or-email': nameInput
            }[id] || null;
        }
    };
    vm.runInNewContext(dhubSource, {
        window, document, URL, URLSearchParams,
        Event: class { constructor(type, options) { this.type = type; this.bubbles = options.bubbles; } },
        MouseEvent: class { constructor(type, options) { this.type = type; this.bubbles = options.bubbles; } },
        console: { error: message => errors.push(message) }
    });
    return {
        timers, errors,
        tick() { [...timers.values()].forEach(callback => callback()); },
        showCreateButton(button) { createButton = button; },
        showInput() { searchInput = new Input(); return searchInput; },
        showCreateContact(button) { createContact = button; },
        showNameInput() { nameInput = new Input(); return nameInput; },
        currentUrl: () => url
    };
}

const phone = '(613) 710-2369';
const inbox = demandHubPage(`https://app.demandhub.co/inbox?keep=1&dhsearch=${encodeURIComponent(phone)}#thread`);
let clicks = 0;
inbox.tick();
inbox.showCreateButton({ click() { clicks++; } });
inbox.tick();
inbox.tick();
assert.equal(clicks, 1, 'Search control was clicked more than once');
const input = inbox.showInput();
inbox.tick();
assert.equal(input.value, phone, 'DemandHub did not receive the phone number');
assert.deepEqual(input.events, ['input', 'change']);
assert.equal(inbox.timers.size, 0, 'Search did not stop after filling the input');
assert.equal(inbox.currentUrl().searchParams.get('dhsearch'), null, 'Completed search remained in the URL');
assert.equal(inbox.currentUrl().searchParams.get('keep'), '1');
assert.equal(inbox.currentUrl().hash, '#thread');

const name = "Jane O'Neil & Smith";
const contact = demandHubPage(`https://app.demandhub.co/inbox?keep=1&dhsearch=${encodeURIComponent(phone)}&dhname=${encodeURIComponent(name)}#thread`);
const phoneInput = contact.showInput();
contact.tick();
assert.equal(phoneInput.value, phone);
assert.equal(contact.timers.size, 1, 'Name handoff stopped after entering the phone');
let contactClicks = 0;
const contactButton = { disabled: true, getClientRects: () => [1], click() { contactClicks++; } };
contact.showCreateContact(contactButton);
contact.tick();
assert.equal(contactClicks, 0, 'Disabled create-contact button was clicked');
contactButton.disabled = false;
contact.tick();
contact.tick();
assert.equal(contactClicks, 1, 'Create-contact button was not clicked exactly once');
const contactNameInput = contact.showNameInput();
contact.tick();
assert.equal(contactNameInput.value, name);
assert.deepEqual(contactNameInput.events, ['input', 'change']);
assert.equal(contact.timers.size, 0);
assert.equal(contact.currentUrl().searchParams.get('dhsearch'), null);
assert.equal(contact.currentUrl().searchParams.get('dhname'), null);
assert.equal(contact.currentUrl().searchParams.get('keep'), '1');
assert.equal(contact.currentUrl().hash, '#thread');

const missingContact = demandHubPage(`https://app.demandhub.co/inbox?dhsearch=123&dhname=Jane`);
missingContact.showInput();
missingContact.tick();
for (let index = 0; index < 120; index++) missingContact.tick();
assert.equal(missingContact.timers.size, 0);
assert.equal(missingContact.errors.length, 1);
assert.equal(missingContact.currentUrl().searchParams.get('dhname'), 'Jane');

const missingName = demandHubPage('https://app.demandhub.co/inbox?dhsearch=123&dhname=Jane');
missingName.showInput();
missingName.tick();
missingName.showCreateContact({ getClientRects: () => [1], click() {} });
missingName.tick();
for (let index = 0; index < 120; index++) missingName.tick();
assert.equal(missingName.timers.size, 0);
assert.match(missingName.errors[0], /name step/);
assert.equal(missingName.currentUrl().searchParams.get('dhsearch'), '123');

const alreadyOpen = demandHubPage(`https://app.demandhub.co/inbox?dhsearch=${encodeURIComponent(phone)}`);
const openInput = alreadyOpen.showInput();
alreadyOpen.tick();
assert.equal(openInput.value, phone, 'An already-open search was not filled');
assert.equal(demandHubPage('https://app.demandhub.co/inbox').timers.size, 0, 'Ordinary inbox opened an automatic search');
assert.equal(demandHubPage('https://app.demandhub.co/other?dhsearch=123').timers.size, 0, 'Search started outside the inbox');
const missing = demandHubPage('https://app.demandhub.co/inbox?dhsearch=123');
for (let index = 0; index < 120; index++) missing.tick();
assert.equal(missing.timers.size, 0, 'Unavailable search did not time out');
assert.equal(missing.errors.length, 1, 'Unavailable search was not reported');
assert.equal(missing.currentUrl().searchParams.get('dhsearch'), '123', 'Failed search was discarded');

function dealerSocketControls(label, number) {
    class Element {
        constructor() { this.dataset = {}; this.style = {}; this.nextSibling = null; this.nodeType = 1; }
        setAttribute() {}
        appendChild() {}
        remove() {
            let current = numberNode;
            while (current && current.nextSibling !== this) current = current.nextSibling;
            if (current) current.nextSibling = this.nextSibling;
        }
    }
    const doc = {
        body: null,
        addEventListener() {},
        querySelectorAll: () => [],
        createElement: () => new Element(),
        createElementNS: () => new Element(),
        createTreeWalker(element) {
            const nodes = [...element.textNodes];
            return { nextNode: () => nodes.shift() || null };
        },
        createRange() {
            let position;
            return {
                setStart(node) { position = node; },
                setStartAfter(node) { position = node; },
                collapse() {},
                insertNode(node) { node.nextSibling = position.nextSibling; position.nextSibling = node; }
            };
        }
    };
    const location = { hash: '', search: '', origin: 'https://bb.dealersocket.com', href: 'https://bb.dealersocket.com/' };
    const window = { document: doc, location, addEventListener() {} };
    window.parent = window;
    window.top = window;
    const source = dsocketSource.replace(/\}\)\(\);\s*$/, 'globalThis.bridgeTest = { addPhoneLinks, handleInjectedControlClick };\n})();');
    const context = {
        document: doc, window, URL, URLSearchParams,
        Node: { TEXT_NODE: 3, ELEMENT_NODE: 1 }, NodeFilter: { SHOW_TEXT: 4 },
        sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
        setInterval: () => 1, clearInterval() {},
        console: { info() {}, warn() {}, error() {} }
    };
    vm.runInNewContext(source, context);
    const labelNode = { nodeType: 3, nodeValue: label, ownerDocument: doc };
    const numberNode = { nodeType: 3, nodeValue: number, ownerDocument: doc, nextSibling: null };
    function controls() {
        const result = [];
        for (let node = numberNode.nextSibling; node; node = node.nextSibling) result.push(node);
        return result;
    }
    return {
        numberNode,
        controls,
        scan: () => context.bridgeTest.addPhoneLinks([labelNode, numberNode]),
        click(control) {
            const event = {
                target: { closest: () => control },
                stopImmediatePropagation() { this.stopped = true; }
            };
            context.bridgeTest.handleInjectedControlClick(event, doc);
            return event;
        }
    };
}

const mobile = dealerSocketControls('M: ', phone);
mobile.scan();
let links = mobile.controls().filter(item => item.dataset.dealerSocketDemandHubSearch);
assert.equal(links.length, 1, 'Mobile number did not get a DHUB link');
assert.equal(new URL(links[0].href).searchParams.get('dhsearch'), phone);
assert.equal(links[0].target, '_blank');
assert.equal(links[0].rel, 'noopener noreferrer');
const nameElement = { textNodes: [{ nodeValue: ' Jane ' }, { nodeValue: "O'Neil & Smith" }] };
nameElement.ownerDocument = { createTreeWalker(element) {
    const nodes = [...element.textNodes];
    return { nextNode: () => nodes.shift() || null };
} };
links[0].parentElement = { parentElement: null, querySelectorAll: () => [nameElement] };
assert.equal(mobile.click(links[0]).stopped, true, 'DHUB link click was not isolated from DealerSocket');
assert.equal(new URL(links[0].href).searchParams.get('dhname'), name, 'Contact name was not sent');
nameElement.textNodes = [{ nodeValue: 'Updated Name' }];
mobile.click(links[0]);
assert.equal(new URL(links[0].href).searchParams.get('dhname'), 'Updated Name', 'Name was not refreshed on click');
links[0].parentElement.querySelectorAll = () => [nameElement, nameElement];
mobile.click(links[0]);
assert.equal(new URL(links[0].href).searchParams.get('dhname'), null, 'Ambiguous name was sent');
mobile.scan();
assert.equal(mobile.controls().filter(item => item.dataset.dealerSocketDemandHubSearch).length, 1, 'Duplicate DHUB link was added');
mobile.numberNode.nodeValue = '(613) 555-9876';
mobile.scan();
links = mobile.controls().filter(item => item.dataset.dealerSocketDemandHubSearch);
assert.equal(new URL(links[0].href).searchParams.get('dhsearch'), '(613) 555-9876', 'DHUB link retained an old number');
const longLabel = dealerSocketControls('Mobile: ', phone);
longLabel.scan();
assert.equal(longLabel.controls().filter(item => item.dataset.dealerSocketDemandHubSearch).length, 1, 'Mobile label was not recognized');
for (const label of ['H: ', 'W: ', '']) {
    const other = dealerSocketControls(label, phone);
    other.scan();
    assert.equal(other.controls().filter(item => item.dataset.dealerSocketDemandHubSearch).length, 0, `DHUB link added for ${label || 'unlabeled'} number`);
}

console.log('DemandHub search bridge tests passed');
