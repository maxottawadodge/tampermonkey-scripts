// ==UserScript==
// @name         !DEV global phone links
// @namespace    http://tampermonkey.net/
// @version      1.16
// @updateURL   https://raw.githubusercontent.com/maxottawadodge/tampermonkey-scripts/main/development/!DEV-global-phone-links.user.js
// @downloadURL https://raw.githubusercontent.com/maxottawadodge/tampermonkey-scripts/main/development/!DEV-global-phone-links.user.js
// @description  Add click-to-call links and inline VIN actions
// @match        *://*/*
// @exclude      *://dealersocket.com/*
// @exclude      *://*.dealersocket.com/*
// @exclude      *://app.demandhub.co/*
// @run-at       document-start
// @grant        none
// ==/UserScript==

(function() {
    'use strict';

    const phonePattern =
        /(^|[^A-Za-z0-9])(\+?(?:\d{1,3}[ .-]?)?(?:\(\d{2,4}\)|\d{2,4})[ .-]?\d{3,4}[ .-]?\d{4}|\d{3}[.-]\d{4}|\d{10,11}|\+\d{7,15})(?![A-Za-z0-9])/g;
    const skippedElements =
        'a, button, input, select, textarea, script, style, noscript, option, iframe, [contenteditable]:not([contenteditable="false"]), [role="textbox"]';
    const processedTextNodes = new WeakSet();
    const buttonColors = {
        blue: '#2d6cdf', call: '#2e9e4f', copy: '#f2c200', sticker: '#d33a3a',
        decode: '#777', compare: '#7b3fc4'
    };
    const makeButtonStyle = (color = buttonColors.blue) =>
        `display:inline-flex;align-items:center;justify-content:center;text-align:center;padding:3px;border:0;border-radius:3px;background:${color};` +
        `color:${color === buttonColors.copy ? '#222' : '#fff'};font:normal 9px Verdana,sans-serif;` +
        'line-height:1;text-transform:uppercase;text-decoration:none;vertical-align:middle;' +
        'cursor:pointer;white-space:nowrap;';
    const buttonStyle = makeButtonStyle();
    const iconPaths = {
        call: ['M6.62 10.79a15.05 15.05 0 0 0 6.59 6.59l2.2-2.2a1 1 0 0 1 1.01-.24c1.12.37 2.33.56 3.58.56a1 1 0 0 1 1 1V20a1 1 0 0 1-1 1C10.61 21 3 13.39 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.46.56 3.58a1 1 0 0 1-.25 1.01z', true],
        copy: ['M8 8V4h12v12h-4M4 8h12v12H4z', false]
    };
    function createIcon(kind) {
        const [path, filled] = iconPaths[kind];
        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        svg.setAttribute('viewBox', '0 0 24 24');
        svg.setAttribute('width', '11');
        svg.setAttribute('height', '11');
        svg.setAttribute('fill', filled ? 'currentColor' : 'none');
        if (!filled) {
            svg.setAttribute('stroke', 'currentColor');
            svg.setAttribute('stroke-width', '2.5');
            svg.setAttribute('stroke-linecap', 'round');
            svg.setAttribute('stroke-linejoin', 'round');
        }
        svg.setAttribute('aria-hidden', 'true');
        const shape = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        shape.setAttribute('d', path);
        svg.appendChild(shape);
        return svg;
    }
    const vinPattern = /\b[A-HJ-NPR-Z0-9]{17}\b/g;
    const cdjrWmis = new Set([
        '1C3', '1C4', '1C6', '2C3', '2C4', '2C7', '3C3', '3C4', '3C6',
        'ZAC', 'ZFA'
    ]);
    const vinBlockTags = new Set([
        'ADDRESS', 'ARTICLE', 'BLOCKQUOTE', 'DD', 'DIV', 'DL', 'DT', 'FIELDSET',
        'FIGCAPTION', 'FIGURE', 'FOOTER', 'FORM', 'H1', 'H2', 'H3', 'H4', 'H5',
        'H6', 'HEADER', 'LI', 'MAIN', 'P', 'SECTION', 'TD', 'TH', 'TR'
    ]);

    function getVinBlock(element) {
        while (element && element !== document.body &&
            !vinBlockTags.has(element.tagName)) {
            element = element.parentElement;
        }
        return element || document.body;
    }

    function getVinBlockTextNodes(block) {
        const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT, {
            acceptNode(textNode) {
                const parent = textNode.parentElement;
                return parent && !isSkipped(parent) && getVinBlock(parent) === block
                    ? NodeFilter.FILTER_ACCEPT
                    : NodeFilter.FILTER_REJECT;
            }
        });
        const textNodes = [];
        let textNode;
        while ((textNode = walker.nextNode())) textNodes.push(textNode);
        return textNodes;
    }

    function isSkipped(element) {
        return element.isContentEditable || Boolean(element.closest(skippedElements));
    }

    function createPhoneLink(phone) {
        const link = document.createElement('a');
        const digits = phone.replace(/\D/g, '');
        link.href = `tel:${phone.startsWith('+') ? '+' : ''}${digits}`;
        link.title = `Call ${phone}`;
        link.setAttribute('aria-label', `Call ${phone}`);
        link.dataset.globalPhoneLink = 'true';
        link.appendChild(createIcon('call'));
        link.style.cssText = `${makeButtonStyle(buttonColors.call)}margin-left:4px;`;
        return link;
    }

    function createDemandHubIcon() {
        const ns = 'http://www.w3.org/2000/svg';
        const svg = document.createElementNS(ns, 'svg');
        svg.setAttribute('viewBox', '0 0 24 24');
        svg.setAttribute('width', '15');
        svg.setAttribute('height', '15');
        svg.setAttribute('aria-hidden', 'true');
        const bubble = document.createElementNS(ns, 'path');
        bubble.setAttribute('d', 'M4 2h16a3 3 0 0 1 3 3v10a3 3 0 0 1-3 3h-8l-5 4v-4H4a3 3 0 0 1-3-3V5a3 3 0 0 1 3-3z');
        bubble.setAttribute('fill', '#fff');
        const letters = document.createElementNS(ns, 'path');
        letters.setAttribute('d', 'M5 6v7h2.3a3.5 3.5 0 0 0 0-7zM13 6v7M19 6v7M13 9.5h6');
        letters.setAttribute('fill', 'none');
        letters.setAttribute('stroke', buttonColors.blue);
        letters.setAttribute('stroke-width', '1.7');
        letters.setAttribute('stroke-linejoin', 'round');
        svg.append(bubble, letters);
        return svg;
    }

    function createDemandHubLink(phone) {
        const link = document.createElement('a');
        link.dataset.globalDhubLink = 'true';
        link.href = 'https://app.demandhub.co/inbox?dhsearch=' + encodeURIComponent(phone);
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.title = 'Search in DemandHub';
        link.setAttribute('aria-label', 'Search in DemandHub');
        link.appendChild(createDemandHubIcon());
        link.style.cssText = `${buttonStyle}margin-left:4px;`;
        return link;
    }

    function createVinLink(vin, sticker = false) {
        const link = document.createElement('a');
        if (sticker) {
            link.href =
                `https://www.chrysler.com/hostd/windowsticker/getWindowStickerPdf.do?vin=${vin}`;
            link.textContent = 'Sticker';
            link.title = `Open window sticker for ${vin}`;
            link.dataset.globalVinLink = 'true';
        } else {
            const filter = [{
                tsearch: [{
                    n: 'fieldsearch',
                    v: vin.toLowerCase(),
                    s: 1
                }]
            }];
            link.href =
                'https://www.ottawachryslerjeepdodge.com/inventory.html?filterid=' +
                'a9b123q0-10x0-0-0+' + btoa(JSON.stringify(filter));
            link.setAttribute('aria-label', `Search inventory for VIN ${vin}`);
            link.title = `Search inventory for VIN ${vin}`;
            link.dataset.globalVinSearch = 'true';

            link.textContent = 'SITE';
        }

        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.style.cssText =
            `${makeButtonStyle(sticker ? buttonColors.sticker : buttonColors.blue)}margin-left:4px;`;
        return link;
    }

    function createVinCopyButton(vin) {
        const button = document.createElement('button');
        button.type = 'button';
        button.title = 'Copy VIN';
        button.setAttribute('aria-label', 'Copy VIN');
        button.dataset.globalVinCopy = 'true';
        button.dataset.copyValue = vin;
        button.appendChild(createIcon('copy'));
        button.style.cssText = `${makeButtonStyle(buttonColors.copy)}margin-left:4px;`;

        button.addEventListener('click', async event => {
            event.preventDefault();
            event.stopPropagation();
            try {
                const clipboard = navigator.clipboard;
                if (clipboard?.writeText) {
                    try {
                        await clipboard.writeText(vin);
                    } catch (error) {
                        console.debug('Global VIN: clipboard API unavailable; using copy fallback', error);
                        copyVinWithCommand(vin);
                    }
                } else {
                    copyVinWithCommand(vin);
                }
                button.textContent = '✓';
                button.title = 'Copied VIN';
                setTimeout(() => {
                    if (button.isConnected) {
                        button.replaceChildren(createIcon('copy'));
                        button.title = 'Copy VIN';
                    }
                }, 1000);
            } catch (error) {
                console.error('Could not copy VIN', error);
                alert('Could not copy VIN.');
            }
        });
        return button;
    }

    function copyVinWithCommand(vin) {
        const textarea = document.createElement('textarea');
        textarea.value = vin;
        textarea.setAttribute('readonly', '');
        textarea.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0;';
        document.body.appendChild(textarea);
        let copied;
        try {
            textarea.select();
            copied = document.execCommand('copy');
        } finally {
            textarea.remove();
        }
        if (!copied) throw new Error('Browser copy command failed');
    }

    function getFollowingVinControls(textNode) {
        const controls = [];
        let next = textNode.nextSibling;
        while (next && next.nodeType === Node.ELEMENT_NODE &&
            (next.dataset.globalVinLink === 'true' ||
                next.dataset.globalVinSearch === 'true' ||
                next.dataset.globalVinCopy === 'true' ||
                next.dataset.globalVinComps === 'true')) {
            controls.push(next);
            next = next.nextSibling;
        }
        return controls;
    }

    function createVinComparablesButton(vin) {
        const button = document.createElement('button');
        button.type = 'button';
        button.dataset.globalVinComps = 'true';
        button.dataset.vin = vin;
        button.textContent = 'Compare';
        button.title = `Find comparable listings for ${vin}`;
        button.style.cssText = `${makeButtonStyle(buttonColors.compare)}margin-left:4px;`;
        button.addEventListener('click', event => {
            event.preventDefault();
            event.stopPropagation();
            let mileage = '';
            if (button.dataset.globalCardComps === 'true') {
                mileage = getDealershipMileage(button.closest('.carBoxOuter'));
            } else if (button.dataset.globalDetailComps === 'true') {
                const mileageElement = [...document.querySelectorAll('.s-km')]
                    .find(element => !element.closest('.carBoxOuter'));
                mileage = parseMileage(mileageElement?.textContent);
            }
            showVinComparables(button.dataset.vin, mileage);
        });
        return button;
    }

    function parseMileage(text) {
        const match = String(text || '').trim().match(/^([\d,\s]+)\s*KM\b/i);
        return match ? match[1].replace(/\D/g, '') : '';
    }

    function getDealershipMileage(card) {
        return parseMileage(card?.querySelector('.s-km')?.textContent);
    }

    async function showVinComparables(vin, mileage = '') {
        const popup = window.open('', '_blank');
        if (!popup) {
            alert('Could not open comparables. Allow pop-ups and try again.');
            return;
        }
        popup.document.title = 'Vehicle comparables';
        popup.document.body.textContent = `Decoding VIN ${vin} with NHTSA...`;
        try {
            const response = await fetch(
                `https://vpic.nhtsa.dot.gov/api/vehicles/DecodeVin/${encodeURIComponent(vin)}?format=json`
            );
            if (!response.ok) throw new Error(`VIN decoder returned HTTP ${response.status}.`);
            const result = await response.json();
            if (!Array.isArray(result.Results)) throw new Error('Invalid VIN decoder response.');
            const field = name => result.Results.find(row => row.Variable === name)?.Value || '';
            const doc = popup.document;
            const form = doc.createElement('form');
            form.style.cssText = 'font:14px Arial,sans-serif;max-width:500px;display:grid;gap:8px;';
            const heading = doc.createElement('h2');
            heading.textContent = `AutoTrader comparables: ${vin}`;
            form.appendChild(heading);
            const warning = doc.createElement('p');
            warning.textContent =
                'Confirm decoded details. Trim and drivetrain must be selected on AutoTrader.';
            form.appendChild(warning);
            const inputs = {};
            for (const [key, label, value, type] of [
                ['make', 'AutoTrader make', field('Make'), 'text'],
                ['model', 'AutoTrader model', field('Model'), 'text'],
                ['year', 'Vehicle year', field('Model Year'), 'number'],
                ['yearRange', 'Year +/-', '2', 'range'],
                ['mileage', 'Vehicle kilometres (optional)', mileage, 'number'],
                ['kmRange', 'Kilometres +/-', '25000', 'range'],
                ['distance', 'Distance from Ottawa (km)', '250', 'number']
            ]) {
                const wrapper = doc.createElement('label');
                wrapper.textContent = `${label}: `;
                const input = doc.createElement('input');
                input.type = type;
                if (type === 'range') {
                    input.min = '0';
                    input.max = key === 'yearRange' ? '10' : '300000';
                    input.step = key === 'yearRange' ? '1' : '5000';
                }
                input.value = value;
                input.required = ['make', 'model', 'year', 'distance'].includes(key);
                if (type === 'number') {
                    input.min = key === 'year' ? '1900' : '0';
                    input.step = '1';
                }
                wrapper.appendChild(input);
                if (type === 'range') {
                    const output = doc.createElement('output');
                    const updateOutput = () => {
                        output.textContent = ` ${Number(input.value).toLocaleString('en-CA')}` +
                            (key === 'yearRange' ? ' years' : ' km');
                    };
                    input.addEventListener('input', updateOutput);
                    updateOutput();
                    wrapper.appendChild(output);
                }
                form.appendChild(wrapper);
                inputs[key] = input;
            }
            const submit = doc.createElement('button');
            submit.type = 'submit';
            submit.textContent = 'Search AutoTrader';
            submit.style.cssText = buttonStyle;
            form.appendChild(submit);
            form.addEventListener('submit', event => {
                event.preventDefault();
                if (!form.reportValidity() || !inputs.make.value.trim() || !inputs.model.value.trim()) {
                    popup.alert('Enter a make, model, and valid vehicle details.');
                    return;
                }
                const year = Number(inputs.year.value);
                const yearRange = Number(inputs.yearRange.value);
                const yearFrom = Math.max(1900, year - yearRange);
                const yearTo = year + yearRange;
                const segment = value => encodeURIComponent(value.trim().toLowerCase().replace(/\s+/g, '-'));
                const url = new URL(
                    `https://www.autotrader.ca/cars/${segment(inputs.make.value)}/${segment(inputs.model.value)}/reg_on/cit_ottawa`
                );
                url.search = new URLSearchParams({
                    offer: 'U', cy: 'CA', modelyearfrom: String(yearFrom),
                    modelyearto: String(yearTo), zip: 'Ottawa',
                    zipr: inputs.distance.value, lat: '45.41117', lon: '-75.69812'
                }).toString();
                if (inputs.mileage.value !== '') {
                    const km = Number(inputs.mileage.value);
                    const kmRange = Number(inputs.kmRange.value);
                    url.searchParams.set('kmfrom', String(Math.max(0, km - kmRange)));
                    url.searchParams.set('kmto', String(km + kmRange));
                }
                popup.location.href = url.href;
            });
            doc.body.replaceChildren(form);
        } catch (error) {
            console.error('Could not decode VIN for comparables:', error);
            if (!popup.closed) popup.document.body.textContent = `VIN decode failed: ${error.message}`;
        }
    }

    function addVinLinks(textNodes) {
        const positions = [];
        let text = '';
        for (const node of textNodes) {
            const start = text.length;
            text += node.nodeValue || '';
            positions.push({ node, start, end: text.length });
        }
        if (!text) return;

        vinPattern.lastIndex = 0;
        let match;
        const matches = [];
        while ((match = vinPattern.exec(text)) !== null) {
            matches.push({
                vin: match[0],
                end: match.index + match[0].length
            });
        }

        for (let index = matches.length - 1; index >= 0; index--) {
            const { vin, end } = matches[index];
            const position = positions.find(item => end <= item.end && end > item.start);
            if (!position) continue;

            const offset = end - position.start;
            const existing = offset === position.node.nodeValue.length
                ? getFollowingVinControls(position.node)
                : [];
            const existingMarkers = new Set(existing.map(control =>
                ['globalVinLink', 'globalVinSearch', 'globalVinCopy', 'globalVinComps']
                    .find(key => control.dataset[key] === 'true')
            ));
            const range = document.createRange();
            if (existing.length) {
                range.setStartAfter(existing[existing.length - 1]);
            } else {
                range.setStart(position.node, offset);
            }
            range.collapse(true);

            const isCDJR = cdjrWmis.has(vin.substring(0, 3).toUpperCase());
            if (!existingMarkers.has('globalVinCopy')) {
                const copyButton = createVinCopyButton(vin);
                range.insertNode(copyButton);
                range.setStartAfter(copyButton);
                range.collapse(true);
            }
            if (isCDJR && !existingMarkers.has('globalVinLink')) {
                const stickerLink = createVinLink(vin, true);
                range.insertNode(stickerLink);
                range.setStartAfter(stickerLink);
                range.collapse(true);
            }
            if (isCDJR && !existingMarkers.has('globalVinSearch')) {
                const searchLink = createVinLink(vin);
                range.insertNode(searchLink);
                range.setStartAfter(searchLink);
                range.collapse(true);
            }
            if (!existingMarkers.has('globalVinComps')) {
                range.insertNode(createVinComparablesButton(vin));
            }
        }
    }

    function addPhoneLinks(textNode) {
        const parent = textNode.parentElement;
        const text = textNode.nodeValue;
        if (!parent || isSkipped(parent) || processedTextNodes.has(textNode) ||
            !text || !/\d{3}/.test(text)) return;

        phonePattern.lastIndex = 0;
        let match;
        const matches = [];

        while ((match = phonePattern.exec(text)) !== null) {
            const phone = match[2];
            const digits = phone.replace(/\D/g, '');
            if (digits.length < 7 || digits.length > 15) continue;
            const end = match.index + match[1].length + phone.length;
            const alreadyLinked = end === text.length &&
                textNode.nextSibling &&
                textNode.nextSibling.nodeType === Node.ELEMENT_NODE &&
                textNode.nextSibling.dataset.globalPhoneLink === 'true';
            if (alreadyLinked) continue;
            matches.push({
                phone,
                end
            });
        }

        if (matches.length === 0) return;

        for (let index = matches.length - 1; index >= 0; index--) {
            const { phone, end } = matches[index];
            const range = document.createRange();
            range.setStart(textNode, end);
            range.collapse(true);

            const link = createPhoneLink(phone);
            range.insertNode(link);
            const dhubLink = createDemandHubLink(phone);
            link.after(dhubLink);
            if (dhubLink.nextSibling && dhubLink.nextSibling.nodeType === Node.TEXT_NODE) {
                processedTextNodes.add(dhubLink.nextSibling);
            }
        }

        processedTextNodes.add(textNode);
    }

    function processNode(node) {
        if (node.nodeType === Node.TEXT_NODE) {
            if (node.parentElement && !isSkipped(node.parentElement)) {
                const block = getVinBlock(node.parentElement);
                addVinLinks(getVinBlockTextNodes(block));
                getVinBlockTextNodes(block).forEach(addPhoneLinks);
            } else {
                addPhoneLinks(node);
            }
            return;
        }

        if (node.nodeType !== Node.ELEMENT_NODE &&
            node.nodeType !== Node.DOCUMENT_NODE &&
            node.nodeType !== Node.DOCUMENT_FRAGMENT_NODE) return;
        if (node.nodeType === Node.ELEMENT_NODE && isSkipped(node)) return;

        const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT, {
            acceptNode(textNode) {
                const parent = textNode.parentElement;
                return parent && !isSkipped(parent)
                    ? NodeFilter.FILTER_ACCEPT
                    : NodeFilter.FILTER_REJECT;
            }
        });
        const textNodes = [];
        let textNode;
        while ((textNode = walker.nextNode())) {
            textNodes.push(textNode);
        }
        const vinBlocks = new Set(textNodes.map(candidate =>
            getVinBlock(candidate.parentElement)
        ));
        for (const block of vinBlocks) {
            addVinLinks(getVinBlockTextNodes(block));
            getVinBlockTextNodes(block).forEach(addPhoneLinks);
        }
    }

    function start() {
        processNode(document.body);

        const observer = new MutationObserver(mutations => {
            for (const mutation of mutations) {
                if (mutation.type === 'characterData') {
                    processedTextNodes.delete(mutation.target);
                    processNode(mutation.target);
                } else {
                    for (const node of mutation.addedNodes) {
                        processNode(node);
                    }
                }
            }
        });
        observer.observe(document.body, {
            childList: true,
            characterData: true,
            subtree: true
        });
    }

    function dealershipVin(value) {
        const vin = String(value || '').trim().toUpperCase();
        return /^[A-HJ-NPR-Z0-9]{17}$/.test(vin) ? vin : '';
    }

    function updateDealershipCard(card) {
        const vin = dealershipVin(card.querySelector('input[data-vin]')?.dataset.vin);
        const linkArea = card.querySelector('.group-lc.carLinks, .carLinks');
        const existing = card.querySelector('[data-global-card-comps="true"]');
        if (!vin || !linkArea) {
            existing?.remove();
            return;
        }
        const toolbar = linkArea.querySelector('.vin-tools-row') || linkArea;
        if (existing) {
            if (existing.dataset.vin !== vin) existing.dataset.vin = vin;
            existing.title = `Find comparable listings for ${vin}`;
            if (existing.parentElement !== toolbar) toolbar.appendChild(existing);
            return;
        }
        const button = createVinComparablesButton(vin);
        button.dataset.globalCardComps = 'true';
        button.style.cssText = makeButtonStyle(buttonColors.compare);
        toolbar.appendChild(button);
    }

    function getDealershipDetailVin() {
        const input = document.querySelector('input[data-vin]:not(.carBoxOuter input)');
        const inputVin = dealershipVin(input?.dataset.vin);
        if (inputVin) return inputVin;

        for (const script of document.querySelectorAll('script[type="application/ld+json"]')) {
            try {
                const data = JSON.parse(script.textContent);
                for (const item of Array.isArray(data) ? data : [data]) {
                    const vin = dealershipVin(item?.vehicleIdentificationNumber);
                    if (vin) return vin;
                }
            } catch (error) {
                console.warn('Could not parse dealership vehicle data:', error);
            }
        }
        const match = (document.body.textContent || '').match(/\b[A-HJ-NPR-Z0-9]{17}\b/);
        return match ? match[0] : '';
    }

    function updateDealershipDetail() {
        if (!/\/(?:new|used|demo|occasion)\/[^?#]*id\d+\.html$/i.test(location.pathname)) return;
        const vin = getDealershipDetailVin();
        let button = document.querySelector('[data-global-detail-comps="true"]');
        if (!vin) {
            button?.remove();
            return;
        }
        if (!button) {
            button = createVinComparablesButton(vin);
            button.dataset.globalDetailComps = 'true';
            button.textContent = 'Compare';
        }
        // Join the cdjr-tools button stack when present so Compare sits with the other buttons
        const stack = document.getElementById('ocdj-floating-buttons');
        const fixedStyle = `${makeButtonStyle(buttonColors.compare)}position:fixed;top:64px;right:15px;z-index:999999;opacity:.85;`;
        if (stack) {
            if (button.parentElement !== stack) {
                button.style.cssText = `${makeButtonStyle(buttonColors.compare)}opacity:.85;`;
                stack.appendChild(button);
            }
        } else if (!button.isConnected) {
            button.style.cssText = fixedStyle;
            document.body.appendChild(button);
        }
        if (button.dataset.vin !== vin) button.dataset.vin = vin;
        button.title = `Find comparable listings for ${vin}`;
    }

    function startDealershipComparables() {
        document.querySelectorAll('.carBoxOuter').forEach(updateDealershipCard);
        updateDealershipDetail();
        const observer = new MutationObserver(mutations => {
            const cards = new Set();
            for (const mutation of mutations) {
                const element = mutation.target.nodeType === Node.ELEMENT_NODE
                    ? mutation.target : mutation.target.parentElement;
                const card = element?.closest('.carBoxOuter');
                if (card) cards.add(card);
                for (const node of mutation.addedNodes) {
                    if (node.nodeType !== Node.ELEMENT_NODE) continue;
                    if (node.matches('.carBoxOuter')) cards.add(node);
                    node.querySelectorAll('.carBoxOuter').forEach(item => cards.add(item));
                }
            }
            cards.forEach(updateDealershipCard);
            updateDealershipDetail();
        });
        observer.observe(document.body, {
            childList: true,
            characterData: true,
            attributes: true,
            attributeFilter: ['data-vin'],
            subtree: true
        });
    }

    const dealershipHost = /(?:^|\.)ottawachryslerjeepdodge\.com$/i.test(location.hostname);
    const startForPage = dealershipHost ? startDealershipComparables : start;
    if (document.body) {
        startForPage();
    } else {
        document.addEventListener('DOMContentLoaded', startForPage, { once: true });
    }
})();
