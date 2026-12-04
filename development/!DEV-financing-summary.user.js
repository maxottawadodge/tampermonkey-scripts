// ==UserScript==
// @name         !DEV Vehicle Purchase Summary
// @namespace    http://tampermonkey.net/
// @version      1.22
// @updateURL    https://raw.githubusercontent.com/maxottawadodge/tampermonkey-scripts/main/development/!DEV-financing-summary.user.js
// @downloadURL  https://raw.githubusercontent.com/maxottawadodge/tampermonkey-scripts/main/development/!DEV-financing-summary.user.js
// @description  Generate a printable Vehicle Purchase Agreement Summary from DLS cash or financing worksheets
// @match        https://isw.dlsaccelerator.com/webasp/Sales/financing_worksheet.asp*
// @match        https://isw.dlsaccelerator.com/webasp/Sales/cash_worksheet.asp*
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
        const name = clean(text.replace(/\s*\(?\d{3}\)?[\s.-]*\d{3}[\s.-]*\d{4}.*$/, '')
            .replace(/\s*\([^)]*\)/g, ''));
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
            const match = clean(cell.textContent).match(/^(.+?)\s+-\s+(?!Business\b)[\w ]*Manager$/i);
            if (match) return clean(match[1]);
        }
        return '';
    }

    function money(value) {
        const number = parseFloat(String(value).replace(/[^0-9.\-]/g, ''));
        if (Number.isNaN(number)) return value;
        return '$' + number.toLocaleString('en-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    }

    function formatMileage(value) {
        const match = clean(value).match(/^([\d,\s]+?)(?:\s*km)?$/i);
        if (!match) return value;
        const number = Number(match[1].replace(/[,\s]/g, ''));
        return Number.isSafeInteger(number) ? number.toLocaleString('en-CA') : value;
    }

    function buildData() {
        const cash = /\/cash_worksheet\.asp$/i.test(window.location.pathname);
        const selected = cash ? [] : [1, 2, 3].filter(index => document.getElementById(`optShow${index}`)?.checked);
        const option = selected.length === 1 ? selected[0] : null;
        const optionValue = prefix => option ? clean(document.getElementById(`${prefix}${option}`)?.value) : '';
        const stockCell = cellWithLabel('Stock #');
        const vehicle = clean(stockCell?.closest('tr')?.previousElementSibling?.cells[0]?.textContent);
        const tradeLink = document.querySelector('a[href*="TradeInformation.asp"]');
        const trade = clean(tradeLink?.closest('tr')?.nextElementSibling?.cells[0]?.textContent);
        const noTrade = /\bno[\s-]*trade\b/i.test(trade);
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
            mileage: formatMileage(valueAfterLabel('Current KM')),
            cash,
            lease: false,
            term: optionValue('cmbTerm'),
            kmAllowed: '',
            payment: money(optionValue('txtPay')),
            frequency: frequencies[optionValue('cmbPmtsYear')] || '',
            tradeVehicle: trade.toUpperCase(),
            tradeMileage: noTrade ? 'N/A' : '',
            tradeValue: noTrade ? 'N/A' : trade ? (cash ? valueAfterLabel('LESS: TRADE ALLOWANCE') :
                clean(document.querySelector('[data-bind="textCurrency: trade.tradeAllowance"]')?.textContent)) : '',
            lien: noTrade ? 'N/A' : '',
            deposit: clean(document.getElementById('tdMultipleDeposit')?.textContent),
            optionSelected: cash || option !== null
        };
    }

    function escapeHtml(text) {
        return String(text ?? '').replace(/[&<>"]/g, char => (
            { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[char]));
    }

    // Underlined, editable field so anything the worksheet doesn't hold can be typed before printing.
    const field = (value, width, attributes = '') =>
        `<span class="f" contenteditable="true" style="min-width:${width}px"${attributes}>${escapeHtml(value)}</span>`;
    const box = (checked, label) =>
        `<span class="cb${checked ? ' on' : ''}" tabindex="0" role="checkbox" aria-label="${label}" aria-checked="${checked}" data-choice="${label}"></span>${label}`;
    const suggestField = (value, type, label, width, attributes = '') =>
        `<span class="suggest-field" style="min-width:${width}px"><input class="f suggest-input" data-suggest="${type}" aria-label="${label}" autocomplete="off" value="${escapeHtml(value)}"${attributes}><span class="suggest-size" aria-hidden="true"></span><span class="suggestion" aria-hidden="true" hidden><span class="suggestion-typed"></span><span class="suggestion-rest"></span><span class="suggestion-tip">ENTER</span></span><span class="suggestion-list" aria-hidden="true" hidden></span></span>`;

    function setupSuggestions(doc, data = {}) {
        const sorted = list => [...list].sort((a, b) => a.localeCompare(b));
        const includedSuggestions = [
            'UNDERCOAT', 'WINTER TIRES', 'ALL SEASON TIRES', 'STEEL RIMS',
            'RIMS', 'SOFT TOP', 'SIDE STEPS', 'TONNEAU COVER', 'TONNEAU COVER (ROLL-UP)',
            'TONNEAU COVER (SOFT TRI-FOLD)', 'TONNEAU COVER (HARD TRI-FOLD)',
            'TONNEAU COVER (RETRACTABLE)', 'LINE-X', 'HEATED SEATS', 'CLEAN, FULL TANK',
            'SOUND SYSTEM', 'STEREO HEADUNIT (CARPLAY/ANDROID AUTO)', 'GRAVEL GUARD', 'KROWN',
            'CLEAN, SAFETY, FULL TANK'
        ];
        const year = Number(String(data.vehicle || '').match(/^\d{4}\b/)?.[0]);
        const currentYear = new Date().getFullYear();
        const firstDefault = year === currentYear || year === currentYear + 1 ?
            'CLEAN, FULL TANK' : 'CLEAN, SAFETY, FULL TANK';
        // The default first choice stays on top, and everything else is alphabetical.
        const suggestions = {
            manager: sorted(['Josianne Chevrier', 'Michael Gervais']),
            fi: sorted(['Joe Conte', 'Allan Garner']),
            province: sorted([
                'Alberta', 'British Columbia', 'Manitoba', 'New Brunswick',
                'Newfoundland and Labrador', 'Nova Scotia', 'Prince Edward Island',
                'Saskatchewan', 'Northwest Territories', 'Nunavut', 'Yukon'
            ]),
            includedFirst: [firstDefault, ...sorted(includedSuggestions.filter(item => item !== firstDefault))],
            includedNext: sorted(includedSuggestions)
        };
        const isIncluded = input => input.dataset.suggest.startsWith('included');
        // Matches anywhere in the text; those starting with the typed text come first.
        function candidates(input) {
            const value = input.value;
            if (doc.activeElement !== input || (input.dataset.suggest !== 'includedFirst' && !value)) return [];
            if (input.selectionStart !== value.length || input.selectionEnd !== value.length) return [];
            const typed = value.toLowerCase();
            const matches = suggestions[input.dataset.suggest].filter(candidate =>
                candidate.length > value.length && candidate.toLowerCase().includes(typed));
            const starts = match => match.toLowerCase().startsWith(typed);
            return [...matches.filter(starts), ...matches.filter(match => !starts(match))];
        }
        function completion(input) {
            const matches = candidates(input);
            return matches[Number(input.dataset.pick) || 0] || matches[0] || '';
        }
        function update(input) {
            const wrapper = input.closest('.suggest-field');
            const matches = candidates(input);
            const candidate = matches[Number(input.dataset.pick) || 0] || matches[0] || '';
            const inline = candidate.toLowerCase().startsWith(input.value.toLowerCase());
            wrapper.querySelector('.suggest-size').textContent = (inline && candidate) || input.value || ' ';
            wrapper.querySelector('.suggestion-typed').textContent = input.value;
            wrapper.querySelector('.suggestion-rest').textContent = inline ? candidate.slice(input.value.length) : '';
            wrapper.querySelector('.suggestion').hidden = !candidate || !inline;
            const list = wrapper.querySelector('.suggestion-list');
            if (list) {
                // A match that doesn't start with the typed text can't be shown inline, so it stays highlighted in the list.
                const shown = inline ? matches.filter(match => match !== candidate) : matches;
                list.innerHTML = shown.map(match =>
                    `<span class="suggestion-item${match === candidate ? ' active' : ''}" data-value="${escapeHtml(match)}">${escapeHtml(match)}</span>`).join('');
                list.hidden = !shown.length;
            }
        }
        function resetPick(input) {
            if (input.dataset.pick) input.dataset.pick = '0';
        }
        const navigationSelector = '.sheet [contenteditable="true"], .sheet input[data-suggest], .sheet .cb[role="checkbox"]';
        const fieldValue = element => clean(element?.matches?.('input') ? element.value : element?.textContent);
        function requiredTargets(element) {
            const targets = [];
            for (let node = element; node; node = node.parentElement) {
                if (node.matches?.('[data-required]')) targets.push(node);
            }
            return targets;
        }
        function updateRequired(target) {
            const type = target.getAttribute('data-required');
            const applicable = !target.hasAttribute('data-finance-required') ||
                !!doc.querySelector('[data-group="finance"] [data-choice="Purchase"].on, [data-group="finance"] [data-choice="Lease"].on');
            let filled;
            if (type === 'group') {
                filled = !!target.querySelector('.cb.on') || !!fieldValue(target.querySelector('[data-choice-other]'));
            } else if (type === 'included') {
                filled = [...target.querySelectorAll('input[data-suggest^="included"]')].some(fieldValue);
            } else {
                filled = !!fieldValue(target.matches('.f') ? target : target.querySelector('.f'));
            }
            const missing = applicable && !filled;
            target.classList.toggle('required-missing', missing);
            target.setAttribute('aria-invalid', String(missing));
            if (type === 'field') {
                const control = target.matches('.f') ? target : target.querySelector('.f');
                control?.setAttribute('aria-invalid', String(missing));
            }
        }
        function refreshVisited(element) {
            requiredTargets(element).filter(target => target.hasAttribute('data-required-visited')).forEach(updateRequired);
        }
        function markPassed(element) {
            requiredTargets(element).forEach(target => {
                if (target.contains(doc.activeElement)) return;
                target.setAttribute('data-required-visited', '');
                updateRequired(target);
            });
        }
        function emptyField(element) {
            if (element.hasAttribute('data-skip-tab') || element.closest('[data-skip-tab-group]')) return false;
            if (element.closest('[data-skip-on-cash]') &&
                doc.querySelector('[data-group="finance"] [data-choice="Cash"].on')) return false;
            if (element.hasAttribute('data-lease-only') &&
                !doc.querySelector('[data-group="finance"] [data-choice="Lease"].on')) return false;
            const group = element.closest('.choice-group');
            if (element.matches('.cb')) {
                return !group?.querySelector('.cb.on') &&
                    !fieldValue(group?.querySelector('[data-choice-other]'));
            }
            if (element.hasAttribute('data-choice-other') && group?.querySelector('.cb.on')) return false;
            return !fieldValue(element);
        }
        function addLineBeforeFixed(fixed) {
            fixed.insertAdjacentHTML('beforebegin', newLineHtml());
            fixed.previousElementSibling.querySelector('input').focus();
        }
        function focusNextEmpty(current, backwards = false) {
            const fields = [...doc.querySelectorAll(navigationSelector)];
            const toolbar = current?.matches?.('.toolbar button');
            // Shift+Tab from the Print button returns to Included in Deal with a fresh line.
            const fixed = toolbar && backwards ? doc.querySelector('.nothing-else') : null;
            if (fixed) {
                addLineBeforeFixed(fixed);
                return true;
            }
            const start = toolbar ? (backwards ? fields.length : -1) : fields.indexOf(current);
            if (!toolbar && start < 0) return false;
            const step = backwards ? -1 : 1;
            for (let index = start + step; index >= 0 && index < fields.length; index += step) {
                if (emptyField(fields[index])) {
                    fields[index].focus();
                    return true;
                }
            }
            if (toolbar) return false;
            const button = doc.querySelector('.toolbar button');
            if (!button) return false;
            button.focus();
            return true;
        }
        function moveNext(current, backwards = false) {
            const moved = focusNextEmpty(current, backwards);
            if (moved) markPassed(current);
            return moved;
        }
        const inputForEvent = event => event.target?.matches?.('input[data-suggest]') ? event.target : null;
        for (const eventName of ['input', 'focusin', 'click', 'keyup']) {
            doc.addEventListener(eventName, event => {
                const input = inputForEvent(event);
                if (input && eventName === 'input') resetPick(input);
                if (input) update(input);
                if (eventName === 'input') refreshVisited(event.target);
            });
        }
        doc.addEventListener('focusout', event => {
            const input = inputForEvent(event);
            if (input) {
                const wrapper = input.closest('.suggest-field');
                wrapper.querySelector('.suggestion').hidden = true;
                const list = wrapper.querySelector('.suggestion-list');
                if (list) list.hidden = true;
                resetPick(input);
                // Extra lines left empty are removed; the first line always stays.
                if (input.dataset.suggest === 'includedNext' && !input.value.trim()) {
                    input.closest('.line')?.remove?.();
                    return;
                }
                wrapper.querySelector('.suggest-size').textContent = input.value || ' ';
            }
        });
        const newLineHtml = () => `<div class="line">${suggestField('', 'includedNext', 'Included in Deal', 500)}</div>`;
        function commit(input) {
            if (!isIncluded(input) || !input.value.trim()) {
                moveNext(input);
                return;
            }
            const line = input.closest('.line');
            line.insertAdjacentHTML('afterend', newLineHtml());
            line.nextElementSibling.querySelector('input').focus();
            markPassed(input);
        }
        doc.addEventListener('keydown', event => {
            if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && inputForEvent(event)) {
                const input = inputForEvent(event);
                const count = candidates(input).length;
                if (count > 1) {
                    const step = event.key === 'ArrowDown' ? 1 : -1;
                    input.dataset.pick = String(((Number(input.dataset.pick) || 0) + step + count) % count);
                    event.preventDefault();
                    update(input);
                }
                return;
            }
            if (event.key === 'Tab' && moveNext(event.target, event.shiftKey)) {
                event.preventDefault();
                return;
            }
            if (event.target?.matches?.('.cb[role="checkbox"]') &&
                (event.key === 'Enter' || event.key === ' ')) {
                event.preventDefault();
                event.target.click();
                moveNext(event.target);
                return;
            }
            if (event.key !== 'Enter') return;
            const input = inputForEvent(event);
            if (!input) {
                if (event.target?.matches?.('.sheet [contenteditable="true"]')) {
                    event.preventDefault();
                    moveNext(event.target);
                }
                return;
            }
            const candidate = completion(input);
            if (candidate) {
                input.value = candidate;
                input.setSelectionRange(candidate.length, candidate.length);
                update(input);
            }
            event.preventDefault();
            commit(input);
        });
        doc.addEventListener('mousedown', event => {
            const item = event.target?.closest?.('.suggestion-item');
            const input = item?.closest('.suggest-field')?.querySelector('input[data-suggest]');
            if (!input) return;
            event.preventDefault();
            input.value = item.dataset.value;
            input.setSelectionRange(input.value.length, input.value.length);
            update(input);
            commit(input);
        });
        doc.addEventListener('click', event => {
            const fixed = event.target?.matches?.('.nothing-else') ? event.target : null;
            if (fixed) {
                addLineBeforeFixed(fixed);
                return;
            }
            const checkbox = event.target?.matches?.('.cb[role="checkbox"]') ? event.target : null;
            if (!checkbox) return;
            const checked = !checkbox.classList.contains('on');
            if (checked) {
                checkbox.closest('.choice-group')?.querySelectorAll('.cb.on').forEach(other => {
                    other.classList.remove('on');
                    other.setAttribute('aria-checked', 'false');
                });
            }
            checkbox.classList.toggle('on', checked);
            checkbox.setAttribute('aria-checked', String(checked));
            doc.querySelector('[data-lease-section]').hidden =
                !doc.querySelector('[data-group="finance"] [data-choice="Lease"].on');
            refreshVisited(checkbox);
            doc.querySelectorAll('[data-finance-required][data-required-visited]').forEach(updateRequired);
        });
        doc.querySelectorAll('input[data-suggest]').forEach(update);
        focusNextEmpty(doc.querySelector('.toolbar button'));
    }

    function buildHtml(data) {
        const depositValue = parseFloat(String(data.deposit).replace(/[^0-9.]/g, ''));
        const depositPresets = [1000, 2000, 3000];
        const presetMatch = depositPresets.includes(depositValue);
        const otherDeposit = !presetMatch && depositValue !== 0 && data.deposit ? money(data.deposit) : '';
        const included = `<div class="line">${suggestField('', 'includedFirst', 'Included in Deal', 500)}</div>`;

        return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Vehicle Purchase Agreement Summary</title>
<style>
@page { size: letter; margin: 0; }
* { box-sizing: border-box; }
body { font-family: "Times New Roman", serif; font-size: 13px; line-height: 1.35; margin: 0; color: #000; background: #e8e8e8; }
.toolbar { width: 8.5in; max-width: 100%; margin: 8px auto; text-align: right; font-family: system-ui, sans-serif; }
.toolbar button { font: 12px system-ui; padding: 6px 12px; cursor: pointer; }
.toolbar button:focus { background: #2e9d3f; color: #fff; border: 1px solid #1b6e28; outline: 3px solid #2e9d3f; outline-offset: 2px; }
.sheet { width: 8.5in; min-height: 11in; margin: 0 auto; padding: 0.4in; background: #fff; }
.heading { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 16px; }
.logo { width: 240px; height: auto; }
h1 { font-size: 21px; text-decoration: underline; margin: 0; }
.row { display: flex; align-items: baseline; gap: 10px; margin: 0 0 13px; flex-wrap: wrap; }
.row > span { max-width: 100%; }
.f { display: inline-block; max-width: 100%; overflow-wrap: anywhere; border-bottom: 1px solid #000; font-family: Arial, sans-serif; font-size: 13px; padding: 0 4px; min-height: 19px; text-transform: uppercase; outline: none; }
.line { margin: 0 0 15px 100px; width: calc(100% - 100px); }
.suggest-field { display: inline-grid; grid-template-columns: minmax(0, 1fr); position: relative; max-width: 100%; vertical-align: baseline; }
.suggest-input, .suggest-size { grid-area: 1 / 1; font: 13px/19px Arial, sans-serif; padding: 0 4px; text-transform: uppercase; }
.suggest-size { visibility: hidden; white-space: pre; }
.suggest-input { display: block; width: 100%; min-width: 0; height: 19px; border: 0; border-bottom: 1px solid #000; border-radius: 0; background: transparent; color: #000; }
.suggestion { position: absolute; top: 0; left: 4px; pointer-events: none; font: 13px/19px Arial, sans-serif; text-transform: uppercase; white-space: pre; }
.suggestion-typed { visibility: hidden; }
.suggestion-rest { color: #999; }
.suggestion-tip { display: none; position: absolute; right: 0; bottom: 100%; border: 1px solid #aaa; border-radius: 3px; padding: 0 3px; background: #fff; color: #555; font: 600 9px/14px system-ui, sans-serif; }
.suggest-field:focus-within .suggestion-tip { display: block; }
[data-required="included"] .nothing-else { cursor: pointer; }
.nothing-else { border-bottom: 1px solid #000; padding: 0 4px; font: 13px/19px Arial, sans-serif; }
.suggestion-list { position: absolute; top: 100%; left: 0; z-index: 5; min-width: 100%; background: #fff; border: 1px solid #bbb; box-shadow: 0 2px 6px rgba(0,0,0,.2); font: 13px/19px Arial, sans-serif; text-transform: uppercase; white-space: nowrap; }
.suggestion-list[hidden] { display: none; }
.suggestion-item { display: block; padding: 0 6px; color: #555; cursor: pointer; }
.suggestion-item:hover, .suggestion-item.active { background: #e6f0fa; }
.line .suggest-field { display: grid; width: 100%; }
.choice-group { display: inline-block; background: #f5f5f5; border-radius: 3px; padding: 2px 4px; print-color-adjust: exact; -webkit-print-color-adjust: exact; }
.f:focus-visible, .cb:focus-visible { outline: 1px solid #0064bd; }
.cb { display: inline-block; width: 13px; height: 13px; border: 1px solid #000; margin: 0 3px 0 5px; vertical-align: middle; cursor: pointer; }
.cb.on::after { content: "\\2713"; display: block; font-size: 13px; line-height: 12px; text-align: center; }
.required-missing, .required-missing .f, .required-missing .cb { color: #b00020; border-color: #b00020; }
.small { font-size: 11px; }
.cut { border-top: 1px dashed #000; margin: 22px 0 10px; }
.sig { flex: 1; border-bottom: 1px solid #000; height: 25px; }
.sigs { display: flex; gap: 50px; margin-top: 24px; }
.collect { display: flex; gap: 8px; align-items: flex-end; margin-top: 14px; }
.collect .f { width: 100%; }
.collect > span { flex: 1; min-width: 0; }
p { margin: 10px 0; }
@media print { .toolbar, .suggestion, .suggestion-list { display: none; } body { background: #fff; } .sheet { margin: 0; } .required-missing, .required-missing .f, .required-missing .cb { color: #000; border-color: #000; } }
</style></head><body>
<div class="toolbar"><button onclick="window.print()">Print / Save PDF</button></div>
<main class="sheet">
<div class="heading"><h1>Vehicle Purchase Agreement Summary</h1><img class="logo" src="data:image/jpeg;base64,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" alt="Ottawa St-Laurent Jeep RAM Chrysler Dodge"></div>
<div class="row"><span data-required="field">Date:${field(data.date, 90)}</span><span data-required="field">Salesperson:${field(data.salesperson, 110)}</span><span data-required="field">Desking Manager:${suggestField(data.manager, 'manager', 'Desking Manager', 135)}</span></div>
<div class="row"><span data-required="field">Customer:${field(data.customer, 215)}</span><span>Email Address:${field(data.email, 200)}</span></div>
<div class="row"><span data-required="field">F&amp;I:${suggestField(data.fi, 'fi', 'F&I', 110)}</span><span>Customer #:${field(data.customerNumber, 80)}</span><span data-required="field">Stock #:${field(data.stock, 80)}</span><span>Language:${field(data.language, 75, ' data-skip-tab')}</span></div>
<div class="row"><span data-required="field">Vehicle (year/make/model):${field(data.vehicle, 270)}</span><span data-required="field">Mileage:${field(data.mileage, 85)} KM</span></div>
<div class="row"><span class="choice-group" data-group="finance" data-required="group">Term:${box(!data.cash && !data.lease && !!data.term, 'Purchase')}${box(data.lease, 'Lease')}${field(data.term, 40, ' data-skip-on-cash data-required="field" data-finance-required')} months or ${box(data.cash, 'Cash')}</span><span data-lease-section${data.lease ? '' : ' hidden'}>Km Allowed:${field(data.kmAllowed, 90, ' data-lease-only')}</span></div>
<div class="row"><span data-required="field" data-finance-required>Payment:${field(data.payment, 95, ' data-skip-on-cash')}</span><span><span class="choice-group" data-group="frequency" data-skip-on-cash>${box(data.frequency === 'weekly', 'weekly')}${box(data.frequency === 'biweekly', 'bi-weekly')}${box(data.frequency === 'semimonthly', 'semi-monthly')}${box(data.frequency === 'monthly', 'monthly')}</span> (Incl. Taxes)</span><span>Due on Delivery:${field('', 80)}</span></div>
<div class="row"><span>Trade (year/make/model):${field(data.tradeVehicle, 240)}</span><span>Mileage:${field(data.tradeMileage, 90)} KM</span></div>
<div class="row"><span>Trade Value Accepted:${field(data.tradeValue, 160)}</span><span>Lien/Bank:${field(data.lien, 140)}</span></div>
<p>The Customer acknowledges that lien payouts are subject to verification, and the customer will be responsible for any differences in those payouts. ${field('X', 120)}</p>
<div class="row"><span class="choice-group" data-group="deposit" data-required="group">Deposit:${box(depositValue === 1000, '$1,000')}${box(depositValue === 2000, '$2,000')}${box(depositValue === 3000, '$3,000')} Other:${field(otherDeposit, 90, ' data-choice-other')}</span></div>
<div data-required="included">
<div class="row"><span>Included in Deal:</span></div>
${included}
<div class="line nothing-else">NOTHING ELSE</div>
</div>
<div data-skip-tab-group>
<div class="row plates-row"><span class="choice-group" data-group="plates" data-required="group">Plates:${box(false, 'New')}${box(false, 'Transfer')}</span><span class="choice-group" data-group="province" data-required="group">${box(false, 'Ontario')}${box(false, 'Quebec')} Other${suggestField('', 'province', 'Other province or territory', 90, ' data-choice-other')}</span></div>
<div class="sigs"><div style="flex:1"><div class="sig">X</div><div class="small">Customer Signature</div></div><div style="flex:1"><div class="sig">X</div><div class="small">Sales Manager Signature</div></div></div>
<div class="cut"></div>
<div>Amount to collect:</div>
<div class="collect"><span>${field('', 90)}<div class="small">Licencing</div></span>+<span>${field('', 90)}<div class="small">1st payment</div></span>+<span>${field('', 90)}<div class="small">Other</div></span>-<span>${field('', 90)}<div class="small">Deposit</div></span>=<span>${field('', 90)}<div class="small">Total</div></span></div>
</div>
</main>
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
        popup.focus();
        setupSuggestions(popup.document, data);
    }

    const button = document.createElement('button');
    button.id = buttonId;
    button.type = 'button';
    button.textContent = 'SUMMARY';
    button.style.cssText = 'position:fixed;bottom:16px;right:16px;z-index:2147483647;padding:8px 14px;border:0;border-radius:4px;background:#0b6bcb;color:#fff;font:600 11px/1 system-ui,sans-serif;cursor:pointer;box-shadow:0 2px 6px rgba(0,0,0,.3)';
    button.addEventListener('click', generate);
    document.body.appendChild(button);
})();
