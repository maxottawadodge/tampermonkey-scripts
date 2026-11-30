// Version: 1.0.0
load('google-apps-script/library/shared-entry.gs');
load('google-apps-script/library/price-tracker.gs');
load('google-apps-script/library/inventory-scraper.gs');

function assert(condition, message) {
    if (!condition) throw new Error(message);
}

const itemUrl = 'https://www.facebook.com/marketplace/item/1113881164616634/?ref=marketplace_profile&__tn__=!%3AD';
const editUrl = 'https://www.facebook.com/marketplace/edit/?listing_id=1113881164616634';
function richLink(url) {
    return {
        getLinkUrl: () => url,
        copy: () => ({
            setLinkUrl(value) { this.url = value; return this; },
            build() { return richLink(this.url); }
        })
    };
}

let headers = ['Status', 'Listed On', 'Mrkt', 'Stock', 'URL', 'Price'];
let rows = [
    { text: itemUrl },
    { text: 'Marketplace listing', link: richLink(itemUrl) },
    { text: 'Edit', formula: `=HYPERLINK("${itemUrl}", "Edit")` },
    { text: 'Dynamic', formula: '=HYPERLINK(A2, "Dynamic")', link: richLink(itemUrl) },
    { text: `${editUrl}&ref=profile#other` },
    { text: 'Keep', formula: '=A1' },
    { text: 'https://notfacebook.com/marketplace/item/123/' },
    { text: '' }
];
let messages = [];
let writes = [];
const sheet = {
    getSheetId: () => 7,
    getName: () => 'Inventory',
    getLastRow: () => rows.length + 1,
    getLastColumn: () => headers.length,
    getRange(row, column, count = 1, width = 1) {
        if (row === 1) return {
            getDisplayValues: () => [headers, ...Array.from({ length: count - 1 }, () => headers.map(() => ''))]
        };
        assert(column === 3 && width === 1, 'Converter accessed a column other than Mrkt');
        const selected = rows.slice(row - 2, row - 2 + count);
        const cell = rows[row - 2];
        return {
            getDisplayValues: () => selected.map(entry => [entry.text]),
            getRichTextValues: () => selected.map(entry => [entry.link || null]),
            getFormulas: () => selected.map(entry => [entry.formula || '']),
            setValue(value) { writes.push(row); cell.text = value; },
            setFormula(value) { writes.push(row); cell.formula = value; },
            setRichTextValue(value) { writes.push(row); cell.link = value; }
        };
    }
};
const spreadsheet = {
    getId: () => 'tracker',
    getSheets: () => [sheet],
    toast: message => messages.push(message)
};
globalThis.SpreadsheetApp = {
    getActiveSpreadsheet: () => spreadsheet,
    openById: () => spreadsheet
};
const properties = { PRICE_TRACKER_SPREADSHEET_ID: 'tracker', PRICE_TRACKER_SHEET_ID: '7' };
const context = { properties: { getProperty: key => properties[key] || null } };

invoke('convertFacebookLinks', context);
assert(rows[0].text === editUrl, 'Plain URL was not converted or tracking parameters remain');
assert(rows[1].text === 'Marketplace listing' && rows[1].link.getLinkUrl() === editUrl, 'Rich hyperlink or its label was not preserved');
assert(rows[2].formula === `=HYPERLINK("${editUrl}", "Edit")`, 'HYPERLINK formula was not preserved');
assert(rows[3].formula === '=HYPERLINK(A2, "Dynamic")', 'Dynamic formula was overwritten');
assert(rows[4].text === editUrl, 'Existing edit URL was not cleaned');
assert(rows[5].formula === '=A1' && rows[6].text.includes('notfacebook.com'), 'Unrelated cells were changed');
assert(writes.join(',') === '2,3,4,6', 'Unexpected cells were written');
assert(messages[0].includes('Converted 4 Facebook links') && messages[0].includes('1 formula cell(s)'), 'Conversion or skipped formula count was not reported');
assert(convertFacebookMarketplaceUrl_('https://www.facebook.com/marketplace/item/123abc/') !==
    'https://www.facebook.com/marketplace/edit/?listing_id=123', 'Partial listing ID matched');

rows = [{ text: itemUrl }];
writes = [];
invoke('convertFacebookLinks', context);
assert(rows[0].text === editUrl && writes.join(',') === '2', 'Single vehicle row was not converted');
writes = [];
invoke('convertFacebookLinks', context);
assert(writes.length === 0, 'Canonical edit URL was rewritten');

rows = [];
messages = [];
invoke('convertFacebookLinks', context);
assert(messages[0].includes('No vehicle rows'), 'Empty tracker was not handled');
headers = ['Status', 'Listed On', 'Other', 'Stock', 'URL', 'Price'];
let missingHeaderError = '';
try {
    invoke('convertFacebookLinks', context);
} catch (error) {
    missingHeaderError = error.message;
}
assert(missingHeaderError.includes('Mrkt header'), 'Missing Mrkt header was not reported');
print('Facebook link conversion tests passed');
