// ==UserScript==
// @name         !DEV Financing Worksheet Summary
// @namespace    http://tampermonkey.net/
// @version      1.0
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

    // Finds the visible label for a form control: <label for>, wrapping label, or nearby cell text.
    function labelFor(control) {
        if (control.id) {
            const label = document.querySelector(`label[for="${CSS.escape(control.id)}"]`);
            if (label) return clean(label.textContent);
        }
        const wrapping = control.closest('label');
        if (wrapping) return clean(wrapping.textContent);

        const cell = control.closest('td, th');
        if (cell) {
            const own = clean([...cell.childNodes]
                .filter(node => node.nodeType === Node.TEXT_NODE)
                .map(node => node.textContent).join(' '));
            if (own) return own;
            let previous = cell.previousElementSibling;
            while (previous) {
                const text = clean(previous.textContent);
                if (text && !previous.querySelector('input, select, textarea')) return text;
                previous = previous.previousElementSibling;
            }
        }
        return clean(control.getAttribute('aria-label') || control.title || control.name || control.id);
    }

    function controlValue(control) {
        if (control.tagName === 'SELECT') {
            return clean(control.selectedOptions[0]?.textContent);
        }
        if (control.type === 'checkbox' || control.type === 'radio') {
            return control.checked ? clean(control.value) || 'Yes' : '';
        }
        return clean(control.value);
    }

    function collectFields() {
        const fields = [];
        document.querySelectorAll('input, select, textarea').forEach(control => {
            if (['hidden', 'button', 'submit', 'image', 'reset'].includes(control.type)) return;
            const value = controlValue(control);
            if (!value) return;
            fields.push({ label: labelFor(control), name: control.name || control.id || '', value });
        });
        return fields;
    }

    // Returns the first non-empty value whose label or field name matches the pattern.
    function pick(fields, pattern, exclude) {
        const match = fields.find(field =>
            (pattern.test(field.label) || pattern.test(field.name)) &&
            !(exclude && (exclude.test(field.label) || exclude.test(field.name))));
        return match ? match.value : '';
    }

    function money(value) {
        const number = parseFloat(String(value).replace(/[^0-9.\-]/g, ''));
        if (Number.isNaN(number)) return value;
        return '$' + number.toLocaleString('en-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    }

    function buildData(fields) {
        const frequencyText = pick(fields, /frequen|pay\s*period|payment\s*type/i).toLowerCase();
        const termText = pick(fields, /^term\b|term\s*\(?(months)?\)?$|months/i);
        const year = pick(fields, /^(veh(icle)?\s*)?year$/i);
        const make = pick(fields, /^(veh(icle)?\s*)?make$/i);
        const model = pick(fields, /^(veh(icle)?\s*)?model$/i);
        const vehicle = pick(fields, /^vehicle$|description/i, /trade/i) || [year, make, model].filter(Boolean).join(' ');
        const dealType = pick(fields, /deal\s*type|sale\s*type|finance\s*type|purchase\s*type/i).toLowerCase();

        return {
            date: new Date().toLocaleDateString('en-CA', { year: 'numeric', month: 'short', day: 'numeric' }).toUpperCase(),
            salesperson: pick(fields, /sales\s*(person|rep|man)/i),
            manager: pick(fields, /desk|manager/i),
            customer: pick(fields, /customer\s*name|buyer\s*name|^customer$|^name$|buyer/i),
            email: pick(fields, /e-?mail/i),
            fi: pick(fields, /f\s*&\s*i|finance\s*(manager|mgr)/i),
            customerNumber: pick(fields, /customer\s*(#|no|num)|cust\s*(#|no|num)|buyer\s*(#|no)/i),
            stock: pick(fields, /stock/i, /trade/i).replace(/-NEW$/i, ''),
            language: pick(fields, /language/i),
            vehicle: vehicle.toUpperCase(),
            mileage: pick(fields, /^(odometer|mileage|kms?|kilomet)/i, /trade|allowed/i),
            lease: /lease/.test(dealType),
            term: termText.replace(/\D/g, '') ? termText.replace(/[^\d]/g, '') : '',
            kmAllowed: pick(fields, /km\s*allowed|allowed|annual\s*(km|mile)/i),
            payment: money(pick(fields, /^(total\s*)?payment|payment\s*amount|pmt/i, /frequen|type|trade|down/i)),
            frequency: /week/.test(frequencyText) && /bi/.test(frequencyText) ? 'biweekly'
                : /month/.test(frequencyText) ? 'monthly'
                    : /week/.test(frequencyText) ? 'weekly' : '',
            tradeVehicle: pick(fields, /trade.*(vehicle|desc|year|make)/i).toUpperCase() || 'N/A',
            tradeMileage: pick(fields, /trade.*(mile|odo|km)/i) || 'N/A',
            tradeValue: (() => {
                const value = pick(fields, /trade.*(value|allow|acv)/i);
                return value ? money(value) : 'N/A';
            })(),
            lien: pick(fields, /lien|bank|payout/i) || 'N/A',
            deposit: pick(fields, /deposit|down\s*payment/i)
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
<div class="row"><span>Payment:${field(data.payment, 140)}</span><span>${box(data.frequency === 'weekly', 'weekly')}${box(data.frequency === 'biweekly', 'bi-weekly')}${box(data.frequency === 'monthly', 'monthly')} (Incl. Taxes)</span><span>Due on Delivery:${field('', 110)}</span></div>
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
        const fields = collectFields();
        const data = buildData(fields);
        console.log('[Financing Summary] fields found:', fields);
        console.log('[Financing Summary] mapped data:', data);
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
