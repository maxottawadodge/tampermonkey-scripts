// ==UserScript==
// @name         !DEV Financing Worksheet Summary
// @namespace    http://tampermonkey.net/
// @version      1.2
// @updateURL    https://raw.githubusercontent.com/maxottawadodge/tampermonkey-scripts/main/development/!DEV-financing-summary.user.js
// @downloadURL  https://raw.githubusercontent.com/maxottawadodge/tampermonkey-scripts/main/development/!DEV-financing-summary.user.js
// @description  Generate a printable Vehicle Purchase Agreement Summary from the DLS financing worksheet
// @match        https://isw.dlsaccelerator.com/webasp/Sales/financing_worksheet.asp*
// @run-at       document-idle
// @grant        none
// ==/UserScript==

(function () {
    'use strict';

    const buttonId = 'dev-financing-summary-button';
    if (document.getElementById(buttonId)) return;

    const clean = text => (text || '').replace(/\s+/g, ' ').replace(/[:*]+\s*$/, '').trim();

    function cellWithLabel(label) {
        return [...document.querySelectorAll('td')].find(cell =>
            !cell.querySelector('table') && clean(cell.textContent) === label);
    }

    function nextRowText(label) {
        const row = cellWithLabel(label)?.closest('tr')?.nextElementSibling;
        return clean(row?.cells[0]?.textContent);
    }

    function valueAfterLabel(label) {
        return clean(cellWithLabel(label)?.nextElementSibling?.textContent);
    }

    function customerName() {
        const link = document.querySelector('a[href*="customers_view.asp?ID="]');
        if (!link) return '';
        const text = clean([...link.childNodes]
            .filter(node => node.nodeType === Node.TEXT_NODE)
            .map(node => node.textContent).join(' '));
        const name = clean(text.replace(/\s*\(?\d{3}\)?[\s.-]*\d{3}[\s.-]*\d{4}.*$/, ''));
        const parts = name.split(',').map(clean);
        return parts.length === 2 ? `${parts[1]} ${parts[0]}` : name;
    }

    function customerNumber() {
        const text = clean(document.getElementById('custDMS')?.textContent);
        const match = text.match(/^DMS\s*#\s*:?\s*(.+)$/i);
        return clean(match?.[1]);
    }

    function deskingManager() {
        for (const cell of document.querySelectorAll('td.link_yellow')) {
            const match = clean(cell.textContent).match(/^(.+?)\s+-\s+Sales Manager$/i);
            if (match) return clean(match[1]);
        }
        return '';
    }

    function money(value) {
        const number = parseFloat(String(value).replace(/[^0-9.\-]/g, ''));
        if (Number.isNaN(number)) return value;
        return '$' + number.toLocaleString('en-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    }

    function buildData() {
        const selected = [1, 2, 3].filter(index => document.getElementById(`optShow${index}`)?.checked);
        const option = selected.length === 1 ? selected[0] : null;
        const optionValue = prefix => option ? clean(document.getElementById(`${prefix}${option}`)?.value) : '';
        const stockCell = cellWithLabel('Stock #');
        const vehicle = clean(stockCell?.closest('tr')?.previousElementSibling?.cells[0]?.textContent);
        const tradeLink = document.querySelector('a[href*="TradeInformation.asp"]');
        const trade = clean(tradeLink?.closest('tr')?.nextElementSibling?.cells[0]?.textContent);
        const frequencies = { '12': 'monthly', '24': 'semimonthly', '26': 'biweekly', '52': 'weekly' };
        return {
            date: new Date().toLocaleDateString('en-CA', { year: 'numeric', month: 'short', day: 'numeric' }).toUpperCase(),
            salesperson: nextRowText('Sales Rep'),
            manager: deskingManager(),
            customer: customerName(),
            email: '',
            fi: nextRowText('Business Manager'),
            customerNumber: customerNumber(),
            stock: clean(stockCell?.nextElementSibling?.textContent).replace(/-NEW$/i, ''),
            language: '',
            vehicle: vehicle.toUpperCase(),
            mileage: valueAfterLabel('Current KM'),
            lease: false,
            term: optionValue('cmbTerm'),
            kmAllowed: '',
            payment: money(optionValue('txtPay')),
            frequency: frequencies[optionValue('cmbPmtsYear')] || '',
            tradeVehicle: trade.toUpperCase(),
            tradeMileage: '',
            tradeValue: trade ? clean(document.querySelector('[data-bind="textCurrency: trade.tradeAllowance"]')?.textContent) : '',
            lien: '',
            deposit: clean(document.getElementById('tdMultipleDeposit')?.textContent),
            optionSelected: option !== null
        };
    }

    function escapeHtml(text) {
        return String(text ?? '').replace(/[&<>"]/g, char => (
            { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[char]));
    }

    // Underlined, editable field so anything the worksheet doesn't hold can be typed before printing.
    const field = (value, width) =>
        `<span class="f" contenteditable="true" style="min-width:${width}px">${escapeHtml(value)}</span>`;
    const box = (checked, label) =>
        `<span class="cb${checked ? ' on' : ''}" onclick="this.classList.toggle('on')"></span>${label}`;

    function buildHtml(data) {
        const depositValue = parseFloat(String(data.deposit).replace(/[^0-9.]/g, ''));
        const depositPresets = [1000, 2000, 3000];
        const presetMatch = depositPresets.includes(depositValue);
        const otherDeposit = !presetMatch && data.deposit ? money(data.deposit) : '';
        const included = Array.from({ length: 6 }, () => `<div class="line"><span class="f wide" contenteditable="true"></span></div>`).join('');

        return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Vehicle Purchase Agreement Summary</title>
<style>
@page { size: letter; margin: 0.5in; }
body { font-family: "Times New Roman", serif; font-size: 15px; margin: 0; padding: 24px 40px; color: #000; }
.toolbar { position: fixed; top: 8px; right: 8px; font-family: system-ui, sans-serif; }
.toolbar button { font: 12px system-ui; padding: 6px 12px; cursor: pointer; }
h1 { font-size: 24px; text-decoration: underline; margin: 30px 0 34px; }
.row { display: flex; align-items: baseline; gap: 18px; margin: 0 0 18px; flex-wrap: wrap; }
.f { display: inline-block; border-bottom: 1px solid #000; font-family: Arial, sans-serif; font-size: 15px; padding: 0 4px; min-height: 18px; text-transform: uppercase; outline: none; }
.f.wide { width: 100%; }
.line { margin: 0 0 20px 110px; width: 580px; }
.cb { display: inline-block; width: 14px; height: 14px; border: 1px solid #000; margin: 0 4px 0 6px; vertical-align: middle; cursor: pointer; }
.cb.on::after { content: "\\2713"; display: block; font-size: 15px; line-height: 14px; text-align: center; }
.small { font-size: 12px; }
.cut { border-top: 1px dashed #000; margin: 40px 0 14px; }
.sig { flex: 1; border-bottom: 1px solid #000; height: 30px; }
.sigs { display: flex; gap: 50px; margin-top: 50px; }
.collect { display: flex; gap: 10px; align-items: flex-end; margin-top: 30px; }
.collect .f { width: 130px; }
@media print { .toolbar { display: none; } body { padding: 0; } }
</style></head><body>
<div class="toolbar"><button onclick="window.print()">Print / Save PDF</button></div>
<h1>Vehicle Purchase Agreement Summary</h1>
<div class="row"><span>Date:${field(data.date, 120)}</span><span>Salesperson:${field(data.salesperson, 140)}</span><span>Desking Manager:${field(data.manager, 150)}</span></div>
<div class="row"><span>Customer:${field(data.customer, 280)}</span><span>Email Address:${field(data.email, 240)}</span></div>
<div class="row"><span>F&amp;I:${field(data.fi, 90)}</span><span>Customer #:${field(data.customerNumber, 90)}</span><span>Stock #:${field(data.stock, 100)}</span><span>Language:${field(data.language, 110)}</span></div>
<div class="row"><span>Vehicle (year/make/model):${field(data.vehicle, 330)}</span><span>Mileage:${field(data.mileage, 110)}</span></div>
<div class="row"><span>Term:${box(!data.lease && !!data.term, 'Purchase')}${box(data.lease, 'Lease')}${field(data.term, 50)} months</span><span>or ${box(false, 'Cash')}</span><span>Km Allowed:${field(data.kmAllowed, 110)}</span></div>
<div class="row"><span>Payment:${field(data.payment, 140)}</span><span>${box(data.frequency === 'weekly', 'weekly')}${box(data.frequency === 'biweekly', 'bi-weekly')}${box(data.frequency === 'semimonthly', 'semi-monthly')}${box(data.frequency === 'monthly', 'monthly')} (Incl. Taxes)</span><span>Due on Delivery:${field('', 110)}</span></div>
<div class="row"><span>Trade (year/make/model):${field(data.tradeVehicle, 270)}</span><span>Mileage:${field(data.tradeMileage, 160)}</span></div>
<div class="row"><span>Trade Value Accepted:${field(data.tradeValue, 190)}</span><span>Lien/Bank:${field(data.lien, 160)}</span></div>
<p>The Customer acknowledges that lien payouts are subject to verification, and the customer will be responsible for any differences in those payouts. ${field('X', 140)}</p>
<div class="row"><span>Deposit:${box(depositValue === 1000, '$1,000')}${box(depositValue === 2000, '$2,000')}${box(depositValue === 3000, '$3,000')}</span><span>Other:${field(otherDeposit, 110)}</span></div>
<div class="row"><span>Included in Deal:</span></div>
${included}
<div class="row"><span>Plates:${box(false, 'New')}${box(false, 'Transfer')}</span><span>${box(false, 'Ontario')}${box(false, 'Quebec')}</span><span>Other${field('', 110)}</span></div>
<div class="sigs"><div style="flex:1"><div class="sig">X</div><div class="small">Customer Signature</div></div><div style="flex:1"><div class="sig">X</div><div class="small">Sales Manager Signature</div></div></div>
<div class="cut"></div>
<div>Amount to collect:</div>
<div class="collect"><span>${field('', 110)}<div class="small">Licencing</div></span>+<span>${field('', 110)}<div class="small">1st payment</div></span>+<span>${field('', 110)}<div class="small">Other</div></span>-<span>${field('', 110)}<div class="small">Deposit</div></span>=<span>${field('', 110)}<div class="small">Total</div></span></div>
</body></html>`;
    }

    function generate() {
        const data = buildData();
        if (!data.optionSelected) {
            alert('Select exactly one finance option under "Show on Payment Summary" before generating the summary.');
            return;
        }
        const popup = window.open('', '_blank');
        if (!popup) {
            alert('Allow pop-ups for this site to open the summary.');
            return;
        }
        popup.document.open();
        popup.document.write(buildHtml(data));
        popup.document.close();
    }

    const button = document.createElement('button');
    button.id = buttonId;
    button.type = 'button';
    button.textContent = 'SUMMARY';
    button.style.cssText = 'position:fixed;bottom:16px;right:16px;z-index:2147483647;padding:8px 14px;border:0;border-radius:4px;background:#0b6bcb;color:#fff;font:600 11px/1 system-ui,sans-serif;cursor:pointer;box-shadow:0 2px 6px rgba(0,0,0,.3)';
    button.addEventListener('click', generate);
    document.body.appendChild(button);
})();
