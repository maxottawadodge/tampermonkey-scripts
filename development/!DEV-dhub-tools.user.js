// ==UserScript==
// @name         !DEV dhub tools
// @namespace    http://tampermonkey.net/
// @version      1.24
// @updateURL   https://raw.githubusercontent.com/maxottawadodge/tampermonkey-scripts/main/development/!DEV-dhub-tools.user.js
// @downloadURL https://raw.githubusercontent.com/maxottawadodge/tampermonkey-scripts/main/development/!DEV-dhub-tools.user.js
// @description  Add copy-name, DealerSocket search, and click-to-call tools in DemandHub
// @match        https://app.demandhub.co/*
// @run-at       document-start
// @grant        none
// ==/UserScript==

(function() {
    'use strict';

    const phoneRegex =
        /(^|[^\d])(\+\d{1,3}[ .-]?(?:\(\d{3}\)|\d{3})[-.\s]?\d{3}[-.\s]?\d{4}|(?:\(\d{3}\)|\d{3})[-.\s]?\d{3}[-.\s]?\d{4})(?!\d)/;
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
    const nameElementId = 'mb-edit-contact-name-text';
    const processedPhoneTextNodes = new WeakSet();
    const skippedPhoneElements =
        'a, button, input, select, textarea, script, style, noscript, option, iframe, ' +
        '[contenteditable]:not([contenteditable="false"]), [role="textbox"]';

    function startInboxSearch() {
        if (!/^\/inbox\/?$/.test(window.location.pathname)) return;
        const params = new URLSearchParams(window.location.search);
        const searchTerm = params.get('dhsearch');
        if (!searchTerm) return;
        const name = params.get('dhname');

        let openedSearch = false;
        let stage = 'phone';
        let attempts = 0;
        const visible = element => element && element.getClientRects().length && !element.disabled;
        function setInput(input, value) {
            const setter = Object.getOwnPropertyDescriptor(
                window.HTMLInputElement.prototype, 'value'
            )?.set;
            if (!setter) {
                window.clearInterval(timer);
                console.error('DemandHub search: could not set the contact field.');
                return false;
            }
            setter.call(input, value);
            input.dispatchEvent(new Event('input', { bubbles: true }));
            input.dispatchEvent(new Event('change', { bubbles: true }));
            return true;
        }
        function finish() {
            window.clearInterval(timer);
            const url = new URL(window.location.href);
            if (url.searchParams.get('dhsearch') === searchTerm &&
                url.searchParams.get('dhname') === name) {
                url.searchParams.delete('dhsearch');
                url.searchParams.delete('dhname');
                window.history.replaceState(window.history.state, '', url.href);
            }
        }
        const timer = window.setInterval(() => {
            attempts++;
            if (stage === 'phone') {
                const input = document.querySelector('#mb-nc-contact-name');
                if (visible(input)) {
                    if (!setInput(input, searchTerm)) return;
                    if (!name) {
                        finish();
                        return;
                    }
                    stage = 'create';
                    attempts = 0;
                } else if (!openedSearch) {
                    const createButton = document.getElementById('mb-create-new-conversation');
                    if (createButton) {
                        createButton.click();
                        openedSearch = true;
                    }
                }
            } else if (stage === 'create') {
                const createContact = document.getElementById('create-new-contact');
                if (visible(createContact)) {
                    createContact.click();
                    stage = 'name';
                    attempts = 0;
                }
            } else {
                const input = document.getElementById('mb-nc-phone-or-email');
                if (visible(input)) {
                    if (setInput(input, name)) finish();
                    return;
                }
            }
            if (attempts >= 120) {
                window.clearInterval(timer);
                console.error(`DemandHub search: timed out waiting for the ${stage} step.`);
            }
        }, 250);
    }

    function createSearchLink(phone) {
        const link = document.createElement('a');
        link.dataset.dealersocketSearch = '1';
        link.href =
            'https://bb.dealersocket.com/#/crm/search?dssearch=' +
            encodeURIComponent(phone);
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.title = 'Search in DealerSocket';
        link.setAttribute('aria-label', 'Search in DealerSocket');
        link.style.cssText = `${buttonStyle}margin-left:5px;`;
        link.textContent = 'DSOCKET';
        return link;
    }

    function createPhoneLink(phone) {
        const link = document.createElement('a');
        const digits = phone.replace(/\D/g, '');
        link.href = `tel:${phone.startsWith('+') ? '+' : ''}${digits}`;
        link.title = `Call ${phone}`;
        link.setAttribute('aria-label', `Call ${phone}`);
        link.appendChild(createIcon(document, 'call'));
        link.style.cssText = `${makeButtonStyle(buttonColors.call)}margin-left:4px;`;
        return link;
    }

    function createCopyButton(value, label = 'phone number') {
        const button = document.createElement('button');
        button.type = 'button';
        button.title = `Copy ${label}`;
        button.setAttribute('aria-label', `Copy ${label}`);
        button.appendChild(createIcon(document, 'copy'));
        button.style.cssText = `${makeButtonStyle(buttonColors.copy)}margin-left:4px;`;
        button.addEventListener('click', async event => {
            event.stopPropagation();
            try {
                await navigator.clipboard.writeText(button.dataset.copyValue);
                button.textContent = '✓';
                button.title = `Copied ${label}`;
                window.setTimeout(() => {
                    if (button.isConnected) {
                        button.replaceChildren(createIcon(document, 'copy'));
                        button.title = `Copy ${label}`;
                    }
                }, 1000);
            } catch (error) {
                console.error(`Could not copy ${label} to clipboard:`, error);
            }
        });

        button.dataset.copyValue = value;
        return button;
    }

    function getNameValue(element) {
        if (element.matches('input, textarea')) return element.value.trim();

        const clone = element.cloneNode(true);
        clone.querySelector('[data-demand-hub-name-copy="true"]')?.remove();
        const value = clone.innerText || clone.textContent;
        return (value || '').replace(/\s+/g, ' ').trim();
    }

    function addNameCopyButton() {
        const nameElement = document.getElementById(nameElementId);
        if (!nameElement || !nameElement.parentNode) return;

        const name = getNameValue(nameElement);
        if (!name) return;

        let existingButton;
        if (nameElement.matches('input, textarea')) {
            const nextElement = nameElement.nextElementSibling;
            if (nextElement?.matches('[data-demand-hub-name-copy="true"]')) {
                existingButton = nextElement;
            }
        } else {
            existingButton = nameElement.querySelector(
                '[data-demand-hub-name-copy="true"]'
            );
        }
        if (existingButton) {
            existingButton.dataset.copyValue = name;
            return;
        }

        const button = createCopyButton(name, 'name');
        button.dataset.demandHubNameCopy = 'true';
        if (nameElement.matches('input, textarea')) {
            nameElement.insertAdjacentElement('afterend', button);
        } else {
            nameElement.appendChild(button);
        }
    }

    function linkPhoneText(textNode) {
        if (processedPhoneTextNodes.has(textNode)) return;

        const parent = textNode.parentElement;
        if (!parent || parent.isContentEditable || parent.closest(skippedPhoneElements)) return;

        const text = textNode.nodeValue || '';
        const match = text.match(phoneRegex);
        if (!match) return;

        const phone = match[2];
        const start = match.index + match[1].length;
        const end = start + phone.length;
        const fragment = document.createDocumentFragment();

        if (start > 0) fragment.appendChild(document.createTextNode(text.slice(0, start)));

        const phoneText = document.createTextNode(phone);
        processedPhoneTextNodes.add(phoneText);
        fragment.appendChild(phoneText);
        fragment.appendChild(createPhoneLink(phone));
        if (parent.closest('.mb-thread-header')) {
            fragment.appendChild(createSearchLink(phone));
        }
        fragment.appendChild(createCopyButton(phone));

        if (end < text.length) fragment.appendChild(document.createTextNode(text.slice(end)));
        textNode.replaceWith(fragment);
    }

    function processNode(node) {
        if (node.nodeType === Node.TEXT_NODE) {
            linkPhoneText(node);
            addNameCopyButton();
            return;
        }

        if (node.nodeType !== Node.ELEMENT_NODE &&
            node.nodeType !== Node.DOCUMENT_NODE) return;

        addNameCopyButton();
        const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
        const textNodes = [];
        let textNode;
        while ((textNode = walker.nextNode())) {
            textNodes.push(textNode);
        }
        for (const candidate of textNodes) linkPhoneText(candidate);
    }

    function startObserving() {
        processNode(document.body);

        const observer = new MutationObserver(mutations => {
            for (const mutation of mutations) {
                if (mutation.type === 'characterData') {
                    processNode(mutation.target);
                    continue;
                }
                for (const node of mutation.addedNodes) processNode(node);
            }
        });
        observer.observe(document.body, {
            childList: true,
            characterData: true,
            subtree: true
        });

        window.addEventListener('popstate', () => processNode(document.body));
        window.addEventListener('hashchange', () => processNode(document.body));
    }

    if (document.body) {
        startObserving();
    } else {
        document.addEventListener('DOMContentLoaded', startObserving, { once: true });
    }
    startInboxSearch();
})();
