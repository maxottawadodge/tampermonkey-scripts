// Version: 1.1.0
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../!DEV-marketplace-autofill.user.js'), 'utf8')
    .replace(/\}\)\(\);\s*$/, `
        globalThis.testHooks = {
            getVehicleFromClipboard, scraperHeaders, createPanel,
            setFillHandlers: (fill, update) => { fillVehicleForm = fill; updatePriceAndDescription = update; },
            setMockFindField: (mockFn) => { findField = mockFn; }
        };
    })();`);
const elements = [];
class Element {
    constructor(tag) {
        this.tag = tag;
        this.style = {};
        this.children = [];
        this.listeners = {};
        elements.push(this);
    }
    setAttribute() {}
    addEventListener(type, handler) { this.listeners[type] = handler; }
    append(...children) { this.children.push(...children); }
    appendChild(child) { this.append(child); }
}
const document = {
    readyState: 'loading',
    body: new Element('body'),
    addEventListener() {},
    createElement: tag => new Element(tag),
    getElementById: () => null
};
let clipboard = '';
const context = {
    document,
    window: { location: { href: 'https://www.facebook.com/marketplace/edit/?listing_id=123' } },
    navigator: { clipboard: { readText: async () => clipboard } },
    console: { error() {} },
    DOMException,
    URL
};
vm.runInNewContext(source, context);
const { getVehicleFromClipboard, scraperHeaders, createPanel, setFillHandlers, setMockFindField } = context.testHooks;

function row(overrides = {}, includeHeaders = false, legacy = false) {
    const values = {
        Stock: 'A123',
        Year: '2024',
        Make: 'Jeep',
        Model: 'Example',
        Mrkt: 'https://www.facebook.com/marketplace/edit/?listing_id=123',
        Price: '$42,900',
        Description: 'Vehicle details\n.\nFor more information or to schedule a test drive, contact us at:\nAsk for Alex',
        'Listing ID': 'LIST-1',
        ...overrides
    };
    const headers = legacy ? scraperHeaders.slice(0, -1) : scraperHeaders;
    const serialize = cells => cells.map(value => {
        const text = String(value).replace(/"/g, '""');
        return /["\t\r\n]/.test(text) ? `"${text}"` : text;
    }).join('\t');
    const data = serialize(headers.map(header => values[header] || ''));
    return includeHeaders ? `${serialize(headers)}\n${data}` : data;
}

const priceLine = 'Price: $42,900 plus tax and licensing.';
const rentalLine = 'Previously used as a daily rental';
const standard = getVehicleFromClipboard(row());
assert.equal(standard.price, '42900');
assert(standard.description.includes(`${priceLine}\n.\nFor more information`));
assert(!standard.description.includes(rentalLine), 'Non-rental vehicle gained a rental disclosure');

const rental = getVehicleFromClipboard(row({ Stock: ' r123 ' }));
assert(rental.description.includes(`${rentalLine}\n.\n${priceLine}\n.\nFor more information`));
const existing = getVehicleFromClipboard(row({
    Stock: 'R1',
    Description: `Details\n${rentalLine}\n.\nPrice: $10,000 plus tax and licensing.\n.\nFor more information or to schedule a test drive, contact us at:`
}, true));
assert.equal(existing.description.split(rentalLine).length - 1, 1, 'Rental disclosure was duplicated');
assert.equal(existing.description.split('Price:').length - 1, 1, 'Price disclosure was duplicated');
assert(existing.description.includes(priceLine) && !existing.description.includes('$10,000'), 'Existing price was not refreshed');

const missingRental = getVehicleFromClipboard(row({
    Stock: 'R2', Description: 'Details\nPrice: Contact us for pricing plus tax and licensing.'
}, false, true));
assert(missingRental.description.includes(`${rentalLine}\n.\n${priceLine}`), 'Rental was not inserted before an existing price');
const noContact = getVehicleFromClipboard(row({ Stock: 'R3', Description: 'Custom text' }));
assert(noContact.description.endsWith(`${rentalLine}\n\n${priceLine}`));
const optionalBlank = getVehicleFromClipboard(row({ 'Listing ID': '', 'Scraped On': '', Condition: '' }));
assert(optionalBlank.description.includes(priceLine), 'A full manually copied row with empty trailing cells was rejected');
assert.throws(() => getVehicleFromClipboard(row().split('\t').slice(0, 19).join('\t')), /23- or 24-column/);
const cents = getVehicleFromClipboard(row({ Price: '$42,900.50' }));
assert.equal(cents.price, '42900.50');
assert(cents.description.includes('Price: $42,900.50 plus tax and licensing.'), 'Fractional price did not match the listing price');
const retained = getVehicleFromClipboard(row({ Description: `Details\n${rentalLine}` }));
assert(retained.description.includes(rentalLine), 'Existing disclosure was removed for a non-R stock');

for (const price of ['', '0', '-100', '$42,900.999', 'Contact us', '1e100', '999999999999999999']) {
    assert.throws(() => getVehicleFromClipboard(row({ Price: price })), /valid price/, `Invalid price accepted: ${price}`);
}
assert.throws(() => getVehicleFromClipboard(row({ Description: '' })), /needs a description/);
assert.throws(() => getVehicleFromClipboard(row({ Description: 'Details\nPrice: $100' })), /unrecognized or duplicate/);
assert.throws(() => getVehicleFromClipboard(row({
    Description: 'Price: $100 plus tax and licensing.\nPrice: $200 plus tax and licensing.'
})), /unrecognized or duplicate/);

async function testButtons() {
    const applied = [];
    setMockFindField(() => null);
    setFillHandlers(
        async vehicle => { applied.push(['autofill', vehicle]); return { filledCount: 1, failed: [] }; },
        async vehicle => { applied.push(['update', vehicle]); return { filledCount: 2, failed: [] }; }
    );
    clipboard = row({ Stock: 'R123' });
    createPanel();
    const autofill = elements.find(element => element.textContent === 'Autofill');
    const update = elements.find(element => element.textContent === 'Update price & desc');
    await autofill.listeners.click();
    assert.equal(applied.length, 0, 'Autofill bypassed confirmation');
    await autofill.listeners.click();
    await update.listeners.click();
    assert.equal(applied.length, 2, 'Both actions did not process the row');
    for (const [action, vehicle] of applied) {
        assert(vehicle.description.includes(rentalLine) && vehicle.description.includes(priceLine),
            `${action} did not receive the prepared description`);
    }
    clipboard = row({ Price: '' });
    await update.listeners.click();
    assert.equal(applied.length, 2, 'Update modified fields with an invalid price');
    await autofill.listeners.click();
    await autofill.listeners.click();
    assert.equal(applied.length, 2, 'Autofill modified fields with an invalid price');
    assert(elements.find(element => element.tag === 'span').textContent.includes('valid price'),
        'Invalid price was not shown to the user');
}

testButtons().then(() => console.log('Marketplace compliance tests passed'), error => {
    console.error(error);
    process.exitCode = 1;
});
