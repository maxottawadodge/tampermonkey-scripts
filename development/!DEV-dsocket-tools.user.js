// ==UserScript==
// @name         !DEV dsocket tools
// @namespace    http://tampermonkey.net/
// @version      4.22
// @updateURL   https://raw.githubusercontent.com/maxottawadodge/tampermonkey-scripts/main/development/!DEV-dsocket-tools.user.js
// @downloadURL https://raw.githubusercontent.com/maxottawadodge/tampermonkey-scripts/main/development/!DEV-dsocket-tools.user.js
// @description  Auto-populate DealerSocket searches and add copy/contact tools
// @match        https://dealersocket.com/*
// @match        https://*.dealersocket.com/*
// @run-at       document-start
// @grant        none
// ==/UserScript==

(function() {
    'use strict';

    const storageKey = 'dealerSocketAutoSearch';
    const buttonColors = {
        blue: '#2d6cdf', call: '#2e9e4f', copy: '#f2c200', sticker: '#d33a3a',
        decode: '#777', compare: '#7b3fc4'
    };
    const makeButtonStyle = (color = buttonColors.blue) =>
        `display:inline-flex;align-items:center;justify-content:center;text-align:center;padding:3px;border:0;border-radius:3px;background:${color};` +
        `color:${color === buttonColors.copy ? '#222' : '#fff'};font:normal 10px system-ui,sans-serif;` +
        'line-height:1;text-transform:uppercase;text-decoration:none;vertical-align:middle;' +
        'cursor:pointer;white-space:nowrap;';
    const buttonStyle = makeButtonStyle();
    const iconPaths = {
        call: ['M6.62 10.79a15.05 15.05 0 0 0 6.59 6.59l2.2-2.2a1 1 0 0 1 1.01-.24c1.12.37 2.33.56 3.58.56a1 1 0 0 1 1 1V20a1 1 0 0 1-1 1C10.61 21 3 13.39 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.46.56 3.58a1 1 0 0 1-.25 1.01z', true],
        copy: ['M8 8V4h12v12h-4M4 8h12v12H4z', false],
        map: ['M12 22s8-7.2 8-13a8 8 0 1 0-16 0c0 5.8 8 13 8 13zm0-10a3 3 0 1 1 0-6 3 3 0 0 1 0 6z', true]
    };
    function createIcon(doc, kind) {
        const [path, filled] = iconPaths[kind];
        const svg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
        svg.setAttribute('viewBox', '0 0 24 24');
        svg.setAttribute('width', '10');
        svg.setAttribute('height', '10');
        svg.setAttribute('fill', filled ? 'currentColor' : 'none');
        if (!filled) {
            svg.setAttribute('stroke', 'currentColor');
            svg.setAttribute('stroke-width', '2.5');
            svg.setAttribute('stroke-linecap', 'round');
            svg.setAttribute('stroke-linejoin', 'round');
        }
        svg.setAttribute('aria-hidden', 'true');
        const shape = doc.createElementNS('http://www.w3.org/2000/svg', 'path');
        shape.setAttribute('d', path);
        svg.appendChild(shape);
        return svg;
    }

    function getUrlSearchTerm() {
        const hashQuery = window.location.hash.split('?')[1] || '';
        return new URLSearchParams(window.location.search).get('dssearch') ||
            new URLSearchParams(hashQuery).get('dssearch');
    }

    function getSavedSearch() {
        const saved = sessionStorage.getItem(storageKey);
        if (!saved) return null;

        try {
            const pending = JSON.parse(saved);
            if (typeof pending.term !== 'string' ||
                (!pending.completed && Date.now() - pending.savedAt > 10 * 60 * 1000)) {
                sessionStorage.removeItem(storageKey);
                return null;
            }
            return pending;
        } catch (error) {
            sessionStorage.removeItem(storageKey);
            console.error('DealerSocket auto search: invalid saved search term', error);
            return null;
        }
    }

    const urlSearchTerm = getUrlSearchTerm();
    const savedSearch = getSavedSearch();
    let completedSearchTerm = savedSearch?.completed ? savedSearch.term : null;
    if (urlSearchTerm && urlSearchTerm !== completedSearchTerm) {
        sessionStorage.setItem(storageKey, JSON.stringify({
            term: urlSearchTerm,
            savedAt: Date.now()
        }));
    }

    function getSearchTerm() {
        const fromUrl = getUrlSearchTerm();
        const saved = getSavedSearch();
        if (saved?.completed && (!fromUrl || saved.term === fromUrl)) return null;
        return fromUrl || saved?.term || null;
    }

    let pendingSearchTerm = getSearchTerm();
    let parentOrigin = null;
    let timer = null;
    let searchStabilization = null;
    const messageType = 'dealerSocketAutoSearch';
    const observedDocuments = new WeakSet();
    const observedFrames = new WeakSet();
    const phonePattern =
        /(^|[^\d])(\+?(?:\d{1,3}[ .-]?)?(?:\(\d{3}\)|\d{3})[ .-]?\d{3}[ .-]?\d{4}|\d{3}[.-]\d{4})(?!\d)/g;
    const emailPattern = /[A-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Z0-9](?:[A-Z0-9-]*[A-Z0-9])?(?:\.[A-Z0-9](?:[A-Z0-9-]*[A-Z0-9])?)+/gi;
    const vinPattern = /\b[A-HJ-NPR-Z0-9]{17}\b/g;
    const cdjrWmis = new Set([
        '1C3', '1C4', '1C6', '2C3', '2C4', '2C7', '3C3', '3C4', '3C6',
        'ZAC', 'ZFA'
    ]);
    const ignoredPhoneElements =
        'a, button, input, select, textarea, script, style, noscript, option, iframe, ' +
        '[contenteditable]:not([contenteditable="false"]), [role="textbox"]';
    const phoneBlockTags = new Set([
        'ADDRESS', 'ARTICLE', 'BLOCKQUOTE', 'DD', 'DIV', 'DL', 'DT', 'FIELDSET',
        'FIGCAPTION', 'FIGURE', 'FOOTER', 'FORM', 'H1', 'H2', 'H3', 'H4', 'H5',
        'H6', 'HEADER', 'LI', 'MAIN', 'P', 'SECTION', 'TD', 'TH', 'TR'
    ]);

    function getPhoneBlock(element) {
        while (element && element !== element.ownerDocument.body &&
            !phoneBlockTags.has(element.tagName)) {
            element = element.parentElement;
        }
        return element || document.body;
    }

    function createPhoneLink(doc, phone) {
        const link = doc.createElement('a');
        const digits = phone.replace(/\D/g, '');
        link.href = `tel:${phone.startsWith('+') ? '+' : ''}${digits}`;
        link.title = `Call ${phone}`;
        link.setAttribute('aria-label', `Call ${phone}`);
        link.dataset.dealerSocketPhoneLink = 'true';
        link.appendChild(createIcon(doc, 'call'));
        link.style.cssText = `${makeButtonStyle(buttonColors.call)}margin-left:4px;`;
        return link;
    }

    function createDemandHubLink(doc, phone) {
        const link = doc.createElement('a');
        link.dataset.dealerSocketDemandHubSearch = 'true';
        link.href = demandHubUrl(phone, '');
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.title = 'Search in DemandHub';
        link.setAttribute('aria-label', 'Search in DemandHub');
        link.style.cssText = `${buttonStyle}margin-left:4px;`;
        link.textContent = 'DH';
        return link;
    }

    function demandHubUrl(phone, name) {
        const url = new URL('https://app.demandhub.co/inbox');
        url.searchParams.set('dhsearch', phone);
        if (name) url.searchParams.set('dhname', name);
        return url.href;
    }

    function findContactName(control) {
        for (let parent = control.parentElement; parent; parent = parent.parentElement) {
            const names = parent.querySelectorAll('span[name="editName"]');
            if (names.length === 1) return getNameText(names[0]);
            if (names.length > 1) return '';
        }
        return '';
    }

    function createCopyButton(doc, value, label, marker) {
        const button = doc.createElement('button');
        button.type = 'button';
        button.title = `Copy ${label}`;
        button.setAttribute('aria-label', `Copy ${label}`);
        button.dataset[marker] = 'true';
        button.appendChild(createIcon(doc, 'copy'));
        button.style.cssText = `${makeButtonStyle(buttonColors.copy)}margin-left:4px;`;
        button.dataset.copyValue = value;
        button.dataset.copyLabel = label;
        return button;
    }

    function keepControlVisible(control, sourceNode, rightOffset = 0) {
        const element = sourceNode.nodeType === Node.TEXT_NODE
            ? sourceNode.parentElement
            : sourceNode;
        const inlineValue = element?.closest('.ds-inline-edit-value');
        if (!inlineValue) return;

        const controlWidth = 32;
        const reservedWidth = rightOffset + controlWidth;
        const previousWidth = Number(inlineValue.dataset.dealerSocketControlSpace) || 0;
        if (reservedWidth > previousWidth) {
            if (!inlineValue.dataset.dealerSocketOriginalPaddingRight) {
                inlineValue.dataset.dealerSocketOriginalPaddingRight =
                    inlineValue.ownerDocument.defaultView
                        ?.getComputedStyle(inlineValue).paddingRight || '0px';
            }
            inlineValue.dataset.dealerSocketControlSpace = String(reservedWidth);
            inlineValue.style.boxSizing = 'border-box';
            inlineValue.style.position = 'relative';
            inlineValue.style.paddingRight =
                `calc(${inlineValue.dataset.dealerSocketOriginalPaddingRight} + ${reservedWidth}px)`;
        }

        control.style.position = 'absolute';
        control.style.right = `${rightOffset}px`;
        control.style.top = '50%';
        control.style.transform = 'translateY(-50%)';
        control.style.zIndex = '1';
        control.style.marginLeft = '0';
    }

    async function copyText(doc, value) {
        const clipboard = doc.defaultView?.navigator.clipboard;
        if (clipboard?.writeText) {
            try {
                await clipboard.writeText(value);
                return;
            } catch (error) {
                console.debug('DealerSocket: Clipboard API unavailable; using copy fallback', error);
            }
        }

        const textarea = doc.createElement('textarea');
        textarea.value = value;
        textarea.setAttribute('readonly', '');
        textarea.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0;';
        doc.body.appendChild(textarea);
        let copied;
        try {
            textarea.select();
            copied = doc.execCommand('copy');
        } finally {
            textarea.remove();
        }
        if (!copied) throw new Error('Browser copy command failed');
    }

    async function handleInjectedControlClick(event, doc) {
        const control = event.target?.closest?.('a, button');
        if (!control) return;

        if (control.dataset.dealerSocketVinCopy === 'true' ||
            control.dataset.dealerSocketPhoneCopy === 'true' ||
            control.dataset.dealerSocketEmailCopy === 'true' ||
            control.dataset.dealerSocketNameCopy === 'true' ||
            control.dataset.dealerSocketStockCopy === 'true' ||
            control.dataset.dealerSocketAddressCopy === 'true') {
            event.preventDefault();
            event.stopImmediatePropagation();
            try {
                await copyText(doc, control.dataset.copyValue);
                control.textContent = '✓';
                control.title = `Copied ${control.dataset.copyLabel}`;
                setTimeout(() => {
                    if (control.isConnected) {
                        control.replaceChildren(createIcon(doc, 'copy'));
                        control.title = `Copy ${control.dataset.copyLabel}`;
                    }
                }, 1000);
            } catch (error) {
                console.error(
                    `DealerSocket: could not copy ${control.dataset.copyLabel}`,
                    error
                );
                doc.defaultView?.alert(
                    `Could not copy ${control.dataset.copyLabel}.`
                );
            }
            return;
        }

        if (control.dataset.dealerSocketVinDecode === 'true') {
            event.preventDefault();
            event.stopImmediatePropagation();
            decodeVin(doc, control.dataset.vin);
            return;
        }

        if (control.dataset.dealerSocketVinLink === 'true' ||
            control.dataset.dealerSocketVinSearch === 'true' ||
            control.dataset.dealerSocketStockSearch === 'true' ||
            control.dataset.dealerSocketPhoneLink === 'true' ||
            control.dataset.dealerSocketDemandHubSearch === 'true' ||
            control.dataset.dealerSocketMapsLink === 'true') {
            if (control.dataset.dealerSocketDemandHubSearch === 'true') {
                const name = findContactName(control);
                const url = new URL(control.href);
                if (!name) console.warn('DealerSocket: could not identify the contact name for DemandHub.');
                control.href = demandHubUrl(url.searchParams.get('dhsearch'), name);
            }
            event.stopImmediatePropagation();
        }
    }

    function getFollowingControls(node) {
        const controls = [];
        const markerKeys = [
            'dealerSocketVinLink',
            'dealerSocketVinSearch',
            'dealerSocketVinCopy',
            'dealerSocketVinDecode',
            'dealerSocketRowBreak',
            'dealerSocketPhoneLink',
            'dealerSocketPhoneCopy',
            'dealerSocketDemandHubSearch',
            'dealerSocketEmailCopy',
            'dealerSocketNameCopy',
            'dealerSocketMapsLink',
            'dealerSocketAddressCopy'
        ];
        let next = node.nextSibling;
        while (next) {
            if (next.nodeType === Node.TEXT_NODE && !next.nodeValue) {
                next = next.nextSibling;
                continue;
            }
            if (next.nodeType !== Node.ELEMENT_NODE ||
                !markerKeys.some(key => next.dataset[key] === 'true')) break;
            controls.push(next);
            next = next.nextSibling;
        }
        return controls;
    }

    function inventorySearchUrl(doc, term) {
        const filter = [{ tsearch: [{ n: 'fieldsearch', v: term.toLowerCase(), s: 1 }] }];
        return 'https://www.ottawachryslerjeepdodge.com/inventory.html?filterid=' +
            'a9b123q0-10x0-0-0+' + doc.defaultView.btoa(JSON.stringify(filter));
    }

    function createVinLink(doc, vin, { sticker = false } = {}) {
        const link = doc.createElement('a');
        if (sticker) {
            link.href =
                `https://www.chrysler.com/hostd/windowsticker/getWindowStickerPdf.do?vin=${vin}`;
            link.textContent = 'Sticker';
            link.title = `Open window sticker for ${vin}`;
            link.dataset.dealerSocketVinLink = 'true';
        } else {
            link.href = inventorySearchUrl(doc, vin);
            link.setAttribute('aria-label', `Search inventory for VIN ${vin}`);
            link.title = `Search inventory for VIN ${vin}`;
            link.dataset.dealerSocketVinSearch = 'true';

            link.textContent = 'SITE';
        }
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.style.cssText =
            `${makeButtonStyle(sticker ? buttonColors.sticker : buttonColors.blue)}margin-left:4px;`;
        link.addEventListener('click', event => event.stopPropagation());
        return link;
    }

    async function decodeVin(doc, vin) {
        const popup = doc.defaultView.open('', '_blank');
        if (!popup) {
            doc.defaultView.alert('Could not open the VIN decoder. Allow pop-ups and try again.');
            return;
        }
        popup.document.title = `VIN decode: ${vin}`;
        popup.document.body.textContent = `Decoding VIN ${vin}...`;
        try {
            const response = await doc.defaultView.fetch(
                `https://vpic.nhtsa.dot.gov/api/vehicles/DecodeVin/${encodeURIComponent(vin)}?format=json`
            );
            if (!response.ok) throw new Error(`VIN decoder returned HTTP ${response.status}.`);
            const json = await response.json();
            if (!Array.isArray(json.Results)) throw new Error('Invalid VIN decoder response.');
            const rows = json.Results.filter(row =>
                row.Variable && row.Value && row.Value !== '0' && row.Value !== 'Not Applicable'
            );
            if (!rows.length) throw new Error('No VIN details were returned.');
            const heading = popup.document.createElement('h1');
            heading.textContent = vin;
            const table = popup.document.createElement('table');
            table.style.cssText = 'border-collapse:collapse;font-family:Arial,sans-serif;';
            for (const row of rows) {
                const tr = table.insertRow();
                for (const value of [row.Variable, row.Value]) {
                    const cell = tr.insertCell();
                    cell.textContent = value;
                    cell.style.cssText = 'border:1px solid #ddd;padding:8px;';
                }
            }
            popup.document.body.replaceChildren(heading, table);
        } catch (error) {
            console.error('DealerSocket: VIN decode failed', error);
            if (!popup.closed) {
                popup.document.body.textContent = `VIN decode failed: ${error.message}`;
            }
        }
    }

    function createVinDecodeButton(doc, vin) {
        const button = doc.createElement('button');
        button.type = 'button';
        button.textContent = 'Decode';
        button.title = `Decode VIN ${vin}`;
        button.setAttribute('aria-label', `Decode VIN ${vin}`);
        button.dataset.dealerSocketVinDecode = 'true';
        button.dataset.vin = vin;
        button.style.cssText = `${makeButtonStyle(buttonColors.decode)}margin-left:4px;`;
        return button;
    }

    // The vehicle-of-interest block already has a stock SITE button right above the VIN.
    function hasNearbyStockNumber(node) {
        let element = node.parentElement;
        for (let depth = 0; element && depth < 4; depth++, element = element.parentElement) {
            if (element.querySelector('div[name="stockNumber"]')) return true;
        }
        return false;
    }

    function isTruncated(node) {
        const view = node.ownerDocument.defaultView;
        let element = node.parentElement;
        for (let depth = 0; element && depth < 3; depth++, element = element.parentElement) {
            if (view.getComputedStyle(element).textOverflow === 'ellipsis') return true;
        }
        return false;
    }

    function addVinLinks(textNodes) {
        const positions = [];
        let text = '';
        for (const node of textNodes) {
            const start = text.length;
            text += node.nodeValue || '';
            positions.push({ node, start, end: text.length });
        }

        vinPattern.lastIndex = 0;
        let match;
        const matches = [];
        while ((match = vinPattern.exec(text)) !== null) {
            const vin = match[0];
            matches.push({ vin, end: match.index + vin.length });
        }

        for (let i = matches.length - 1; i >= 0; i--) {
            const { vin, end } = matches[i];
            const isCDJR = cdjrWmis.has(vin.substring(0, 3).toUpperCase());
            const position = positions.find(item => end <= item.end && end > item.start);
            if (!position) continue;

            let existing = getFollowingControls(position.node);
            const previousVin = existing.find(control =>
                control.dataset.dealerSocketVinDecode === 'true'
            )?.dataset.vin || existing.find(control =>
                control.dataset.dealerSocketVinCopy === 'true'
            )?.dataset.copyValue;
            if (previousVin && previousVin !== vin) {
                existing.filter(control =>
                    control.dataset.dealerSocketVinLink === 'true' ||
                    control.dataset.dealerSocketVinSearch === 'true' ||
                    control.dataset.dealerSocketVinCopy === 'true' ||
                    control.dataset.dealerSocketVinDecode === 'true'
                ).forEach(control => control.remove());
                existing = getFollowingControls(position.node);
            }
            const stockSiteExists = hasNearbyStockNumber(position.node);
            if (stockSiteExists) {
                existing.filter(control => control.dataset.dealerSocketVinSearch === 'true')
                    .forEach(control => control.remove());
                existing = getFollowingControls(position.node);
            }
            const existingMarkers = new Set(existing.map(control =>
                Object.keys(control.dataset).find(key => control.dataset[key] === 'true')
            ));
            const range = position.node.ownerDocument.createRange();
            if (existing.length) {
                range.setStartAfter(existing[existing.length - 1]);
            } else {
                range.setStart(position.node, end - position.start);
            }
            range.collapse(true);
            const doc = position.node.ownerDocument;
            if (!existingMarkers.has('dealerSocketVinCopy')) {
                const copyButton = createCopyButton(
                    doc, vin, 'VIN', 'dealerSocketVinCopy'
                );
                range.insertNode(copyButton);
                range.setStartAfter(copyButton);
                range.collapse(true);
            }
            if (isCDJR && !existingMarkers.has('dealerSocketVinLink')) {
                const stickerLink = createVinLink(doc, vin, { sticker: true });
                range.insertNode(stickerLink);
                range.setStartAfter(stickerLink);
                range.collapse(true);
            }
            if (!existingMarkers.has('dealerSocketVinDecode')) {
                const decodeButton = createVinDecodeButton(doc, vin);
                range.insertNode(decodeButton);
                range.setStartAfter(decodeButton);
                range.collapse(true);
            }
            if (isCDJR && !stockSiteExists && !existingMarkers.has('dealerSocketVinSearch')) {
                range.insertNode(createVinLink(doc, vin));
            }
        }
    }

    function addPhoneLinks(textNodes) {
        if (textNodes.length === 0) return;
        const positions = [];
        let text = '';
        for (const node of textNodes) {
            const start = text.length;
            text += node.nodeValue || '';
            positions.push({ node, start, end: text.length });
        }
        if (!/\d{3}/.test(text)) return;

        phonePattern.lastIndex = 0;
        let match;
        const matches = [];
        while ((match = phonePattern.exec(text)) !== null) {
            const phone = match[2];
            const digits = phone.replace(/\D/g, '');
            if (digits.length < 7 || digits.length > 15) continue;

            const start = match.index + match[1].length;
            const end = start + phone.length;
            const isMobile = /(?:^|[^a-z])(?:m|mobile)\s*:\s*$/i.test(text.slice(0, start));
            matches.push({ phone, end, isMobile });
        }

        for (let i = matches.length - 1; i >= 0; i--) {
            const { phone, end, isMobile } = matches[i];
            const position = positions.find(item => end <= item.end && end > item.start);
            if (!position) continue;
            const existing = getFollowingControls(position.node);
            const existingMarkers = new Set(existing.map(control =>
                Object.keys(control.dataset).find(key => control.dataset[key] === 'true')
            ));
            const range = position.node.ownerDocument.createRange();
            if (existing.length) {
                range.setStartAfter(existing[existing.length - 1]);
            } else {
                range.setStart(position.node, end - position.start);
            }
            range.collapse(true);
            const doc = position.node.ownerDocument;
            if (!existingMarkers.has('dealerSocketPhoneLink')) {
                // Truncated list rows (ellipsis) clip the buttons, so give them their own line.
                if (!existingMarkers.has('dealerSocketRowBreak') && isTruncated(position.node)) {
                    const rowBreak = doc.createElement('span');
                    rowBreak.dataset.dealerSocketRowBreak = 'true';
                    rowBreak.style.cssText = 'display:block;height:0;';
                    range.insertNode(rowBreak);
                    range.setStartAfter(rowBreak);
                    range.collapse(true);
                }
                const phoneLink = createPhoneLink(doc, phone);
                range.insertNode(phoneLink);
                range.setStartAfter(phoneLink);
                range.collapse(true);
            }
            const demandHubLink = existing.find(control =>
                control.dataset.dealerSocketDemandHubSearch === 'true'
            );
            if (isMobile) {
                if (demandHubLink) {
                    demandHubLink.href = demandHubUrl(phone, '');
                } else {
                    const hubLink = createDemandHubLink(doc, phone);
                    range.insertNode(hubLink);
                    range.setStartAfter(hubLink);
                    range.collapse(true);
                }
            } else if (demandHubLink) {
                demandHubLink.remove();
            }
            if (!existingMarkers.has('dealerSocketPhoneCopy')) {
                range.insertNode(createCopyButton(
                    doc, phone, 'phone number', 'dealerSocketPhoneCopy'
                ));
            }
        }
    }

    function addEmailCopyButtons(textNodes) {
        if (!textNodes.some(node => (node.nodeValue || '').includes('@'))) return;
        const positions = [];
        let text = '';
        let previousNode;
        for (const node of textNodes) {
            if (previousNode) {
                const gap = node.ownerDocument.createRange();
                gap.setStartAfter(previousNode);
                gap.setEndBefore(node);
                if (gap.cloneContents().querySelector('br')) text += '\n';
            }
            const start = text.length;
            text += node.nodeValue || '';
            positions.push({ node, start, end: text.length });
            previousNode = node;
        }

        emailPattern.lastIndex = 0;
        let match;
        const matches = [];
        while ((match = emailPattern.exec(text)) !== null) {
            matches.push({ email: match[0], end: match.index + match[0].length });
        }

        for (let index = matches.length - 1; index >= 0; index--) {
            const { email, end } = matches[index];
            const position = positions.find(item => end <= item.end && end > item.start);
            if (!position) continue;

            const existing = getFollowingControls(position.node).find(control =>
                control.dataset.dealerSocketEmailCopy === 'true' &&
                control.dataset.copyValue === email
            );
            if (existing) continue;

            const range = position.node.ownerDocument.createRange();
            range.setStart(position.node, end - position.start);
            range.collapse(true);
            const copyButton = createCopyButton(
                position.node.ownerDocument,
                email,
                'email address',
                'dealerSocketEmailCopy'
            );
            range.insertNode(copyButton);
            keepControlVisible(copyButton, position.node);
        }
    }

    function addEmailCopyButtonsToLinks(root) {
        if (!root?.querySelectorAll) return;
        const links = [...root.querySelectorAll('a[href]')];
        if (root.nodeType === Node.ELEMENT_NODE && root.matches('a[href]')) {
            links.unshift(root);
        }

        for (const link of links) {
            const href = link.getAttribute('href') || '';
            const source = /^mailto:/i.test(href)
                ? decodeURIComponent(href.slice(7).split('?')[0])
                : link.textContent;
            emailPattern.lastIndex = 0;
            const email = source.match(emailPattern)?.[0];
            if (!email) continue;

            const existing = getFollowingControls(link).find(control =>
                control.dataset.dealerSocketEmailCopy === 'true' &&
                control.dataset.copyValue === email
            );
            if (existing) {
                keepControlVisible(existing, link);
                continue;
            }

            const copyButton = createCopyButton(
                link.ownerDocument,
                email,
                'email address',
                'dealerSocketEmailCopy'
            );
            link.after(copyButton);
            keepControlVisible(copyButton, link);
        }
    }

    function getNameText(nameElement) {
        const walker = nameElement.ownerDocument.createTreeWalker(
            nameElement,
            NodeFilter.SHOW_TEXT
        );
        const parts = [];
        let textNode;
        while ((textNode = walker.nextNode())) {
            const part = textNode.nodeValue.trim();
            if (part) parts.push(part);
        }
        return parts.join(' ');
    }

    function addNameCopyButton(nameElement) {
        const name = getNameText(nameElement);
        if (!name) return;

        let next = nameElement.nextSibling;
        while (next && (next.nodeType === Node.COMMENT_NODE ||
            (next.nodeType === Node.TEXT_NODE && !next.nodeValue.trim()))) {
            next = next.nextSibling;
        }
        if (next?.dataset?.dealerSocketNameCopy === 'true') {
            next.dataset.copyValue = name;
            keepControlVisible(next, nameElement);
            return;
        }

        const copyButton = createCopyButton(
            nameElement.ownerDocument,
            name,
            'name',
            'dealerSocketNameCopy'
        );
        nameElement.parentNode.insertBefore(copyButton, nameElement.nextSibling);
        keepControlVisible(copyButton, nameElement);
    }

    function createMapsLink(doc, address) {
        const link = doc.createElement('a');
        link.href =
            `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.title = `Search Google Maps for ${address}`;
        link.setAttribute('aria-label', 'Open address in Google Maps');
        link.dataset.dealerSocketMapsLink = 'true';
        link.appendChild(createIcon(doc, 'map'));
        link.style.cssText = `${buttonStyle}margin-left:4px;`;

        return link;
    }

    function getValidAddress(text) {
        const address = text
            .replace(/(?:<\s*)?-?\s*invalid\s+(?:address|city|zip|postal(?:\s+code)?)\s*-?(?:>)?/gi, ' ')
            .replace(/[<>]+/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
        const streetAddress =
            /^\d{1,6}(?:[-–]\d{1,6})?\s+(?:[\p{L}\d.'’-]+\s+){1,8}(?:street|st|avenue|ave|road|rd|drive|dr|boulevard|blvd|lane|ln|court|ct|crescent|cres|highway|hwy|terrace|ter|trail|trl|way)\b/iu;
        const poBox = /^P\.?\s*O\.?\s+Box\s+\d+\b/i;
        return streetAddress.test(address) || poBox.test(address) ? address : '';
    }

    function getValidPostalCode(text) {
        const postalCode = text.replace(/\s+/g, '').toUpperCase();
        return /^[ABCEGHJ-NPRSTVXY]\d[ABCEGHJ-NPRSTV-Z]\d[ABCEGHJ-NPRSTV-Z]\d$/.test(postalCode)
            ? postalCode
            : '';
    }

    function addAddressMapButton(textNode) {
        const text = textNode.nodeValue || '';
        const postalElement = textNode.parentElement?.closest(
            '[ng-show="ctrl.contact.address.postal"]'
        );
        const address = postalElement
            ? getValidPostalCode(text)
            : getValidAddress(text);
        const controls = getFollowingControls(textNode);
        const existing = controls.find(control =>
            control.dataset.dealerSocketMapsLink === 'true');
        const existingCopy = controls.find(control =>
            control.dataset.dealerSocketAddressCopy === 'true');
        if (!address) {
            existing?.remove();
            existingCopy?.remove();
            return;
        }
        if (existing) {
            existing.href =
                `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`;
            existing.title = `Search Google Maps for ${address}`;
            keepControlVisible(existing, textNode, 34);
        } else {
            const range = textNode.ownerDocument.createRange();
            range.setStart(textNode, textNode.length);
            range.collapse(true);
            const mapsLink = createMapsLink(textNode.ownerDocument, address);
            range.insertNode(mapsLink);
            keepControlVisible(mapsLink, textNode, 34);
        }

        if (existingCopy) {
            existingCopy.dataset.copyValue = address;
            keepControlVisible(existingCopy, textNode);
            return;
        }

        const copyButton = createCopyButton(
            textNode.ownerDocument,
            address,
            'address',
            'dealerSocketAddressCopy'
        );
        const mapsLink = getFollowingControls(textNode).find(control =>
            control.dataset.dealerSocketMapsLink === 'true');
        if (mapsLink) {
            mapsLink.after(copyButton);
        } else {
            const range = textNode.ownerDocument.createRange();
            range.setStart(textNode, textNode.length);
            range.collapse(true);
            range.insertNode(copyButton);
        }
        keepControlVisible(copyButton, textNode);
    }

    function processNameCopyNode(node) {
        const selector = 'span[name="editName"]';
        const candidates = new Set();
        if (node.nodeType === Node.TEXT_NODE) {
            const nameElement = node.parentElement?.closest(selector);
            if (nameElement) candidates.add(nameElement);
        } else if (node.nodeType === Node.ELEMENT_NODE) {
            if (node.matches(selector)) candidates.add(node);
            node.querySelectorAll(selector).forEach(element => candidates.add(element));
        } else if (node.querySelectorAll) {
            node.querySelectorAll(selector).forEach(element => candidates.add(element));
        }
        candidates.forEach(addNameCopyButton);
    }

    function processStockCopyNode(node) {
        const selector = 'div[name="stockNumber"]';
        const candidates = new Set();
        const element = node.nodeType === Node.TEXT_NODE ? node.parentElement : node;
        if (element?.closest) {
            const stockElement = element.closest(selector);
            if (stockElement) candidates.add(stockElement);
        }
        if (node.querySelectorAll) {
            node.querySelectorAll(selector).forEach(stockElement => candidates.add(stockElement));
        }
        for (const stockElement of candidates) {
            if (stockElement.closest(ignoredPhoneElements)) continue;
            const clone = stockElement.cloneNode(true);
            clone.querySelectorAll(
                '.item-heading, [data-dealer-socket-stock-copy], [data-dealer-socket-stock-search]'
            )
                .forEach(element => element.remove());
            const stock = clone.textContent.trim().replace(/-NEW$/i, '');
            const button = stockElement.querySelector('[data-dealer-socket-stock-copy="true"]');
            let search = stockElement.querySelector('[data-dealer-socket-stock-search="true"]');
            if (!stock) {
                button?.remove();
                search?.remove();
            } else {
                if (button) {
                    button.dataset.copyValue = stock;
                } else {
                    stockElement.appendChild(createCopyButton(
                        stockElement.ownerDocument, stock, 'stock number', 'dealerSocketStockCopy'
                    ));
                }
                if (!search) {
                    search = stockElement.ownerDocument.createElement('a');
                    search.dataset.dealerSocketStockSearch = 'true';
                    search.target = '_blank';
                    search.rel = 'noopener noreferrer';
                    search.textContent = 'SITE';
                    search.style.cssText = `${buttonStyle}margin-left:4px;`;
                    stockElement.appendChild(search);
                }
                search.href = inventorySearchUrl(stockElement.ownerDocument, stock);
                search.title = `Search inventory for stock ${stock}`;
                search.setAttribute('aria-label', `Search inventory for stock ${stock}`);
            }
        }
    }

    function getBlockTextNodes(block) {
        const walker = block.ownerDocument.createTreeWalker(block, NodeFilter.SHOW_TEXT, {
            acceptNode(textNode) {
                const parent = textNode.parentElement;
                return parent && !parent.closest(ignoredPhoneElements) &&
                    getPhoneBlock(parent) === block
                    ? NodeFilter.FILTER_ACCEPT
                    : NodeFilter.FILTER_REJECT;
            }
        });
        const textNodes = [];
        let textNode;
        while ((textNode = walker.nextNode())) textNodes.push(textNode);
        return textNodes;
    }

    function processPhoneNode(node) {
        if (node.nodeType !== Node.TEXT_NODE &&
            node.nodeType !== Node.ELEMENT_NODE &&
            node.nodeType !== Node.DOCUMENT_NODE &&
            node.nodeType !== Node.DOCUMENT_FRAGMENT_NODE) return;
        processNameCopyNode(node);
        processStockCopyNode(node);
        if (node.nodeType === Node.ELEMENT_NODE &&
            node.closest(ignoredPhoneElements)) return;

        const doc = node.nodeType === Node.DOCUMENT_NODE ? node : node.ownerDocument;
        addEmailCopyButtonsToLinks(node);
        const blocks = new Set();
        if (node.nodeType === Node.TEXT_NODE) {
            if (node.parentElement && !node.parentElement.closest(ignoredPhoneElements)) {
                blocks.add(getPhoneBlock(node.parentElement));
            }
        } else {
            const walker = doc.createTreeWalker(node, NodeFilter.SHOW_TEXT, {
                acceptNode(textNode) {
                    const parent = textNode.parentElement;
                    return parent && !parent.closest(ignoredPhoneElements)
                        ? NodeFilter.FILTER_ACCEPT
                        : NodeFilter.FILTER_REJECT;
                }
            });
            let textNode;
            while ((textNode = walker.nextNode())) {
                blocks.add(getPhoneBlock(textNode.parentElement));
            }
        }

        for (const block of blocks) {
            const textNodes = getBlockTextNodes(block);
            textNodes.forEach(addAddressMapButton);
            addPhoneLinks(textNodes);
            const currentTextNodes = getBlockTextNodes(block);
            addVinLinks(currentTextNodes);
            addEmailCopyButtons(getBlockTextNodes(block));
        }
    }

    function observePhoneDocument(doc) {
        if (observedDocuments.has(doc) || !doc.body) return;
        observedDocuments.add(doc);
        doc.querySelectorAll('button[data-dealer-socket-name-copy="true"]')
            .forEach(button => button.remove());
        doc.addEventListener('click', event => {
            handleInjectedControlClick(event, doc);
        }, true);
        processPhoneNode(doc.body);

        const Observer = doc.defaultView?.MutationObserver || MutationObserver;
        const observer = new Observer(mutations => {
            for (const mutation of mutations) {
                if (mutation.type === 'characterData') {
                    processPhoneNode(mutation.target);
                } else {
                    processStockCopyNode(mutation.target);
                    for (const node of mutation.addedNodes) {
                        processPhoneNode(node);
                        if (node.nodeType === Node.ELEMENT_NODE) {
                            observePhoneFrames(node);
                        }
                    }
                }
            }
        });
        observer.observe(doc.body, {
            childList: true,
            characterData: true,
            subtree: true
        });
        observePhoneFrames(doc);
    }

    function observePhoneFrames(root) {
        if (!root.querySelectorAll) return;
        const frames = [...root.querySelectorAll('iframe')];
        if (root.nodeType === Node.ELEMENT_NODE && root.matches('iframe')) {
            frames.push(root);
        }
        for (const frame of frames) {
            if (observedFrames.has(frame)) continue;
            observedFrames.add(frame);

            const attachFrameObserver = () => {
                try {
                    const frameDoc = frame.contentDocument;
                    if (frameDoc) observePhoneDocument(frameDoc);
                } catch (error) {
                    console.debug('DealerSocket phone links: frame is not same-origin');
                }
            };
            frame.addEventListener('load', attachFrameObserver);
            attachFrameObserver();
        }
    }

    function startPhoneObserver() {
        if (document.body) {
            observePhoneDocument(document);
        } else {
            document.addEventListener('DOMContentLoaded', () => {
                observePhoneDocument(document);
            }, { once: true });
        }
    }

    startPhoneObserver();

    function isDealerSocketOrigin(origin) {
        try {
            const hostname = new URL(origin).hostname;
            return hostname === 'dealersocket.com' ||
                hostname.endsWith('.dealersocket.com');
        } catch (error) {
            return false;
        }
    }

    window.addEventListener('message', event => {
        if (!isDealerSocketOrigin(event.origin) ||
            event.data?.type !== messageType ||
            typeof event.data.term !== 'string') {
            return;
        }

        if (event.data.completed === true) {
            const fromChild = [...document.querySelectorAll('iframe')]
                .some(frame => frame.contentWindow === event.source);
            if (event.source !== window.parent && !fromChild) return;
            if (pendingSearchTerm && pendingSearchTerm !== event.data.term) return;
            finishSearch(event.data.term);
            return;
        }
        const saved = getSavedSearch();
        if (event.source !== window.parent ||
            completedSearchTerm === event.data.term ||
            (saved?.completed && saved.term === event.data.term)) {
            return;
        }

        parentOrigin = event.origin;
        completedSearchTerm = null;
        pendingSearchTerm = event.data.term;
        sessionStorage.setItem(storageKey, JSON.stringify({
            term: pendingSearchTerm,
            savedAt: Date.now()
        }));
        startSearchPolling();
    });

    function relaySearchMessage(data) {
        for (const frame of document.querySelectorAll('iframe')) {
            try {
                const targetOrigin = new URL(frame.src, window.location.href).origin;
                if (isDealerSocketOrigin(targetOrigin)) {
                    frame.contentWindow?.postMessage(data, targetOrigin);
                }
            } catch (error) {
                console.warn('DealerSocket auto search: could not relay to CRM frame', error);
            }
        }
    }

    function finishSearch(term) {
        if (completedSearchTerm === term) return;
        if (searchStabilization) {
            for (const doc of searchStabilization.documents) {
                for (const type of ['pointerdown', 'keydown', 'input']) {
                    doc.removeEventListener(type, stopForUserActivity, true);
                }
            }
            searchStabilization = null;
        }
        completedSearchTerm = term;
        pendingSearchTerm = null;
        sessionStorage.setItem(storageKey, JSON.stringify({
            term,
            savedAt: Date.now(),
            completed: true
        }));
        if (timer !== null) {
            clearInterval(timer);
            timer = null;
        }
        const message = { type: messageType, term, completed: true };
        relaySearchMessage(message);
        if (window.parent !== window && parentOrigin) {
            window.parent.postMessage(message, parentOrigin);
        }
    }

    function stopForUserActivity(event) {
        if (event.isTrusted && pendingSearchTerm) finishSearch(pendingSearchTerm);
    }

    function searchRoute(inputWindow) {
        return inputWindow.location.pathname + inputWindow.location.hash.split('?')[0];
    }

    function findSearchInput() {
        const documents = [];
        const frameOrigins = [];
        const seenWindows = new Set();
        let currentWindow = window;

        while (currentWindow && !seenWindows.has(currentWindow)) {
            seenWindows.add(currentWindow);
            try {
                if (currentWindow.document) documents.push(currentWindow.document);
                if (currentWindow === currentWindow.parent) break;
                currentWindow = currentWindow.parent;
            } catch (error) {
                break;
            }
        }

        const pendingRoots = [...documents];
        const seenRoots = new Set();

        while (pendingRoots.length > 0) {
            const root = pendingRoots.pop();
            if (!root || seenRoots.has(root)) continue;
            seenRoots.add(root);

            const input = [...root.querySelectorAll('#searchTermAll')].find(element =>
                element.tagName === 'INPUT' && !element.disabled && element.getClientRects().length);
            if (input) {
                return { input, frameOrigins, documents };
            }

            for (const element of root.querySelectorAll('*')) {
                if (element.shadowRoot) pendingRoots.push(element.shadowRoot);
                if (element.tagName !== 'IFRAME') continue;

                try {
                    if (element.contentDocument) {
                        pendingRoots.push(element.contentDocument);
                    } else {
                        frameOrigins.push(
                            new URL(element.src, window.location.href).origin
                        );
                    }
                } catch (error) {
                    try {
                        frameOrigins.push(new URL(element.src, window.location.href).origin);
                    } catch (urlError) {
                        frameOrigins.push('unreadable iframe origin');
                    }
                }
            }
        }
        return { input: null, frameOrigins, documents };
    }

    function tryPopulate() {
        const searchTerm = pendingSearchTerm || getSearchTerm();
        if (!searchTerm) return false;
        pendingSearchTerm = searchTerm;

        const { input, documents } = findSearchInput();
        if (!input) return false;
        const inputWindow = input.ownerDocument.defaultView;
        if (!inputWindow) return false;
        if (searchStabilization && input.ownerDocument !== searchStabilization.document) return false;

        if (input.value !== searchTerm) {
            input.focus();
            const valueSetter = Object.getOwnPropertyDescriptor(
                inputWindow.HTMLInputElement.prototype,
                'value'
            )?.set;

            if (valueSetter) valueSetter.call(input, searchTerm);
            else input.value = searchTerm;
            input.dispatchEvent(new inputWindow.Event('input', { bubbles: true }));
            input.dispatchEvent(new inputWindow.Event('change', { bubbles: true }));
            input.blur();
        }

        if (!searchStabilization) {
            searchStabilization = {
                document: input.ownerDocument,
                documents: [...new Set([...documents, input.ownerDocument])],
                window: inputWindow,
                route: searchRoute(inputWindow),
                deadline: Date.now() + 3000
            };
            for (const doc of searchStabilization.documents) {
                for (const type of ['pointerdown', 'keydown', 'input']) {
                    doc.addEventListener(type, stopForUserActivity, true);
                }
            }
            console.info('DealerSocket auto search: field ready');
        }
        return true;
    }

    function startSearchPolling() {
        if (timer !== null) return;
        let attempts = 0;
        timer = setInterval(() => {
            attempts++;
            if (searchStabilization) {
                let currentRoute;
                try {
                    currentRoute = searchRoute(searchStabilization.window);
                } catch (error) {
                    console.warn('DealerSocket auto search: search frame became inaccessible.');
                    finishSearch(pendingSearchTerm);
                    return;
                }
                if (currentRoute !== searchStabilization.route) {
                    finishSearch(pendingSearchTerm);
                    return;
                }
                if (Date.now() >= searchStabilization.deadline) {
                    const { input } = findSearchInput();
                    if (!input || input.ownerDocument !== searchStabilization.document ||
                        input.value !== pendingSearchTerm) {
                        console.warn('DealerSocket auto search: the field did not retain the search term.');
                    }
                    finishSearch(pendingSearchTerm);
                    return;
                }
            }
            const saved = getSavedSearch();
            if (saved?.completed && saved.term === pendingSearchTerm) {
                finishSearch(saved.term);
                return;
            }
            if (!pendingSearchTerm) pendingSearchTerm = getSearchTerm();
            if (pendingSearchTerm) {
                relaySearchMessage({ type: messageType, term: pendingSearchTerm });
            }

            const inputFound = tryPopulate();
            if (attempts >= 120 && timer !== null && !searchStabilization) {
                clearInterval(timer);
                timer = null;
                if (!inputFound && pendingSearchTerm) {
                    const { frameOrigins } = findSearchInput();
                    console.error('DealerSocket auto search: timed out', {
                        hasSearchTerm: true,
                        inputFound: false,
                        frameOrigins,
                        currentOrigin: window.location.origin,
                        isTopFrame: window === window.top
                    });
                }
            }
        }, 1000);
    }

    startSearchPolling();

})();