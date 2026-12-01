// ==UserScript==
// @name         !DEV Marketplace Autofill
// @namespace    http://tampermonkey.net/
// @version      1.38
// @updateURL    https://raw.githubusercontent.com/maxottawadodge/tampermonkey-scripts/main/development/!DEV-marketplace-autofill.user.js
// @downloadURL  https://raw.githubusercontent.com/maxottawadodge/tampermonkey-scripts/main/development/!DEV-marketplace-autofill.user.js
// @description  Autofill Facebook Marketplace vehicle listings from copied spreadsheet rows
// @match        https://www.facebook.com/marketplace/*
// @grant        none
// ==/UserScript==

(function () {
    'use strict';

    const panelId = 'dev-marketplace-autofill';
    let panelUrl;
    const scraperHeaders = [
        'Status',
        'Listed On',
        'Mrkt',
        'Stock',
        'Vehicle Type',
        'URL',
        'Year',
        'Make',
        'Model',
        'Trim',
        'Mileage',
        'Price',
        'Body Style',
        'Ext',
        'Ext Long',
        'Int',
        'Int Long',
        'Fuel Type',
        'Transmission',
        'Description',
        'VIN',
        'Condition',
        'Scraped On',
        'Listing ID'
    ];
    const supportedColumnCounts = [scraperHeaders.length - 1, scraperHeaders.length];
    const fuelTypes = [
        'Diesel',
        'Electric',
        'Gasoline',
        'Flex',
        'Hybrid',
        'Petrol',
        'Plug-in hybrid',
        'Other'
    ];

    function normalize(value) {
        return (value || '').replace(/\s+/g, ' ').trim().toLowerCase();
    }

    function normalizeFuelType(value) {
        const normalized = normalize(value);
        if (normalized === 'gas') return 'Gasoline';
        return fuelTypes.find(option => normalize(option) === normalized) ||
            (normalized ? 'Other' : '');
    }

    function normalizeTransmission(value) {
        const normalized = normalize(value);
        return /\bmanual\b/.test(normalized) && !/\b(?:automatic|cvt|automated)\b/.test(normalized)
            ? 'Manual'
            : 'Automatic';
    }

    function getCellText(cell) {
        function getNodeText(node) {
            if (node.nodeType === Node.TEXT_NODE) return node.nodeValue || '';
            if (!(node instanceof Element)) return '';
            if (node.tagName === 'BR') return '\n';

            const text = [...node.childNodes].map(getNodeText).join('');
            return ['DIV', 'LI', 'P'].includes(node.tagName)
                ? `\n${text}\n`
                : text;
        }

        return getNodeText(cell).replace(/^\n+|\n+$/g, '').trim();
    }

    function parseTsv(text) {
        const rows = [];
        let row = [];
        let value = '';
        let quoted = false;

        for (let index = 0; index < text.length; index++) {
            const character = text[index];
            if (character === '"') {
                if (quoted && text[index + 1] === '"') {
                    value += '"';
                    index++;
                } else {
                    quoted = !quoted;
                }
            } else if (character === '\t' && !quoted) {
                row.push(value);
                value = '';
            } else if ((character === '\n' || character === '\r') && !quoted) {
                if (character === '\r' && text[index + 1] === '\n') index++;
                row.push(value);
                if (row.some(cell => cell.trim())) rows.push(row);
                row = [];
                value = '';
            } else {
                value += character;
            }
        }

        row.push(value);
        if (row.some(cell => cell.trim())) rows.push(row);
        if (quoted) throw new Error('The copied row has an unmatched quote.');
        return rows;
    }

    function parseHtmlTable(html) {
        const clipboardDocument = new DOMParser().parseFromString(html, 'text/html');

        for (const table of clipboardDocument.querySelectorAll('table')) {
            const tableRows = [...table.querySelectorAll('tr')]
                .map(row => [...row.cells])
                .filter(row => row.length);
            const headerIndex = tableRows.findIndex(row => {
                const headers = row.map(cell => normalize(cell.textContent));
                return headers.includes('status') &&
                    headers.includes('year') &&
                    headers.includes('make') &&
                    headers.includes('model');
            });

            if (headerIndex !== -1) {
                const headers = tableRows[headerIndex]
                    .map(getCellText);
                return [
                    headers,
                    ...tableRows.slice(headerIndex + 1)
                        .filter(row => row.some(cell => cell.textContent.trim()))
                        .map(row => row.map((cell, index) => {
                            const header = normalize(headers[index]);
                            const link = cell.querySelector('a[href]');
                            return link && ['listed on', 'mrkt', 'url'].includes(header)
                                ? link.href
                                : getCellText(cell);
                        }))
                ];
            }

            const dataRow = tableRows.find(row => supportedColumnCounts.includes(row.length));
            if (dataRow) {
                return [dataRow.map((cell, index) => {
                    const link = cell.querySelector('a[href]');
                    return link && (index === 1 || index === 2 || index === 5)
                        ? link.href
                        : getCellText(cell);
                })];
            }
        }

        return null;
    }

    function serializeTsv(rows) {
        return rows.map(row => row.map(value => {
            const cell = String(value).replace(/"/g, '""');
            return /["\t\r\n]/.test(cell) ? `"${cell}"` : cell;
        }).join('\t')).join('\n');
    }

    async function readClipboard() {
        const clipboard = navigator.clipboard;
        if (typeof clipboard.read !== 'function') return clipboard.readText();

        const items = await clipboard.read();
        let plainText = '';
        for (const item of items) {
            if (item.types.includes('text/html')) {
                const html = await (await item.getType('text/html')).text();
                const rows = parseHtmlTable(html);
                if (rows) return serializeTsv(rows);
            }
            if (!plainText && item.types.includes('text/plain')) {
                plainText = await (await item.getType('text/plain')).text();
            }
        }
        return plainText || clipboard.readText();
    }

    function trimTrailingEmptyCells(row) {
        const trimmed = [...row];
        while (trimmed.length && !trimmed[trimmed.length - 1].trim()) {
            trimmed.pop();
        }
        return trimmed;
    }

    function prepareMarketplaceDescription(description, stock, priceText) {
        description = description.trim();
        if (!description) throw new Error('The copied vehicle row needs a description.');

        const normalizedPrice = String(priceText).replace(/[, $]/g, '').trim();
        const price = Number(normalizedPrice);
        if (!/^-?\d+(?:\.\d{1,2})?$/.test(normalizedPrice) ||
            !Number.isFinite(price) || price <= 0 ||
            !Number.isSafeInteger(Math.round(price * 100))) {
            throw new Error('The copied vehicle row needs a valid price.');
        }

        const priceLines = description.match(/^Price[ \t]*:[^\r\n]*$/gim) || [];
        const recognizedPrice = /^Price:[ \t]*(?:\$[ \t]*[\d,]+(?:\.\d{1,2})?|Contact us for pricing)[ \t]+plus tax and licensing\.\r?$/im;
        if (priceLines.length > 1 || (priceLines.length && !recognizedPrice.test(description))) {
            throw new Error('The description has an unrecognized or duplicate price line. Remove it before autofilling.');
        }

        const contact = /(^|\r?\n)(For more information or to schedule a test drive, contact us at:)/i;
        if (/^R/i.test(stock.trim()) &&
            !/^[ \t]*Previously used as a daily rental\.?[ \t]*\r?$/im.test(description)) {
            const anchor = priceLines.length ? /(^|\r?\n)(Price[ \t]*:[^\r\n]*)/i : contact;
            if (anchor.test(description)) {
                description = description.replace(anchor, (match, lineBreak, heading) =>
                    `${lineBreak}Previously used as a daily rental\n.\n${heading}`
                );
            } else {
                description += '\n\nPreviously used as a daily rental';
            }
        }

        const priceLine = `Price: $${formatMarketplacePrice(price)} plus tax and licensing.`;
        if (priceLines.length) return description.replace(recognizedPrice, priceLine);
        if (contact.test(description)) {
            return description.replace(contact, (match, lineBreak, heading) =>
                `${lineBreak}${priceLine}\n.\n${heading}`
            );
        }
        return `${description}\n\n${priceLine}`;
    }

    function formatMarketplacePrice(price) {
        price = Number(price);
        return price.toLocaleString('en-CA', {
            minimumFractionDigits: Number.isInteger(price) ? 0 : 2,
            maximumFractionDigits: 2
        });
    }

    function getVehicleFromClipboard(text) {
        const rows = parseTsv(text);
        if (!rows.length) throw new Error('The clipboard is empty.');

        let values;
        const headerRow = trimTrailingEmptyCells(rows[0]);
        const firstRowHeaders = headerRow.map(value => normalize(value));
        if (
            firstRowHeaders.includes('status') &&
            firstRowHeaders.includes('year') &&
            firstRowHeaders.includes('make') &&
            firstRowHeaders.includes('model')
        ) {
            if (rows.length !== 2) {
                throw new Error('Copy exactly one vehicle row, with its header row if included.');
            }
            const dataRow = trimTrailingEmptyCells(rows[1]);
            if (
                !supportedColumnCounts.includes(headerRow.length) ||
                dataRow.length > headerRow.length
            ) {
                throw new Error('Copy exactly one 23- or 24-column scraper row, with its header row.');
            }
            const headerIndexes = new Map(
                headerRow.map((header, index) => [normalize(header), index])
            );
            values = Object.fromEntries(
                scraperHeaders.map((header, index) => {
                    const columnIndex = headerIndexes.get(normalize(header));
                    return [
                        header,
                        columnIndex === undefined ? '' : dataRow[columnIndex] || ''
                    ];
                })
            );
        } else {
            const dataRow = trimTrailingEmptyCells(rows[0]);
            if (
                rows.length !== 1 ||
                rows[0].length < supportedColumnCounts[0] ||
                dataRow.length > scraperHeaders.length
            ) {
                throw new Error('Copy exactly one 23- or 24-column scraper row without the header.');
            }
            values = Object.fromEntries(
                scraperHeaders.map((header, index) => [header, dataRow[index] || ''])
            );
        }

        return {
            vehicleType: /^commercial\/industrial$/i.test(
                (values['Vehicle Type'] || '').trim()
            ) ? 'Commercial/Industrial' : 'Car/Truck',
            location: 'Ottawa, Ontario',
            year: values.Year.trim(),
            make: values.Make.trim(),
            model: [values.Model, values.Trim].map(value => value.trim())
                .filter(Boolean).join(' '),
            bodyStyle: (values['Body Style'] || '').trim(),
            mileage: values.Mileage.replace(/\D/g, ''),
            price: String(values.Price).replace(/[, $]/g, '').trim(),
            marketplaceUrl: values.Mrkt.trim(),
            exteriorColor: values.Ext.trim(),
            interiorColor: /^other$/i.test(values.Int.trim())
                ? 'Black'
                : values.Int.trim(),
            condition: 'Excellent',
            fuelType: normalizeFuelType(values['Fuel Type']),
            transmission: normalizeTransmission(values.Transmission),
            description: prepareMarketplaceDescription(values.Description, values.Stock, values.Price)
        };
    }

    function marketplaceListingId(value) {
        let url;
        try {
            url = new URL(value);
        } catch (error) {
            return null;
        }
        if (url.protocol !== 'https:' ||
            !['facebook.com', 'www.facebook.com', 'm.facebook.com'].includes(url.hostname) ||
            url.port || url.username || url.password) return null;

        const item = url.pathname.match(/^\/marketplace\/item\/(\d+)\/?$/);
        if (item) {
            const ids = url.searchParams.getAll('listing_id');
            return ids.length === 0 || (ids.length === 1 && ids[0] === item[1])
                ? item[1] : null;
        }
        if (/^\/marketplace\/edit\/?$/.test(url.pathname)) {
            const ids = url.searchParams.getAll('listing_id');
            if (ids.length === 1 && /^\d+$/.test(ids[0])) return ids[0];
        }
        return null;
    }

    function verifyMarketplaceListing(marketplaceUrl) {
        const copiedId = marketplaceListingId(marketplaceUrl);
        if (!copiedId) {
            throw new Error('The copied row needs a valid Facebook Marketplace link in the Mrkt column. If Mrkt is a linked label, copy the row directly from the sheet.');
        }
        const currentId = marketplaceListingId(window.location.href);
        if (!currentId) {
            throw new Error('Cannot identify the open Facebook Marketplace listing. Open its item or edit URL before updating.');
        }
        if (currentId !== copiedId) {
            throw new Error('The copied row does not match the open Facebook Marketplace listing. No further fields were updated.');
        }
    }

    function fieldLabel(element) {
        const labels = element.labels
            ? [...element.labels].map(label => label.textContent || '')
            : [];
        const labelledBy = (element.getAttribute('aria-labelledby') || '')
            .split(/\s+/)
            .map(id => document.getElementById(id)?.textContent || '');
        return normalize([
            element.getAttribute('aria-label'),
            element.getAttribute('placeholder'),
            ...labels,
            ...labelledBy,
            element.matches('button, [role="button"]')
                ? element.textContent
                : ''
        ].filter(Boolean).join(' '));
    }

    function findField(name, aliases) {
        const terms = [name, ...aliases].map(normalize);
        return [...document.querySelectorAll(
            'input:not([type="hidden"]), textarea, select, [role="combobox"], ' +
            'button, [role="button"]'
        )].find(element => {
            if (!element.getClientRects().length) return false;
            const label = fieldLabel(element);
            return terms.some(term => label === term || label.includes(term));
        }) || null;
    }

    function findOption(value, exactOnly, combobox, aliases = []) {
        const targets = [value, ...aliases].map(normalize);
        const listboxId = combobox?.getAttribute('aria-controls') ||
            combobox?.getAttribute('aria-owns');
        const listbox = listboxId ? document.getElementById(listboxId) : null;
        const selector =
            '[role="option"], [role="menuitem"], [role="radio"], button, [role="button"]';
        const options = listbox
            ? [...listbox.querySelectorAll(selector)]
            : [...document.querySelectorAll(selector)];
        return options
            .filter(option => !option.querySelector('[role="option"]'))
            .find(option => {
                if (!option.getClientRects().length) return false;
                const text = normalize(option.innerText || option.textContent);
                return targets.some(target =>
                    text === target || (!exactOnly &&
                        (text.startsWith(`${target},`) || text.startsWith(`${target} `)))
                );
            }) || null;
    }

    function getValueElement(element) {
        if (element.matches('input, textarea, select')) return element;
        return element.querySelector('input:not([type="hidden"]), textarea, select');
    }

    function findCleanTitleCheckbox() {
        return [...document.querySelectorAll(
            'input[type="checkbox"], [role="checkbox"], label'
        )].find(element =>
            element.getClientRects().length &&
            normalize(
                element.getAttribute('aria-label') ||
                element.innerText ||
                element.textContent
            )
                .includes('this vehicle has a clean title')
        ) || null;
    }

    function checkCheckbox(element) {
        const checkbox = element.matches('input[type="checkbox"]')
            ? element
            : element.querySelector('input[type="checkbox"]') ||
                (element.getAttribute('role') === 'checkbox' ? element : null);
        if (checkbox) {
            if (checkbox.checked || checkbox.getAttribute('aria-checked') === 'true') {
                return true;
            }
            checkbox.click();
            return checkbox.checked || checkbox.getAttribute('aria-checked') === 'true';
        }

        element.click();
        return element.getAttribute('aria-checked') === 'true';
    }

    function setNativeValue(element, value, aliases = []) {
        if (element instanceof HTMLSelectElement) {
            const targets = [value, ...aliases].map(normalize);
            const option = [...element.options].find(item =>
                targets.includes(normalize(item.textContent)) ||
                targets.includes(normalize(item.value))
            );
            if (!option) return false;
            element.value = option.value;
        } else {
            let prototype;
            if (element instanceof HTMLTextAreaElement) {
                prototype = HTMLTextAreaElement.prototype;
            } else if (element instanceof HTMLInputElement) {
                prototype = HTMLInputElement.prototype;
            } else {
                return false;
            }
            const setter = Object.getOwnPropertyDescriptor(prototype, 'value')?.set;
            if (!setter) return false;
            setter.call(element, value);
        }
        element.dispatchEvent(new Event('input', { bubbles: true }));
        element.dispatchEvent(new Event('change', { bubbles: true }));
        return element.value === value ||
            aliases.some(alias => normalize(element.value) === normalize(alias));
    }

    function priceMatches(value, expected) {
        const actualPrice = Number(String(value).replace(/[^\d.-]/g, ''));
        const expectedPrice = Number(expected);
        return Number.isFinite(actualPrice) &&
            Number.isFinite(expectedPrice) &&
            actualPrice === expectedPrice;
    }

    async function fillField(element, value, exactOption, optionAliases = [], verifyBeforeWrite = null) {
        element.scrollIntoView({ block: 'center', inline: 'nearest' });
        if (verifyBeforeWrite) verifyBeforeWrite();

        if (element instanceof HTMLButtonElement ||
            element.getAttribute('role') === 'button') {
            element.click();
            await new Promise(resolve => window.setTimeout(resolve, 300));
            if (verifyBeforeWrite) verifyBeforeWrite();
            const option = findOption(value, exactOption, element, optionAliases);
            if (!option) return false;
            option.click();
            return true;
        }

        if (element.getAttribute('role') === 'combobox') {
            const valueElement = getValueElement(element);
            if (valueElement) {
                if (!setNativeValue(valueElement, value, optionAliases)) return false;
            } else {
                element.click();
            }

            for (let attempt = 0; attempt < 10; attempt++) {
                await new Promise(resolve => window.setTimeout(resolve, 250));
                if (verifyBeforeWrite) verifyBeforeWrite();
                const option = findOption(value, exactOption, element, optionAliases);
                if (option) {
                    option.click();
                    return true;
                }
            }

            element.dispatchEvent(new KeyboardEvent('keydown', {
                key: 'Escape',
                bubbles: true
            }));
            return false;
        }

        const valueElement = getValueElement(element);
        return Boolean(valueElement && setNativeValue(valueElement, value, optionAliases));
    }

    async function fillVehicleForm(vehicle) {
        const failed = [];
        let filledCount = 0;
        const vehicleTypeField = findField(
            'Vehicle type',
            ['vehicle type', 'category']
        );
        if (vehicleTypeField &&
            await fillField(vehicleTypeField, vehicle.vehicleType, false)) {
            filledCount++;
        } else {
            failed.push('Vehicle type');
        }

        const fields = [
            ['Location', ['location'], vehicle.location],
            ['Year', ['year'], vehicle.year],
            ['Make', ['make'], vehicle.make],
            ['Model', ['model'], vehicle.model],
            ['Body style', ['body style'], vehicle.bodyStyle, true],
            ['Exterior color', ['exterior color'], vehicle.exteriorColor],
            ['Interior color', ['interior color'], vehicle.interiorColor],
            ['Mileage', ['mileage', 'odometer'], vehicle.mileage],
            ['Price', ['price'], vehicle.price],
            ['Condition', ['condition', 'vehicle condition'], vehicle.condition, true],
            [
                'Fuel type',
                ['fuel type', 'fuel'],
                vehicle.fuelType,
                true,
                vehicle.fuelType === 'Gasoline' ? ['Gas'] : []
            ],
            ['Transmission', ['transmission', 'transmission type'], vehicle.transmission],
            ['Description', ['description'], vehicle.description]
        ];

        for (const [
            label,
            aliases,
            value,
            exactOption = false,
            optionAliases = []
        ] of fields) {
            if (!value) continue;
            const element = findField(label, aliases);
            const filled = element &&
                await fillField(element, value, exactOption, optionAliases);
            const priceWasFormatted = label === 'Price' &&
                element &&
                priceMatches(getValueElement(element)?.value || '', value);
            if (!filled && !priceWasFormatted) {
                failed.push(label);
            } else {
                filledCount++;
            }
        }

        const cleanTitleCheckbox = findCleanTitleCheckbox();
        if (cleanTitleCheckbox && checkCheckbox(cleanTitleCheckbox)) {
            filledCount++;
        } else {
            failed.push('Clean title checkbox');
        }

        return { filledCount, failed };
    }

    async function extractCurrentPriceFromPage() {
        // Try to find the current price displayed on the marketplace page
        
        console.log('=== Extracting current price from page display ===');
        
        // Search ALL elements on the page
        const allElements = document.querySelectorAll('*');
        console.log('Scanning', allElements.length, 'elements for price...');
        
        let foundPrices = [];
        
        for (const elem of allElements) {
            const text = (elem.textContent || '').trim();
            const ariaLabel = elem.getAttribute('aria-label') || '';
            const title = elem.getAttribute('title') || '';
            const dataPrice = elem.getAttribute('data-price') || '';
            
            const combined = text + ' | ' + ariaLabel + ' | ' + title + ' | ' + dataPrice;
            
            // Look for price patterns: $31,688 or 31688 or similar
            const priceMatch = combined.match(/\$?\d{2,}(?:[,.]\d{3})*(?:[.,]\d{2})?|\$[\d,]+/);
            
            if (priceMatch) {
                // Extract just the numeric part
                const numMatch = priceMatch[0].match(/\d+(?:[,]\d+)*(?:[.]\d+)?/);
                if (numMatch) {
                    const priceStr = numMatch[0];
                    
                    // Skip if element is too large (avoid capturing whole page text)
                    if (text.length < 150 && text.length > 0) {
                        // Log it for debugging
                        console.log('Found price candidate:', priceStr, '| elem:', elem.tagName, '| text:', text.substring(0, 60));
                        foundPrices.push({
                            price: priceStr,
                            elem: elem,
                            text: text,
                            source: 'text'
                        });
                    }
                    
                    // Also check aria-label directly
                    if (ariaLabel.match(/\d+/)) {
                        const ariaPrice = ariaLabel.match(/\$?[\d,]+/)?.[0];
                        if (ariaPrice) {
                            console.log('Found price in aria-label:', ariaPrice);
                            foundPrices.push({
                                price: ariaPrice,
                                elem: elem,
                                text: ariaLabel,
                                source: 'aria-label'
                            });
                        }
                    }
                }
            }
        }
        
        console.log('Total price candidates found:', foundPrices.length);
        
        // Return the first price found (most likely to be current price)
        if (foundPrices.length > 0) {
            console.log('Returning price:', foundPrices[0].price);
            return foundPrices[0].price;
        }
        
        console.log('No price found on page');
        return '';
    }

    async function updatePriceAndDescription(vehicle) {
        const failed = [];
        let filledCount = 0;
        const verifyListing = () => verifyMarketplaceListing(vehicle.marketplaceUrl);

        verifyListing();
        
        // First, try to get the displayed price from the page
        let oldPriceValue = await extractCurrentPriceFromPage();
        console.log('Got price from page display:', oldPriceValue);
        
        // If that didn't work, try the form field approach
        if (!oldPriceValue) {
            const priceField = findField('Price', ['price']);
            
            if (priceField) {
                // First, ensure the field is in view and interactive
                priceField.scrollIntoView({ block: 'center', inline: 'nearest' });
                await new Promise(resolve => setTimeout(resolve, 100));
                
                console.log('priceField found:', priceField);
                console.log('priceField type:', priceField.tagName, priceField.getAttribute('role'));
                
                // Try to focus to trigger any lazy loading
                const valueElement = getValueElement(priceField);
                if (valueElement && valueElement.focus) {
                    valueElement.focus();
                    await new Promise(resolve => setTimeout(resolve, 50));
                }
                
                // Try the value element first
                if (valueElement) {
                    console.log('valueElement found:', valueElement.tagName);
                    oldPriceValue = valueElement.value || 
                                   valueElement.textContent || 
                                   valueElement.innerText ||
                                   valueElement.getAttribute('value') ||
                                   valueElement.getAttribute('data-value') ||
                                   valueElement.getAttribute('aria-label') ||
                                   '';
                    console.log('oldPriceValue from valueElement:', oldPriceValue);
                }
                
                // If still empty, try descendants
                if (!oldPriceValue) {
                    const allDescendants = priceField.querySelectorAll('*');
                    for (const elem of allDescendants) {
                        const elemText = (elem.textContent || '').trim();
                        const elemValue = elem.value || '';
                        
                        if ((elemText || elemValue).match(/\$|^\d+/)) {
                            oldPriceValue = elemText || elemValue;
                            console.log('Found price in descendant:', elem.tagName, oldPriceValue);
                            break;
                        }
                    }
                }
                
                // Try field's own properties
                if (!oldPriceValue) {
                    oldPriceValue = priceField.textContent || 
                                   priceField.innerText ||
                                   priceField.getAttribute('value') ||
                                   '';
                    console.log('oldPriceValue from priceField:', oldPriceValue);
                }
            }
        }
        
        oldPriceValue = (oldPriceValue || '').trim();
        console.log('Final oldPriceValue:', oldPriceValue);
        
        // Now update the price
        const priceField = findField('Price', ['price']);
        const filled = priceField &&
            await fillField(priceField, vehicle.price, false, [], verifyListing);
        const priceWasFormatted = priceField &&
            priceMatches(getValueElement(priceField)?.value || '', vehicle.price);
        if (!filled && !priceWasFormatted) {
            failed.push('Price');
        } else {
            filledCount++;
        }

        verifyListing();
        const descriptionField = findField('Description', ['description']);
        const descriptionFilled = descriptionField &&
            await fillField(descriptionField, vehicle.description, false, [], verifyListing);
        if (!descriptionFilled) {
            failed.push('Description');
        } else {
            filledCount++;
        }

        verifyListing();
        return { filledCount, failed, oldPriceValue };
    }

    function createPanel() {
        if (document.getElementById(panelId)) return;
        panelUrl = window.location.href;

        const panel = document.createElement('section');
        panel.id = panelId;
        panel.style.cssText =
            'position:fixed;right:16px;bottom:16px;z-index:999999;' +
            'display:flex;flex-direction:column;align-items:flex-end;gap:6px;' +
            'max-width:calc(100vw - 32px);font:13px Arial,sans-serif;';

        const status = document.createElement('span');
        status.setAttribute('aria-live', 'polite');
        status.style.cssText =
            'display:block;padding:6px 8px;background:#fff;border-radius:4px;' +
            'box-shadow:0 1px 5px rgba(0,0,0,.2);text-align:left;' +
            'white-space:pre-wrap;overflow-wrap:anywhere;max-height:180px;' +
            'overflow:auto;max-width:min(420px,calc(100vw - 48px));';

        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = 'Autofill';
        button.style.cssText =
            'padding:10px 16px;border:0;border-radius:6px;' +
            'background:#1877f2;color:#fff;font:bold 14px Arial,sans-serif;' +
            'cursor:pointer;box-shadow:0 2px 8px rgba(0,0,0,.25);';

        const updatePriceButton = document.createElement('button');
        updatePriceButton.type = 'button';
        updatePriceButton.textContent = 'Update price & desc';
        updatePriceButton.style.cssText =
            'padding:10px 16px;border:0;border-radius:6px;' +
            'background:#34a853;color:#fff;font:bold 14px Arial,sans-serif;' +
            'cursor:pointer;box-shadow:0 2px 8px rgba(0,0,0,.25);' +
            'max-width:100%;overflow-wrap:anywhere;';

        let clipboardContents = null;

        button.addEventListener('click', async () => {
            button.disabled = true;
            try {
                if (clipboardContents === null) {
                    status.textContent = 'Reading clipboard...';
                    clipboardContents = await readClipboard();
                    if (!clipboardContents.trim()) {
                        clipboardContents = null;
                        status.textContent = 'Clipboard is empty. Copy a vehicle row and try again.';
                        return;
                    }
                    status.textContent =
                        `Clipboard contents detected:\n${clipboardContents}\n\n` +
                        'Review the copied row, then click Confirm Autofill.';
                    button.textContent = 'Confirm Autofill';
                    return;
                }

                const vehicle = getVehicleFromClipboard(clipboardContents);
                clipboardContents = null;
                button.textContent = 'Autofill';
                status.textContent = 'Filling vehicle fields...';
                const { filledCount, failed } = await fillVehicleForm(vehicle);
                status.textContent = failed.length
                    ? `Filled ${filledCount} fields. Could not fill: ${failed.join(', ')}.`
                    : `Filled ${filledCount} fields. Review the listing before publishing.`;
            } catch (error) {
                console.error('Could not autofill Marketplace vehicle listing', error);
                clipboardContents = null;
                button.textContent = 'Autofill';
                status.textContent = error instanceof DOMException &&
                    error.name === 'NotAllowedError'
                    ? 'Clipboard access was denied. Allow clipboard access and click Autofill again.'
                    : error.message || 'Autofill failed. Check the copied row and try again.';
            } finally {
                button.disabled = false;
                if (clipboardContents === null) button.textContent = 'Autofill';
            }
        });

        updatePriceButton.addEventListener('click', async () => {
            updatePriceButton.disabled = true;
            try {
                status.textContent = 'Reading clipboard...';
                const clipboardData = await readClipboard();
                if (!clipboardData.trim()) {
                    status.textContent = 'Clipboard is empty. Copy a vehicle row and try again.';
                    return;
                }

                const vehicle = getVehicleFromClipboard(clipboardData);
                verifyMarketplaceListing(vehicle.marketplaceUrl);

                status.textContent = 'Updating price and generating new description...';
                const { filledCount, failed, oldPriceValue } = await updatePriceAndDescription(vehicle);
                verifyMarketplaceListing(vehicle.marketplaceUrl);
                
                let oldPriceDisplay = '—';
                if (oldPriceValue) {
                    // Extract just the numeric part from the value
                    const priceMatch = oldPriceValue.match(/\d+(?:[.,]\d+)*/);
                    if (priceMatch) {
                        const oldPriceNum = Number(priceMatch[0].replace(/,/g, ''));
                        if (Number.isFinite(oldPriceNum) && oldPriceNum > 0) {
                            oldPriceDisplay = `$${formatMarketplacePrice(oldPriceNum)}`;
                            console.log('Successfully formatted oldPriceDisplay:', oldPriceDisplay);
                        }
                    }
                    console.log('oldPriceValue after extraction:', oldPriceValue, 'formatted to:', oldPriceDisplay);
                }
                
                if (failed.length || filledCount !== 2) {
                    status.textContent = failed.length
                        ? `Updated ${filledCount} fields. Could not update: ${failed.join(', ')}.`
                        : `Updated ${filledCount} fields; both price and description must be updated.`;
                } else {
                    const vehicleInfo = [vehicle.exteriorColor, vehicle.year, vehicle.make, vehicle.model]
                        .filter(Boolean).join(' ');
                    const newPriceDisplay = `$${formatMarketplacePrice(vehicle.price)}`;
                    const steps = [
                        `✓ ${vehicleInfo}`,
                        '✓ Confirmed correct listing',
                        `✓ Update price ${oldPriceDisplay} → ${newPriceDisplay}`,
                        ...(vehicle.description.includes('Previously used as a daily rental')
                            ? ['✓ Add rental disclosure']
                            : []),
                        '✓ Updated whole description'
                    ];
                    status.textContent = steps.join('\n');
                }
            } catch (error) {
                console.error('Could not update price and description', error);
                status.textContent = error instanceof DOMException &&
                    error.name === 'NotAllowedError'
                    ? 'Clipboard access was denied. Allow clipboard access and try again.'
                    : error.message || 'Update failed. Check the copied row and try again.';
            } finally {
                updatePriceButton.disabled = false;
            }
        });

        const buttonContainer = document.createElement('div');
        buttonContainer.style.cssText = 'display:flex;flex-direction:column;gap:6px;align-items:flex-end;width:fit-content;';
        buttonContainer.append(button, updatePriceButton);

        panel.append(status, buttonContainer);
        document.body.appendChild(panel);
    }

    function syncPanelWithRoute() {
        const isSupportedPage =
            /^\/marketplace\/(?:create\/vehicle|edit|item\/\d+)\/?$/.test(window.location.pathname);
        const panel = document.getElementById(panelId);
        if (isSupportedPage && !panel) {
            createPanel();
        } else if (isSupportedPage && panel && panelUrl !== window.location.href) {
            panel.remove();
            createPanel();
        } else if (!isSupportedPage && panel) {
            panel.remove();
        }
    }

    function initialize() {
        syncPanelWithRoute();
        const routeObserver = new MutationObserver(syncPanelWithRoute);
        routeObserver.observe(document.documentElement, { childList: true, subtree: true });
        window.addEventListener('popstate', syncPanelWithRoute);
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initialize, { once: true });
    } else {
        initialize();
    }
})();
