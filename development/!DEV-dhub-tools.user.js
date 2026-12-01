// ==UserScript==
// @name         !DEV dhub tools
// @namespace    http://tampermonkey.net/
// @version      1.20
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
    const buttonStyle =
        'display:inline-block;padding:3px;border:0;border-radius:3px;background:#2d6cdf;' +
        'color:#fff;font:normal 8px Verdana,sans-serif;line-height:1;text-transform:uppercase;' +
        'text-decoration:none;vertical-align:middle;cursor:pointer;white-space:nowrap;';
    const nameElementId = 'mb-edit-contact-name-text';
    const processedPhoneTextNodes = new WeakSet();
    const skippedPhoneElements =
        'a, button, input, select, textarea, script, style, noscript, option, iframe, ' +
        '[contenteditable]:not([contenteditable="false"]), [role="textbox"]';

    function startInboxSearch() {
        if (!/^\/inbox\/?$/.test(window.location.pathname)) return;
        const searchTerm = new URLSearchParams(window.location.search).get('dhsearch');
        if (!searchTerm) return;

        let openedSearch = false;
        let attempts = 0;
        const timer = window.setInterval(() => {
            attempts++;
            const input = document.querySelector('#mb-nc-contact-name');
            if (input && input.getClientRects().length && !input.disabled) {
                const setter = Object.getOwnPropertyDescriptor(
                    window.HTMLInputElement.prototype, 'value'
                )?.set;
                if (!setter) {
                    window.clearInterval(timer);
                    console.error('DemandHub search: could not set the new conversation contact field.');
                    return;
                }
                setter.call(input, searchTerm);
                input.dispatchEvent(new Event('input', { bubbles: true }));
                input.dispatchEvent(new Event('change', { bubbles: true }));
                window.clearInterval(timer);

                const url = new URL(window.location.href);
                if (url.searchParams.get('dhsearch') === searchTerm) {
                    url.searchParams.delete('dhsearch');
                    window.history.replaceState(window.history.state, '', url.href);
                }
                return;
            }

            if (!openedSearch) {
                const createButton = document.getElementById('mb-create-new-conversation');
                if (createButton) {
                    createButton.click();
                    openedSearch = true;
                }
            }
            if (attempts >= 120) {
                window.clearInterval(timer);
                console.error('DemandHub search: timed out waiting for the new conversation contact field.');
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
        link.textContent = 'CALL';
        link.style.cssText = `${buttonStyle}margin-left:4px;`;
        return link;
    }

    function createCopyButton(value, label = 'phone number') {
        const button = document.createElement('button');
        button.type = 'button';
        button.title = `Copy ${label}`;
        button.setAttribute('aria-label', `Copy ${label}`);
        button.textContent = 'COPY';
        button.style.cssText = `${buttonStyle}margin-left:3px;`;
        button.addEventListener('click', async event => {
            event.stopPropagation();
            try {
                await navigator.clipboard.writeText(button.dataset.copyValue);
                button.textContent = '✓';
                button.title = `Copied ${label}`;
                window.setTimeout(() => {
                    if (button.isConnected) {
                        button.textContent = 'COPY';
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
