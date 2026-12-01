// Version: 1.0.0
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../!DEV-marketplace-autofill.user.js'), 'utf8')
    .replace(/\}\)\(\);\s*$/, `
        globalThis.testHooks = {
            parseHtmlTable, readClipboard, getVehicleFromClipboard, scraperHeaders,
            createPanel, fillField, verifyMarketplaceListing,
            setFields: (find, fill) => { findField = find; fillField = fill; }
        };
    })();`);
const elements = [];
class Element {
    constructor(tag, text = '', href = '') {
        this.tagName = tag.toUpperCase();
        this.nodeType = 1;
        this.style = {};
        this.children = [];
        this.listeners = {};
        this.textContent = text;
        this.childNodes = [{ nodeType: 3, nodeValue: text }];
        this.href = href;
        elements.push(this);
    }
    setAttribute() {}
    addEventListener(type, handler) { this.listeners[type] = handler; }
    append(...children) { this.children.push(...children); }
    appendChild(child) { this.append(child); }
    querySelector(selector) { return selector === 'a[href]' && this.href ? { href: this.href } : null; }
}
let htmlRows = [];
const document = {
    readyState: 'loading',
    body: new Element('body'),
    addEventListener() {},
    createElement: tag => new Element(tag),
    getElementById: () => null
};
const window = { location: { href: 'https://www.facebook.com/marketplace/edit/?listing_id=123' } };
class HTMLButtonElement extends Element {
    constructor() { super('button'); this.clicks = 0; }
    scrollIntoView() {}
    click() { this.clicks++; }
}
let clipboard = '';
const context = {
    document, window, Element, HTMLButtonElement, Node: { TEXT_NODE: 3 }, URL, DOMException,
    navigator: { clipboard: { readText: async () => clipboard } },
    console: { error() {} },
    DOMParser: class {
        parseFromString() {
            return { querySelectorAll: () => [{ querySelectorAll: () => htmlRows }] };
        }
    }
};
vm.runInNewContext(source, context);
const { parseHtmlTable, readClipboard, getVehicleFromClipboard, scraperHeaders,
    createPanel, fillField, verifyMarketplaceListing, setFields } = context.testHooks;

function row(overrides = {}) {
    const data = {
        Mrkt: 'https://www.facebook.com/marketplace/edit/?listing_id=123',
        Stock: 'R1', Year: '2024', Ext: 'Black', Make: 'Jeep', Model: 'Example',
        Price: '$42,900', Description: 'Details', 'Listing ID': 'dealer-id',
        ...overrides
    };
    return scraperHeaders.map(header => data[header] || '').join('\t');
}

const itemLink = 'https://www.facebook.com/marketplace/item/123/?ref=profile';
const headerCells = scraperHeaders.map(header => new Element('td', header));
const dataCells = scraperHeaders.map(header =>
    new Element('td', header === 'Mrkt' ? 'Edit listing' : '', header === 'Mrkt' ? itemLink : '')
);
htmlRows = [{ cells: headerCells }, { cells: dataCells }];
assert.equal(parseHtmlTable('fixture')[1][2], itemLink, 'HTML clipboard lost the linked Mrkt URL');
htmlRows = [{ cells: dataCells }];
assert.equal(parseHtmlTable('fixture')[0][2], itemLink, 'Headerless HTML clipboard lost the linked Mrkt URL');

const fields = [];
let changeRouteAfterPrice = false;
let changeRouteAfterDescription = false;
let priceFails = false;
setFields(
    name => ({ name, matches: () => true, value: '' }),
    async (field, value) => {
        fields.push({ name: field.name, value });
        if (field.name === 'Price' && changeRouteAfterPrice) {
            window.location.href = 'https://www.facebook.com/marketplace/item/999/';
        }
        if (field.name === 'Description' && changeRouteAfterDescription) {
            window.location.href = 'https://www.facebook.com/marketplace/item/999/';
        }
        return !(field.name === 'Price' && priceFails);
    }
);
createPanel();
const update = elements.find(element => element.textContent === 'Update price & desc');
const status = elements.find(element => element.tagName === 'SPAN');

async function click(link, pageUrl) {
    clipboard = row({ Mrkt: link });
    window.location.href = pageUrl;
    fields.length = 0;
    await update.listeners.click();
}

async function runTests() {
    const edit = 'https://www.facebook.com/marketplace/edit/?listing_id=123';
    const dataValues = row().split('\t');
    const richCells = scraperHeaders.map((header, index) =>
        new Element('td', header === 'Mrkt' ? 'Edit listing' : dataValues[index],
            header === 'Mrkt' ? itemLink : '')
    );
    htmlRows = [{ cells: headerCells }, { cells: richCells }];
    context.navigator.clipboard.read = async () => [{
        types: ['text/html'],
        getType: async () => ({ text: async () => 'fixture' })
    }];
    assert.equal(getVehicleFromClipboard(await readClipboard()).marketplaceUrl, itemLink,
        'Reading a copied sheet row lost the Mrkt hyperlink');
    delete context.navigator.clipboard.read;

    await click(edit, edit);
    assert.deepEqual(fields.map(field => field.name), ['Price', 'Description']);
    assert.equal(update.textContent, 'Update price & desc', 'Button text changed after success');
    assert(status.textContent.includes('✓ Black 2024 Jeep Example'), 'Success message missing vehicle info');
    assert(status.textContent.includes('✓ Confirmed correct listing'), 'Success message missing confirmation');
    assert(status.textContent.includes('✓ Update price — → $42,900'), 'Success message missing price update');
    assert(status.textContent.includes('✓ Add rental disclosure'), 'Success message missing rental disclosure step');
    assert(status.textContent.includes('✓ Updated whole description'), 'Success message missing description step');

    await click(itemLink, edit);
    assert.equal(fields.length, 2, 'Item link did not match the corresponding edit URL');
    await click(edit, 'https://www.facebook.com/marketplace/item/123/');
    assert.equal(fields.length, 2, 'Edit link did not match the corresponding item URL');
    await click('https://www.facebook.com/marketplace/item/9007199254740993/',
        'https://www.facebook.com/marketplace/edit/?listing_id=9007199254740992');
    assert.equal(fields.length, 0, 'Different large listing IDs were treated as equal');

    for (const [link, page] of [
        [edit, 'https://www.facebook.com/marketplace/item/999/'],
        ['', edit],
        ['https://example.com/marketplace/item/123/', edit],
        ['https://facebook.com.evil.test/marketplace/item/123/', edit],
        ['http://www.facebook.com/marketplace/item/123/', edit],
        ['https://evil@www.facebook.com/marketplace/item/123/', edit],
        ['https://www.facebook.com/marketplace/item/123/?listing_id=999', edit],
        ['https://www.facebook.com/marketplace/edit/?listing_id=123&listing_id=999', edit],
        [edit, 'https://www.facebook.com/marketplace/create/vehicle'],
        [edit, 'https://www.facebook.com/marketplace/edit/']
    ]) {
        await click(link, page);
        assert.equal(fields.length, 0, `Unsafe update for ${link} on ${page}`);
        assert.equal(update.textContent, 'Update price & desc', 'Button remained in failed state');
        assert(status.textContent.includes('Mrkt') || status.textContent.includes('listing'),
            'Listing validation error was not shown');
    }

    changeRouteAfterPrice = true;
    await click(edit, edit);
    assert.deepEqual(fields.map(field => field.name), ['Price'], 'Description was modified after navigation to another listing');
    assert(status.textContent.includes('does not match'), 'Navigation during update was not reported');
    changeRouteAfterPrice = false;

    changeRouteAfterDescription = true;
    await click(edit, edit);
    assert.deepEqual(fields.map(field => field.name), ['Price', 'Description']);
    assert.equal(update.textContent, 'Update price & desc', 'Navigation was reported as success');
    assert(status.textContent.includes('does not match'), 'Navigation after the final write was not reported');
    changeRouteAfterDescription = false;

    window.location.href = edit;
    window.setTimeout = callback => {
        window.location.href = 'https://www.facebook.com/marketplace/item/999/';
        callback();
    };
    const optionField = new HTMLButtonElement();
    await assert.rejects(
        fillField(optionField, '42900', false, [], () => verifyMarketplaceListing(edit)),
        /does not match/
    );
    assert.equal(optionField.clicks, 1, 'An option was clicked after navigation');

    priceFails = true;
    await click(edit, edit);
    assert.equal(update.textContent, 'Update price & desc', 'Partial update was reported as success');
    assert(status.textContent.includes('Could not update: Price'), 'Partial failure was hidden');
    priceFails = false;

    clipboard = row({ Price: '$42,900.50' });
    window.location.href = edit;
    await update.listeners.click();
    assert(status.textContent.includes('$42,900.50'), 'Success message lost cents');
}

runTests().then(() => console.log('Marketplace listing validation tests passed'), error => {
    console.error(error);
    process.exitCode = 1;
});
