// Version: 1.21
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../!DEV-financing-summary.user.js'), 'utf8');

function generate({ option = 2, frequency = '24', trade = true, dms, header = 'Alex Smith - Sales Consultant', mileage = '88551', vehicle = '2022 Example Model', tradeDescription = '2017 Example Trade', customerText = 'Doe, Jane (613) 555-1234 (Jane)', deposit = '$1,000.00', worksheet = 'financing', initialNavigation = [] } = {}) {
    let html = '';
    let alert = '';
    let click;
    const cell = (text, next = '', nextRow = '') => ({
        textContent: text,
        nextElementSibling: { textContent: next },
        querySelector: () => null,
        closest: () => ({
            previousElementSibling: { cells: [{ textContent: vehicle }] },
            nextElementSibling: { cells: [{ textContent: nextRow }] }
        })
    });
    const cells = [
        cell('Sales Rep:', '', 'Alex Smith'),
        cell('Business Manager:', '', 'Taylor'),
        cell('Stock #', 'A123-NEW'),
        cell('Current KM:', mileage),
        cell('LESS: TRADE ALLOWANCE:', '$2,000.00')
    ];
    const controls = {
        optShow1: { checked: option === 1 },
        optShow2: { checked: option === 2 },
        optShow3: { checked: option === 3 },
        cmbTerm1: { value: '60' },
        cmbPmtsYear1: { value: '26' },
        txtPay1: { value: '445.52' },
        cmbTerm2: { value: '72' },
        cmbPmtsYear2: { value: frequency },
        txtPay2: { value: '393.20' },
        cmbTerm3: { value: '84' },
        cmbPmtsYear3: { value: '12' },
        txtPay3: { value: '900.10' },
        tdMultipleDeposit: { textContent: deposit },
        ...(dms === undefined ? {} : { custDMS: { textContent: dms } })
    };
    const customer = { childNodes: [{ nodeType: 3, textContent: customerText }] };
    const tradeLink = { closest: () => ({ nextElementSibling: { cells: [{ textContent: trade ? tradeDescription : '' }] } }) };
    const button = {
        style: {},
        addEventListener: (event, handler) => { if (event === 'click') click = handler; }
    };
    const document = {
        getElementById: id => controls[id] || null,
        querySelectorAll: selector => selector === 'td' ? cells : selector === 'td.link_yellow' ? [{ textContent: header }] : [],
        querySelector: selector => ({
            'a[href*="customers_view.asp?ID="]': customer,
            'a[href*="TradeInformation.asp"]': tradeLink,
            '[data-bind="textCurrency: trade.tradeAllowance"]': { textContent: '$2,000.00' }
        })[selector] || null,
        createElement: () => button,
        body: { appendChild() {} }
    };
    const listeners = {};
    const popupDoc = {
        navigation: initialNavigation,
        leaseSection: { hidden: true },
        open() {}, write: value => { html = value; }, close() {},
        querySelectorAll: selector => selector.startsWith('.sheet ') ? popupDoc.navigation || [] : [],
        querySelector: selector => selector === '[data-lease-section]' ? popupDoc.leaseSection :
            selector === '.toolbar button' ? { matches: name => name === '.toolbar button', focus() { popupDoc.printFocused = true; } } :
            selector === '[data-group="finance"] [data-choice="Cash"].on' && popupDoc.cashSelected ? {} :
            selector === '[data-group="finance"] [data-choice="Purchase"].on, [data-group="finance"] [data-choice="Lease"].on' && popupDoc.financeSelected ? {} :
            selector === '[data-group="finance"] [data-choice="Lease"].on' && popupDoc.leaseSelected ? {} : null,
        addEventListener: (type, handler) => { listeners[type] = handler; }
    };
    const window = {
        location: { pathname: `/webasp/Sales/${worksheet}_worksheet.asp` },
        open: () => ({ document: popupDoc, focus() {} })
    };
    vm.runInNewContext(source, {
        document, window, Node: { TEXT_NODE: 3 },
        alert: message => { alert = message; }
    });
    click();
    return { html, alert, popupDoc, listeners };
}

const selected = generate();
for (const value of ['Jane Doe', 'Alex Smith', 'Taylor', 'A123', '2022 EXAMPLE MODEL',
    '88,551', '72', '$393.20', '2017 EXAMPLE TRADE', '$2,000.00']) {
    assert.ok(selected.html.includes(value), `Missing ${value}`);
}
assert.ok(!selected.html.includes('555-1234'));
assert.match(selected.html, /Mileage:<span class="f"[^>]*>88,551<\/span> KM/);
assert.match(generate({ mileage: '1234567 km' }).html, /Mileage:<span class="f"[^>]*>1,234,567<\/span> KM/);
assert.match(generate({ mileage: '' }).html, /Mileage:<span class="f"[^>]*><\/span> KM/);
assert.match(selected.html, /class="cb on"[^>]*><\/span>semi-monthly/);
assert.match(selected.html, /class="cb on"[^>]*><\/span>\$1,000/);
const first = generate({ option: 1 });
assert.ok(first.html.includes('$445.52'));
assert.match(first.html, /class="cb on"[^>]*><\/span>bi-weekly/);
const third = generate({ option: 3 });
assert.ok(third.html.includes('$900.10'));
assert.match(third.html, /class="cb on"[^>]*><\/span>monthly/);
assert.doesNotMatch(generate({ trade: false }).html, /2017 EXAMPLE TRADE|\$2,000\.00/);
const summaryField = (html, label) => {
    const match = html.match(new RegExp(`${label}:<span class="f"[^>]*>([^<]*)</span>`)) ||
        html.match(new RegExp(`${label}:<span class="suggest-field"[^>]*><input [^>]*value="([^"]*)"`));
    assert.ok(match, `Missing ${label} field`);
    return match[1];
};
assert.equal(summaryField(selected.html, 'Customer #'), '');
assert.equal(summaryField(selected.html, 'Desking Manager'), '');
const manager = generate({ dms: 'DMS # 00123', header: 'Jordan Lee - Sales Manager' });
assert.equal(summaryField(manager.html, 'Customer #'), '00123');
assert.equal(summaryField(manager.html, 'Desking Manager'), 'Jordan Lee');
assert.equal(summaryField(generate({ dms: 'DMS #' }).html, 'Customer #'), '');
assert.equal(summaryField(generate({ dms: 'CMF # 123' }).html, 'Customer #'), '');
assert.equal(summaryField(generate({ header: 'Jordan Lee - Business Manager' }).html, 'Desking Manager'), '');
assert.equal(summaryField(generate({ header: 'Jordan Lee - General Sales Manager' }).html, 'Desking Manager'), 'Jordan Lee');
assert.equal(summaryField(generate({ header: 'Jordan Lee - Used Car Manager' }).html, 'Desking Manager'), 'Jordan Lee');
assert.equal(summaryField(generate({ customerText: 'Doe, Jane (Jane)' }).html, 'Customer'), 'Jane Doe');
const cash = generate({ worksheet: 'cash', option: 0 });
assert.equal(cash.alert, '');
assert.match(cash.html, /class="cb on"[^>]*data-choice="Cash"/);
assert.doesNotMatch(cash.html, /class="cb on"[^>]*data-choice="Purchase"/);
assert.equal(summaryField(cash.html, 'Payment'), '');
assert.equal(summaryField(cash.html, 'Trade Value Accepted'), '$2,000.00');
assert.equal(summaryField(generate({ worksheet: 'cash', trade: false }).html, 'Trade Value Accepted'), '');
assert.equal(summaryField(generate({ tradeDescription: 'NO TRADE - none' }).html, 'Lien/Bank'), 'N/A');
const noTrade = generate({ tradeDescription: 'No Trade' });
assert.equal(summaryField(noTrade.html, 'Trade Value Accepted'), 'N/A');
assert.equal(summaryField(noTrade.html, 'Lien/Bank'), 'N/A');
assert.match(noTrade.html, /Mileage:<span class="f"[^>]*>N\/A<\/span> KM/);
assert.equal(summaryField(selected.html, 'Lien/Bank'), '');
const cashWithFinanceControls = generate({ worksheet: 'cash', option: 2 });
assert.equal(summaryField(cashWithFinanceControls.html, 'Payment'), '');
assert.doesNotMatch(cashWithFinanceControls.html, /class="cb on"[^>]*data-choice="semi-monthly"/);
assert.match(selected.html, /class="cb on"[^>]*data-choice="Purchase"/);
assert.doesNotMatch(selected.html, /class="cb on"[^>]*data-choice="Cash"/);
assert.doesNotMatch(generate({ deposit: '$0.00' }).html, /data-choice-other>\$0\.00/);
assert.match(selected.html, /Language:<span class="f"[^>]*data-skip-tab/);
assert.match(selected.html, /<span data-lease-section hidden>Km Allowed:/);
assert.equal((selected.html.match(/<div class="line">/g) || []).length, 1);
assert.match(selected.html, /<div data-skip-tab-group>\s*<div class="row plates-row">[\s\S]*<\/div>\s*<\/main>/);
assert.match(selected.html, /\.toolbar button:focus \{ background: #2e9d3f/);
assert.match(selected.html, /@media print \{ \.toolbar, \.suggestion, \.suggestion-list \{ display: none; \}/);

function suggestionInput(type, value = '') {
    const typed = { textContent: '' };
    const rest = { textContent: '' };
    const size = { textContent: '' };
    const suggestion = { hidden: true };
    const wrapper = { querySelector: selector => ({
        '.suggestion-typed': typed, '.suggestion-rest': rest,
        '.suggest-size': size, '.suggestion': suggestion
    })[selector] };
    const line = {
        insertAdjacentHTML(position, html) {
            this.inserted = html;
            this.nextElementSibling = { querySelector: () => ({ focus() { line.focused = true; } }) };
        }
    };
    return {
        value, dataset: { suggest: type }, selectionStart: value.length, selectionEnd: value.length,
        matches: selector => selector === 'input[data-suggest]',
        closest: selector => selector === '.line' ? line : wrapper,
        setSelectionRange(start, end) { this.selectionStart = start; this.selectionEnd = end; },
        typed, rest, size, suggestion, line
    };
}
function dispatch(fixture, type, input, key, shiftKey = false) {
    let prevented = false;
    fixture.popupDoc.activeElement = input;
    fixture.listeners[type]({ target: input, key, shiftKey, preventDefault() { prevented = true; } });
    return prevented;
}
const managerInput = suggestionInput('manager', 'j');
dispatch(selected, 'input', managerInput);
assert.equal(managerInput.rest.textContent, 'osianne Chevrier');
assert.equal(managerInput.size.textContent, 'Josianne Chevrier');
assert.equal(managerInput.suggestion.hidden, false);
assert.equal(dispatch(selected, 'keydown', managerInput, 'Tab'), false);
assert.equal(managerInput.value, 'j');
dispatch(selected, 'focusout', managerInput);
assert.equal(managerInput.size.textContent, 'j');
assert.equal(managerInput.suggestion.hidden, true);
dispatch(selected, 'focusin', managerInput);
assert.equal(dispatch(selected, 'keydown', managerInput, 'Enter'), true);
assert.equal(managerInput.value, 'Josianne Chevrier');
assert.equal(managerInput.rest.textContent, '');
assert.equal(managerInput.suggestion.hidden, true);
const gervais = suggestionInput('manager', 'm');
dispatch(selected, 'input', gervais);
assert.equal(gervais.rest.textContent, 'ichael Gervais');
const toneau = suggestionInput('includedFirst', 'ton');
const toneauList = { innerHTML: '', hidden: true };
toneau.closest = selector => selector === '.line' ? toneau.line : { querySelector: selector => ({
    '.suggestion-typed': toneau.typed, '.suggestion-rest': toneau.rest, '.suggest-size': toneau.size,
    '.suggestion': toneau.suggestion, '.suggestion-list': toneauList })[selector] };
dispatch(selected, 'input', toneau);
assert.equal(toneau.rest.textContent, 'NEAU COVER');
assert.equal(toneauList.hidden, false);
assert.deepEqual([...toneauList.innerHTML.matchAll(/data-value="([^"]+)"/g)].map(match => match[1]), [
    'TONNEAU COVER (HARD TRI-FOLD)', 'TONNEAU COVER (RETRACTABLE)',
    'TONNEAU COVER (ROLL-UP)', 'TONNEAU COVER (SOFT TRI-FOLD)'
]);
dispatch(selected, 'keydown', toneau, 'ArrowDown');
assert.equal(toneau.rest.textContent, 'NEAU COVER (HARD TRI-FOLD)');
assert.ok(!toneauList.innerHTML.includes('data-value="TONNEAU COVER (HARD TRI-FOLD)"'));
dispatch(selected, 'keydown', toneau, 'Enter');
assert.equal(toneau.value, 'TONNEAU COVER (HARD TRI-FOLD)');
const android = suggestionInput('includedFirst', 'android');
dispatch(selected, 'input', android);
assert.equal(android.rest.textContent, '');
assert.equal(android.suggestion.hidden, true);
assert.equal(dispatch(selected, 'keydown', android, 'Enter'), true);
assert.equal(android.value, 'STEREO HEADUNIT (CARPLAY/ANDROID AUTO)');
for (const [typed, expected] of [['clean, f', 'CLEAN, FULL TANK'], ['sound', 'SOUND SYSTEM'], ['gravel', 'GRAVEL GUARD'], ['krow', 'KROWN']]) {
    const input = suggestionInput('includedNext', typed);
    dispatch(selected, 'input', input);
    dispatch(selected, 'keydown', input, 'Enter');
    assert.equal(input.value, expected);
}
const rimsInput = suggestionInput('includedNext', 'rims');
dispatch(selected, 'input', rimsInput);
dispatch(selected, 'keydown', rimsInput, 'Enter');
assert.equal(rimsInput.value, 'STEEL RIMS');
const thisYear = new Date().getFullYear();
for (const [vehicleYear, expected] of [[thisYear, 'CLEAN, FULL TANK'], [thisYear + 1, 'CLEAN, FULL TANK'], [thisYear - 1, 'CLEAN, SAFETY, FULL TANK']]) {
    const fixture = generate({ vehicle: `${vehicleYear} Example Model` });
    const input = suggestionInput('includedFirst');
    dispatch(fixture, 'focusin', input);
    assert.equal(input.rest.textContent, expected);
}
const lastList = { innerHTML: '', hidden: true };
const lastInput = suggestionInput('includedNext', 'e');
lastInput.closest = selector => selector === '.line' ? lastInput.line : { querySelector: selector => ({
    '.suggestion-typed': lastInput.typed, '.suggestion-rest': lastInput.rest, '.suggest-size': lastInput.size,
    '.suggestion': lastInput.suggestion, '.suggestion-list': lastList })[selector] };
dispatch(selected, 'input', lastInput);
const lastValues = [...lastList.innerHTML.matchAll(/data-value="([^"]+)"/g)].map(match => match[1]);
assert.ok(!lastValues.includes('NOTHING ELSE'));
assert.match(selected.html, /<\/div>\s*<div class="line nothing-else">NOTHING ELSE<\/div>\s*<\/div>/);
const extraLine = suggestionInput('includedNext');
let removed = false;
const extraRow = { remove() { removed = true; } };
const originalClosest = suggestionInput('includedNext').closest;
extraLine.closest = selector => selector === '.line' ? extraRow : originalClosest(selector);
dispatch(selected, 'focusout', extraLine);
assert.equal(removed, true);
const firstLine = suggestionInput('includedFirst');
firstLine.line.remove = () => { throw new Error('first line must stay'); };
dispatch(selected, 'focusout', firstLine);
const filledLine = suggestionInput('includedNext', 'KROWN');
removed = false;
filledLine.closest = selector => selector === '.line' ? extraRow : originalClosest(selector);
dispatch(selected, 'focusout', filledLine);
assert.equal(removed, false);
let inserted = '';
let focusedNew = false;
const fixedLine = {
    insertAdjacentHTML(position, html) { inserted = position + html; },
    get previousElementSibling() { return { querySelector: () => ({ focus() { focusedNew = true; } }) }; }
};
fixedLine.matches = selector => selector === '.nothing-else';
selected.listeners.click({ target: fixedLine });
assert.match(inserted, /^beforebegin<div class="line">.*data-suggest="includedNext"/);
assert.equal(focusedNew, true);
const emptyFirst = suggestionInput('includedFirst');
dispatch(selected, 'focusin', emptyFirst);
dispatch(selected, 'keydown', emptyFirst, 'ArrowDown');
assert.equal(emptyFirst.rest.textContent, 'ALL SEASON TIRES');
const sideSteps = suggestionInput('includedNext', 'side');
dispatch(selected, 'input', sideSteps);
assert.equal(sideSteps.rest.textContent, ' STEPS');
const unmatchedManager = suggestionInput('manager', 'Z');
dispatch(selected, 'input', unmatchedManager);
assert.equal(unmatchedManager.rest.textContent, '');
assert.equal(dispatch(selected, 'keydown', unmatchedManager, 'Enter'), true);
assert.equal(unmatchedManager.value, 'Z');
const fiInput = suggestionInput('fi', 'a');
dispatch(selected, 'input', fiInput);
assert.equal(fiInput.rest.textContent, 'llan Garner');
assert.equal(dispatch(selected, 'keydown', fiInput, 'Enter'), true);
assert.equal(fiInput.value, 'Allan Garner');
const includedInput = suggestionInput('includedFirst');
assert.equal(includedInput.suggestion.hidden, true);
dispatch(selected, 'focusin', includedInput);
assert.equal(includedInput.rest.textContent, 'CLEAN, SAFETY, FULL TANK');
assert.equal(includedInput.suggestion.hidden, false);
dispatch(selected, 'focusout', includedInput);
assert.equal(includedInput.suggestion.hidden, true);
dispatch(selected, 'focusin', includedInput);
assert.equal(dispatch(selected, 'keydown', includedInput, 'Enter'), true);
assert.equal(includedInput.value, 'CLEAN, SAFETY, FULL TANK');
assert.match(includedInput.line.inserted, /data-suggest="includedNext"/);
assert.equal(includedInput.line.focused, true);
const customLine = suggestionInput('includedFirst', 'CUSTOM ACCESSORY');
dispatch(selected, 'keydown', customLine, 'Enter');
assert.equal(customLine.value, 'CUSTOM ACCESSORY');
assert.match(customLine.line.inserted, /data-suggest="includedNext"/);
for (const type of ['includedFirst', 'includedNext']) {
    for (const [prefix, expected] of [
        ['un', 'UNDERCOAT'], ['win', 'WINTER TIRES'], ['all', 'ALL SEASON TIRES'],
        ['ste', 'STEEL RIMS'], ['rim', 'RIMS'], ['sof', 'SOFT TOP'],
        ['ton', 'TONNEAU COVER'], ['lin', 'LINE-X'], ['hea', 'HEATED SEATS']
    ]) {
        const input = suggestionInput(type, prefix);
        dispatch(selected, 'input', input);
        assert.equal(input.rest.textContent, expected.slice(prefix.length));
        assert.equal(dispatch(selected, 'keydown', input, 'Enter'), true);
        assert.equal(input.value, expected);
        assert.match(input.line.inserted, /data-suggest="includedNext"/);
    }
}
for (const [prefix, expected] of [
    ['alb', 'Alberta'], ['brit', 'British Columbia'], ['man', 'Manitoba'],
    ['new b', 'New Brunswick'], ['newf', 'Newfoundland and Labrador'],
    ['nova', 'Nova Scotia'], ['prince', 'Prince Edward Island'], ['sas', 'Saskatchewan'],
    ['north', 'Northwest Territories'], ['nun', 'Nunavut'], ['yuk', 'Yukon']
]) {
    const input = suggestionInput('province', prefix);
    dispatch(selected, 'input', input);
    assert.equal(input.rest.textContent, expected.slice(prefix.length));
    assert.equal(dispatch(selected, 'keydown', input, 'Enter'), true);
    assert.equal(input.value, expected);
}
const nextInput = suggestionInput('includedNext');
const emptyPlate = {
    hasAttribute: () => false,
    matches: selector => selector === '.cb',
    closest: () => ({ querySelector: () => null }),
    focus() { selected.popupDoc.plateFocused = true; }
};
selected.popupDoc.navigation = [nextInput, emptyPlate];
dispatch(selected, 'focusin', nextInput);
assert.equal(nextInput.rest.textContent, '');
assert.equal(nextInput.suggestion.hidden, true);
assert.equal(dispatch(selected, 'keydown', nextInput, 'Enter'), true);
assert.equal(nextInput.value, '');
assert.equal(selected.popupDoc.printFocused, true);
assert.notEqual(selected.popupDoc.plateFocused, true);
assert.equal(nextInput.line.inserted, undefined);
selected.popupDoc.printFocused = false;
assert.equal(dispatch(selected, 'keydown', nextInput, 'Enter'), true);
assert.equal(selected.popupDoc.printFocused, true);
assert.equal(nextInput.line.inserted, undefined);
let plateClicks = 0;
const plate = {
    matches: selector => selector === '.cb[role="checkbox"]',
    click() { plateClicks++; }
};
let movedFromPlate = false;
const afterPlate = {
    hasAttribute: () => false,
    matches: () => false,
    closest: () => null,
    focus() { movedFromPlate = true; }
};
selected.popupDoc.navigation = [plate, afterPlate];
assert.equal(dispatch(selected, 'keydown', plate, ' '), true);
assert.equal(movedFromPlate, true);
movedFromPlate = false;
assert.equal(dispatch(selected, 'keydown', plate, 'Enter'), true);
assert.equal(movedFromPlate, true);
assert.equal(plateClicks, 2);

let focused;
const group = {
    selected: true,
    other: '',
    querySelector(selector) {
        return selector === '.cb.on' ? (this.selected ? {} : null) :
            selector === '[data-choice-other]' ? { matches: name => name === 'input', value: this.other } : null;
    }
};
function navField({ value = '', checkbox = false, leaseOnly = false, choiceOther = false, skipTab = false, skipOnCash = false, bottom = false, groupElement = null } = {}) {
    return {
        value, textContent: value,
        hasAttribute: name => name === 'data-skip-tab' ? skipTab : name === 'data-lease-only' ? leaseOnly : name === 'data-choice-other' && choiceOther,
        matches: selector => selector === '.cb' ? checkbox :
            selector === 'input' || (selector === '.sheet [contenteditable="true"]' && !checkbox),
        closest: selector => selector === '[data-skip-tab-group]' ? (bottom ? {} : null) :
            selector === '[data-skip-on-cash]' ? (skipOnCash ? {} : null) : groupElement,
        setAttribute() {},
        focus() { focused = this; }
    };
}
const origin = navField();
const filled = navField({ value: 'FILLED' });
const choice = navField({ checkbox: true, groupElement: group });
const other = navField({ choiceOther: true, groupElement: group });
const leaseKm = navField({ leaseOnly: true });
const language = navField({ skipTab: true });
const blank = navField();
const bottomField = navField({ bottom: true });
generate({ initialNavigation: [filled, language, blank] });
assert.equal(focused, blank);
selected.popupDoc.navigation = [origin, filled, language, choice, other, leaseKm, blank, bottomField];
assert.equal(dispatch(selected, 'keydown', origin, 'Tab'), true);
assert.equal(focused, blank);
assert.equal(dispatch(selected, 'keydown', origin, 'Enter'), true);
assert.equal(focused, blank);
selected.popupDoc.leaseSelected = true;
dispatch(selected, 'keydown', origin, 'Tab');
assert.equal(focused, leaseKm);
group.selected = false;
dispatch(selected, 'keydown', origin, 'Tab');
assert.equal(focused, choice);
group.other = 'CUSTOM';
other.value = 'CUSTOM';
other.textContent = 'CUSTOM';
dispatch(selected, 'keydown', origin, 'Tab');
assert.equal(focused, leaseKm);
dispatch(selected, 'keydown', blank, 'Tab', true);
assert.equal(focused, leaseKm);
const toolbar = { matches: selector => selector === '.toolbar button' };
{
    let added = '';
    let focusedLine = false;
    const fixed = {
        insertAdjacentHTML(position, html) { added = position + html; },
        get previousElementSibling() { return { querySelector: () => ({ focus() { focusedLine = true; } }) }; }
    };
    const original = selected.popupDoc.querySelector;
    selected.popupDoc.querySelector = selector => selector === '.nothing-else' ? fixed : original(selector);
    assert.equal(dispatch(selected, 'keydown', toolbar, 'Tab', true), true);
    assert.match(added, /^beforebegin<div class="line">/);
    assert.equal(focusedLine, true);
    selected.popupDoc.querySelector = original;
}
dispatch(selected, 'keydown', toolbar, 'Tab');
assert.equal(focused, origin);

const term = navField({ skipOnCash: true });
const payment = navField({ skipOnCash: true });
const frequency = navField({ checkbox: true, skipOnCash: true });
selected.popupDoc.navigation = [origin, term, payment, frequency, blank];
selected.popupDoc.cashSelected = true;
dispatch(selected, 'keydown', origin, 'Tab');
assert.equal(focused, blank);
dispatch(selected, 'keydown', blank, 'Tab', true);
assert.equal(focused, origin);
selected.popupDoc.cashSelected = false;
dispatch(selected, 'keydown', origin, 'Tab');
assert.equal(focused, term);
dispatch(selected, 'keydown', term, 'Tab');
assert.equal(focused, payment);
dispatch(selected, 'keydown', payment, 'Tab');
assert.equal(focused, frequency);

for (const [type, value] of [['manager', 'j'], ['fi', 'a'], ['province', 'alb']]) {
    const input = suggestionInput(type, value);
    selected.popupDoc.navigation = [input, filled, blank];
    focused = null;
    assert.equal(dispatch(selected, 'keydown', input, 'Enter'), true);
    assert.equal(focused, blank);
}
selected.popupDoc.navigation = [unmatchedManager, filled, blank];
focused = null;
assert.equal(dispatch(selected, 'keydown', unmatchedManager, 'Enter'), true);
assert.equal(focused, blank);

let leaseOn = false;
const financeGroup = {
    querySelectorAll: () => leaseOn ? [leaseCheckbox] : []
};
const leaseCheckbox = {
    matches: selector => selector === '.cb[role="checkbox"]',
    closest: () => financeGroup,
    classList: {
        contains: () => leaseOn,
        toggle: (name, checked) => { leaseOn = checked; selected.popupDoc.leaseSelected = checked; },
        remove: () => { leaseOn = false; selected.popupDoc.leaseSelected = false; }
    },
    setAttribute() {}
};
selected.popupDoc.leaseSelected = false;
dispatch(selected, 'click', leaseCheckbox);
assert.equal(selected.popupDoc.leaseSection.hidden, false);
dispatch(selected, 'click', leaseCheckbox);
assert.equal(selected.popupDoc.leaseSection.hidden, true);
dispatch(selected, 'click', leaseCheckbox);
const purchaseCheckbox = {
    ...leaseCheckbox,
    classList: { contains: () => false, toggle() {} }
};
dispatch(selected, 'click', purchaseCheckbox);
assert.equal(selected.popupDoc.leaseSection.hidden, true);

function requiredWrapper(field, { type = 'field', financeOnly = false } = {}) {
    const attributes = new Map([['data-required', type]]);
    if (financeOnly) attributes.set('data-finance-required', '');
    const classes = new Set();
    const wrapper = {
        matches: selector => selector === '[data-required]',
        hasAttribute: name => attributes.has(name),
        getAttribute: name => attributes.get(name),
        setAttribute: (name, value) => attributes.set(name, value),
        contains: element => element === field,
        querySelector: selector => selector === '.f' || selector === '[data-choice-other]' ? field :
            selector === '.cb.on' && wrapper.checked ? {} : null,
        classList: { toggle: (name, on) => on ? classes.add(name) : classes.delete(name) },
        classes
    };
    field.parentElement = wrapper;
    return wrapper;
}
const required = navField();
const requiredNext = navField();
requiredNext.focus = () => { focused = requiredNext; selected.popupDoc.activeElement = requiredNext; };
const requiredContainer = requiredWrapper(required);
selected.popupDoc.navigation = [required, requiredNext];
assert.equal(dispatch(selected, 'keydown', required, 'Tab'), true);
assert.equal(requiredContainer.classes.has('required-missing'), true);
required.value = 'Completed';
dispatch(selected, 'input', required);
assert.equal(requiredContainer.classes.has('required-missing'), false);
required.value = '';
dispatch(selected, 'keydown', required, 'Enter');
assert.equal(requiredContainer.classes.has('required-missing'), true);

const depositField = navField();
const depositGroup = requiredWrapper(depositField, { type: 'group' });
selected.popupDoc.navigation = [depositField, requiredNext];
dispatch(selected, 'keydown', depositField, 'Tab');
assert.equal(depositGroup.classes.has('required-missing'), true);
depositField.value = '0';
dispatch(selected, 'input', depositField);
assert.equal(depositGroup.classes.has('required-missing'), false);

const financeField = navField();
const financeRequired = requiredWrapper(financeField, { financeOnly: true });
selected.popupDoc.navigation = [financeField, requiredNext];
selected.popupDoc.financeSelected = false;
dispatch(selected, 'keydown', financeField, 'Tab');
assert.equal(financeRequired.classes.has('required-missing'), false);
selected.popupDoc.financeSelected = true;
dispatch(selected, 'keydown', financeField, 'Tab');
assert.equal(financeRequired.classes.has('required-missing'), true);
const noOption = generate({ option: 0 });
assert.equal(noOption.html, '');
assert.match(noOption.alert, /Select exactly one finance option/);

console.log('Financing summary tests passed');
