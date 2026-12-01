// Version: 1.1.0
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../!DEV-marketplace-autofill.user.js'), 'utf8');

function start(pathname) {
    const observers = [];
    const listeners = {};
    const elements = new Map();
    class Element {
        constructor() {
            this.style = {};
            this.children = [];
        }
        set id(value) { this._id = value; }
        get id() { return this._id; }
        setAttribute() {}
        addEventListener() {}
        append(...children) { this.children.push(...children); }
        appendChild(child) {
            this.append(child);
            if (child.id) elements.set(child.id, child);
        }
        remove() { elements.delete(this.id); }
    }
    const document = {
        readyState: 'complete',
        body: new Element(),
        documentElement: new Element(),
        createElement: () => new Element(),
        getElementById: id => elements.get(id) || null
    };
    const window = {
        location: {
            pathname,
            search: '',
            get href() { return `https://www.facebook.com${this.pathname}${this.search}`; }
        },
        addEventListener: (event, listener) => { listeners[event] = listener; }
    };
    class MutationObserver {
        constructor(callback) { observers.push(callback); }
        observe() {}
    }
    vm.runInNewContext(source, { document, window, MutationObserver });
    return {
        window,
        panel: () => document.getElementById('dev-marketplace-autofill'),
        mutate: () => observers[0](),
        back: () => listeners.popstate()
    };
}

for (const pathname of [
    '/marketplace/create/vehicle',
    '/marketplace/edit/',
    '/marketplace/item/2330672281089718/'
]) {
    const page = start(pathname);
    assert.ok(page.panel(), `Panel missing on ${pathname}`);
    const panel = page.panel();
    page.mutate();
    assert.equal(page.panel(), panel, `Panel duplicated on ${pathname}`);
}

const page = start('/marketplace/you/selling');
assert.equal(page.panel(), null);
page.window.location.pathname = '/marketplace/item/2330672281089718/';
page.mutate();
assert.ok(page.panel(), 'Panel missing after navigation to an item');
page.window.location.pathname = '/marketplace/edit/';
page.mutate();
assert.ok(page.panel(), 'Panel missing after navigation to edit');
const editPanel = page.panel();
page.window.location.search = '?listing_id=123';
page.mutate();
assert.notEqual(page.panel(), editPanel, 'Panel was not reset after changing listings');
page.window.location.pathname = '/marketplace/you/selling';
page.back();
assert.equal(page.panel(), null, 'Panel remained after leaving supported routes');
page.window.location.pathname = '/marketplace/item/not-an-id/';
page.mutate();
assert.equal(page.panel(), null, 'Panel appeared on an unrelated route');

console.log('Marketplace autofill route tests passed');
