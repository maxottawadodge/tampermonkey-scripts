// ==UserScript==
// @name         !DEV cdjr tools
// @namespace    http://tampermonkey.net/
// @version      5.34
// @updateURL   https://raw.githubusercontent.com/maxottawadodge/tampermonkey-scripts/main/development/!DEV-cdjr-tools.user.js
// @downloadURL https://raw.githubusercontent.com/maxottawadodge/tampermonkey-scripts/main/development/!DEV-cdjr-tools.user.js
// @description  Inventory search, VIN decode, window sticker, and copy tools
// @match        *://*.ottawachryslerjeepdodge.com/*
// @grant        none
// ==/UserScript==

(function () {

    'use strict';

    function getInventoryFilterState(search = window.location.search) {
        const filterId = new URLSearchParams(search).get('filterid');
        const match = filterId?.match(/^a9b([123]+)q0-10(s47Ex0|x0)-0-0(?:\s|$)/);
        return { filterId, match };
    }

    function createSearchBar() {
        if (document.getElementById('ocdj-search')) return;

        const filterState = getInventoryFilterState(window.location.search);
        const filterMatch = filterState.match;
        const urlCategoryIds = filterMatch ? new Set(filterMatch[1]) : null;

        const style = document.createElement('style');
        style.textContent = `
            #ocdj-search-container {
                position: fixed;
                top: 10px;
                right: 10px;
                z-index: 999999;
                box-sizing: border-box;
                max-width: calc(100vw - 20px);
                padding: 6px;
                border: 1px solid #ccc;
                border-radius: 8px;
                background: #fff;
                box-shadow: 0 2px 10px rgba(0,0,0,.2);
                font: 13px Arial, sans-serif;
            }
            #ocdj-search-row {
                display: flex;
                align-items: center;
                gap: 6px;
            }
            #ocdj-search-mobile-toggle {
                display: none;
            }
            #ocdj-search {
                box-sizing: border-box;
                width: clamp(120px, 18vw, 200px);
                min-width: 0;
                padding: 5px 6px;
                font: inherit;
            }
            #ocdj-search-button,
            #ocdj-search-filters summary {
                padding: 3px;
                text-align: center;
                border: 0;
                border-radius: 4px;
                background: #2d6cdf;
                color: #fff;
                font: 10px system-ui, sans-serif;
                line-height: 1;
                cursor: pointer;
                white-space: nowrap;
            }
            #ocdj-search-filters {
                position: relative;
            }
            #ocdj-search-filter-options {
                position: absolute;
                top: calc(100% + 8px);
                right: 0;
                display: none;
                gap: 10px;
                padding: 8px;
                border: 1px solid #ccc;
                border-radius: 6px;
                background: #fff;
                box-shadow: 0 2px 8px rgba(0,0,0,.18);
                white-space: nowrap;
            }
            #ocdj-search-filters[open] #ocdj-search-filter-options {
                display: flex;
            }
            #ocdj-search-filter-options label {
                display: flex;
                align-items: center;
                gap: 2px;
            }
            @media (max-width: 600px) {
                #ocdj-search-container {
                    top: 0;
                    right: 0;
                    left: 0;
                    width: 100%;
                    max-width: none;
                    padding: 8px 10px;
                    border-radius: 0 0 8px 8px;
                }
                #ocdj-search-row {
                    padding-right: 38px;
                }
                #ocdj-search {
                    flex: 1;
                    width: 100%;
                    font-size: 16px;
                }
                #ocdj-search-button {
                    display: none;
                }
                #ocdj-search-mobile-toggle {
                    position: absolute;
                    top: 8px;
                    right: 10px;
                    display: inline-flex;
                    align-items: center;
                    justify-content: center;
                    padding: 3px;
                    text-align: center;
                    border: 0;
                    border-radius: 4px;
                    background: #2d6cdf;
                    color: #fff;
                    font: 10px system-ui, sans-serif;
                line-height: 1;
                    cursor: pointer;
                }
                #ocdj-search-container.mobile-collapsed {
                    left: auto;
                    width: auto;
                    padding: 5px;
                    border-radius: 8px;
                }
                #ocdj-search-container.mobile-collapsed #ocdj-search-row {
                    display: none;
                }
                #ocdj-search-container.mobile-collapsed #ocdj-search-mobile-toggle {
                    position: static;
                }
                #ocdj-search-filter-options {
                    flex-wrap: wrap;
                    max-width: calc(100vw - 40px);
                    white-space: normal;
                }
            }
        `;
        document.head.appendChild(style);

        const container = document.createElement('div');
        container.id = 'ocdj-search-container';
        const mobileCollapsed =
            localStorage.getItem('ocdj-search-mobile-collapsed') === 'true';
        if (mobileCollapsed) {
            container.classList.add('mobile-collapsed');
        }

        const mobileToggle = document.createElement('button');
        mobileToggle.id = 'ocdj-search-mobile-toggle';
        mobileToggle.type = 'button';
        mobileToggle.textContent = mobileCollapsed ? 'SEARCH' : 'CLOSE';
        mobileToggle.title = mobileCollapsed
            ? 'Expand inventory search'
            : 'Collapse inventory search';
        mobileToggle.setAttribute('aria-label', mobileToggle.title);
        mobileToggle.setAttribute('aria-expanded', String(!mobileCollapsed));

        const searchRow = document.createElement('div');
        searchRow.id = 'ocdj-search-row';

        const input = document.createElement('input');
        input.id = 'ocdj-search';
        input.type = 'text';
        input.placeholder = 'Search inventory...';
        input.setAttribute('aria-label', 'Search inventory');

        const categoryGroup = document.createElement('div');
        categoryGroup.style.cssText =
            'display:flex;align-items:center;gap:6px;';
        const categories = [
            { name: 'New', id: '3' },
            { name: 'Used', id: '1' },
            { name: 'Demo', id: '2' }
        ].map(category => {
            const label = document.createElement('label');

            const checkbox = document.createElement('input');
            checkbox.type = 'checkbox';
            checkbox.checked = urlCategoryIds
                ? urlCategoryIds.has(category.id)
                : true;
            label.append(checkbox, document.createTextNode(category.name));
            categoryGroup.appendChild(label);

            return { ...category, checkbox };
        });
        const localOnlyLabel = document.createElement('label');
        const localOnlyCheckbox = document.createElement('input');
        localOnlyCheckbox.type = 'checkbox';
        localOnlyCheckbox.checked = filterMatch
            ? filterMatch[2] === 's47Ex0'
            : true;
        localOnlyCheckbox.setAttribute('aria-label', 'Local search only');
        localOnlyLabel.append(
            localOnlyCheckbox,
            document.createTextNode('Local only')
        );

        const filters = document.createElement('details');
        filters.id = 'ocdj-search-filters';
        const filtersSummary = document.createElement('summary');
        filtersSummary.textContent = 'FILTERS';
        const filterOptions = document.createElement('div');
        filterOptions.id = 'ocdj-search-filter-options';
        filterOptions.append(categoryGroup, localOnlyLabel);
        filters.append(filtersSummary, filterOptions);

        const button = document.createElement('button');
        button.id = 'ocdj-search-button';
        button.textContent = 'SEARCH';
        button.type = 'button';

        function search() {
            const term = input.value.trim();

            const categoryIds = categories
                .filter(category => category.checkbox.checked)
                .map(category => category.id)
                .sort()
                .join('');
            if (!categoryIds) return;

            const searchFilter = term
                ? '+' + btoa(JSON.stringify([{
                    tsearch: [{
                        n: 'fieldsearch',
                        v: term.toLowerCase(),
                        s: 1
                    }]
                }]))
                : '';
            const dealerFilter = localOnlyCheckbox.checked ? 's47Ex0' : 'x0';
            const prefix = `a9b${categoryIds}q0-10${dealerFilter}-0-0`;

            window.location.href =
                'https://www.ottawachryslerjeepdodge.com/inventory.html?filterid=' +
                prefix + searchFilter;
        }

        button.addEventListener('click', search);
        input.addEventListener('keydown', event => {
            if (event.key === 'Enter') search();
        });
        document.addEventListener('keydown', event => {
            if (event.ctrlKey && event.key.toLowerCase() === 'k') {
                event.preventDefault();
                input.focus();
                input.select();
            }

            if (event.key === '/' &&
                document.activeElement.tagName !== 'INPUT' &&
                document.activeElement.tagName !== 'TEXTAREA') {
                event.preventDefault();
                input.focus();
                input.select();
            }
        });

        function setMobileCollapsed(collapsed) {
            container.classList.toggle('mobile-collapsed', collapsed);
            localStorage.setItem(
                'ocdj-search-mobile-collapsed',
                String(collapsed)
            );
            mobileToggle.textContent = collapsed ? 'SEARCH' : 'CLOSE';
            mobileToggle.title = collapsed
                ? 'Expand inventory search'
                : 'Collapse inventory search';
            mobileToggle.setAttribute('aria-label', mobileToggle.title);
            mobileToggle.setAttribute('aria-expanded', String(!collapsed));
        }

        mobileToggle.addEventListener('click', () => {
            const wasCollapsed = container.classList.contains('mobile-collapsed');
            setMobileCollapsed(!wasCollapsed);
            if (wasCollapsed && window.innerWidth <= 600) {
                input.focus({ preventScroll: true });
            }
        });

        searchRow.append(input, button, filters);
        container.append(searchRow, mobileToggle);
        document.body.appendChild(container);

        let lastObservedFilterId = filterState.filterId;
        function syncFiltersFromUrl() {
            const currentFilterState = getInventoryFilterState(window.location.search);
            if (currentFilterState.filterId === lastObservedFilterId) return;
            lastObservedFilterId = currentFilterState.filterId;
            if (!currentFilterState.match) return;

            const selectedCategoryIds = new Set(currentFilterState.match[1]);
            categories.forEach(category => {
                category.checkbox.checked = selectedCategoryIds.has(category.id);
            });
            localOnlyCheckbox.checked = currentFilterState.match[2] === 's47Ex0';
        }

        const filterObserver = new MutationObserver(syncFiltersFromUrl);
        filterObserver.observe(document.body, { childList: true, subtree: true });
        window.addEventListener('popstate', syncFiltersFromUrl);
        window.setTimeout(() => {
            if (window.innerWidth > 600 ||
                !container.classList.contains('mobile-collapsed')) {
                input.focus({ preventScroll: true });
            }
        }, 250);
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', createSearchBar, { once: true });
    } else {
        createSearchBar();
    }

    function getVINFromText(text) {
        const match = text.match(/\b[A-HJ-NPR-Z0-9]{17}\b/);
        return match ? match[0] : null;
    }

    function getVIN() {
        const vinInput = document.querySelector('input[data-vin]');

        if (vinInput?.dataset.vin) {
            return vinInput.dataset.vin;
        }

        const scripts = document.querySelectorAll(
            'script[type="application/ld+json"]'
        );

        for (const script of scripts) {

            try {

                const data = JSON.parse(script.textContent);

                if (data?.vehicleIdentificationNumber) {
                    return data.vehicleIdentificationNumber;
                }

                if (Array.isArray(data)) {

                    for (const item of data) {

                        if (item?.vehicleIdentificationNumber) {
                            return item.vehicleIdentificationNumber;
                        }
                    }
                }

            } catch (e) {}
        }

        return getVINFromText(document.body.textContent || '');
    }

    function cleanStockNumber(stock) {
        return stock ? stock.replace(/-NEW$/i, '') : stock;
    }

    function getStockNumber() {
        const stockElement = document.querySelector('[data-stock-number]');
        const stockNumber = stockElement?.dataset.stockNumber?.trim();

        if (stockNumber) {
            return cleanStockNumber(stockNumber);
        }

        const match = (document.body.textContent || '').match(
            /\bStock\s*(?:#|number|no\.?)\s*:?\s*([A-Z0-9-]+)/i
        );

        return match ? cleanStockNumber(match[1]) : null;
    }

    const cdjrWmis = new Set([
        '1C3', '1C4', '1C6',
        '2C3', '2C4', '2C7',
        '3C3', '3C4', '3C6',
        'ZAC', 'ZFA'
    ]);

    function isCDJR(vin) {

        const wmi = vin.substring(0, 3).toUpperCase();

        return cdjrWmis.has(wmi);
    }

    function copyValue(value, button, label) {

        navigator.clipboard.writeText(value)
            .then(() => {

                const original = [...button.childNodes].map(node => node.cloneNode(true));

                button.textContent = '✓';

                setTimeout(() => {
                    button.replaceChildren(...original);
                }, 1250);

            })
            .catch(() => {
                alert(`Failed to copy ${label}`);
            });
    }

    function copyVIN(vin, button) {
        copyValue(vin, button, 'VIN');
    }

    async function decodeVIN(vin) {

        try {

            const response = await fetch(
                `https://vpic.nhtsa.dot.gov/api/vehicles/DecodeVin/${vin}?format=json`
            );

            const json = await response.json();

            const rows = json.Results.filter(row =>
                row.Value &&
                row.Value !== '0' &&
                row.Value !== 'Not Applicable'
            );

            const popup = window.open('', '_blank');

            popup.document.write(`
<!DOCTYPE html>
<html>
<head>
<title>${vin}</title>

<style>

body{
    font-family:Arial,sans-serif;
    max-width:1400px;
    margin:20px auto;
    padding:20px;
    background:#f5f5f5;
}

table{
    width:100%;
    border-collapse:collapse;
    background:white;
}

td{
    border:1px solid #ddd;
    padding:8px;
}

td:first-child{
    width:350px;
    font-weight:bold;
    background:#fafafa;
}

</style>
</head>

<body>

<h1>${vin}</h1>

<table>

${rows.map(row => `
<tr>
<td>${row.Variable}</td>
<td>${row.Value}</td>
</tr>
`).join('')}

</table>

</body>
</html>
`);

            popup.document.close();

        } catch (error) {

            console.error(error);
            alert('VIN Decode Failed');
        }
    }

    function buttonColor(text) {
        if (/sticker/i.test(text)) return '#d33a3a';
        if (/decode/i.test(text)) return '#777';
        if (text === 'VIN' || text === 'Stock') return '#f2c200';
        return '#2d6cdf';
    }

    function setButtonContent(button, text, display) {
        if (text !== 'VIN' && text !== 'Stock') {
            button.textContent = text;
            return;
        }
        button.title = `Copy ${text}`;
        button.setAttribute('aria-label', `Copy ${text}`);
        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        svg.setAttribute('viewBox', '0 0 24 24');
        svg.setAttribute('width', '10');
        svg.setAttribute('height', '10');
        svg.setAttribute('fill', 'none');
        svg.setAttribute('stroke', 'currentColor');
        svg.setAttribute('stroke-width', '2.5');
        svg.setAttribute('stroke-linecap', 'round');
        svg.setAttribute('stroke-linejoin', 'round');
        svg.setAttribute('aria-hidden', 'true');
        const shape = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        shape.setAttribute('d', 'M8 8V4h12v12h-4M4 8h12v12H4z');
        svg.appendChild(shape);
        button.append(svg, display || text);
    }

    function makeMiniButton(text, clickHandler, display) {

        const button = document.createElement('button');

        setButtonContent(button, text, display);

        button.style.cssText = `
            display:inline-flex;
            align-items:center;
            gap:3px;
            background:${buttonColor(text)};
            color:${buttonColor(text) === '#f2c200' ? '#222' : '#fff'};
            border:none;
            border-radius:4px;
            padding:3px;
            justify-content:center;
            text-align:center;
            font-family:system-ui,sans-serif;
            line-height:1;
            font-size:10px;
            font-weight:normal;
            text-transform:uppercase;
            cursor:pointer;
            white-space:nowrap;
        `;

        button.addEventListener('click', clickHandler);

        return button;
    }

    function handleInventoryPage(cards = document.querySelectorAll('.carBoxOuter')) {

        const cardCount = cards?.length ?? cards?.size ?? 0;

        if (cardCount === 0) {
            return false;
        }

        cards.forEach(card => {

            if (card.querySelector('.vin-tools-row')) {
                return;
            }

            const vinInput = card.querySelector('input[data-vin]');

            if (!vinInput) {
                return;
            }

            const vin = vinInput.dataset.vin;
            const stockNumber = cleanStockNumber(vinInput.dataset.stockNumber);

            if (!vin || vin.length !== 17) {
                return;
            }

            const linkArea =
                card.querySelector('.group-lc.carLinks') ||
                card.querySelector('.carLinks');

            if (!linkArea) {
                return;
            }

            const toolbar = document.createElement('div');

            toolbar.className = 'vin-tools-row -p flex-evenly';

            toolbar.style.cssText = `
                display:flex;
                justify-content:center;
                align-items:center;
                gap:2px;
                flex-wrap:nowrap;
                white-space:nowrap;
                padding-bottom: 0px;
            `;

            toolbar.appendChild(
                makeMiniButton(
                    'VIN',
                    function () {
                        copyVIN(vin, this);
                    }
                )
            );

            if (stockNumber) {
                toolbar.appendChild(
                    makeMiniButton(
                        'Stock',
                        function () {
                            copyValue(stockNumber, this, 'stock number');
                        },
                        stockNumber
                    )
                );
            }

            if (isCDJR(vin)) {

                toolbar.appendChild(
                    makeMiniButton(
                        'Sticker',
                        () => window.open(
                            `https://www.chrysler.com/hostd/windowsticker/getWindowStickerPdf.do?vin=${vin}`,
                            '_blank'
                        )
                    )
                );
            }

            toolbar.appendChild(
                makeMiniButton(
                    'Decode',
                    () => decodeVIN(vin)
                )
            );

            linkArea.insertBefore(
                toolbar,
                linkArea.firstChild
            );

        });

        return true;
    }

    function getFloatingContainer() {
        let container = document.getElementById('ocdj-floating-buttons');
        if (!container) {
            container = document.createElement('div');
            container.id = 'ocdj-floating-buttons';
            container.style.cssText =
                'position:fixed;top:64px;right:15px;z-index:999999;display:flex;' +
                'flex-direction:column;align-items:flex-end;gap:3px;';
            document.body.appendChild(container);
        }
        return container;
    }

    function createFloatingButton(
        text,
        clickHandler,
        display
    ) {

        const button = document.createElement('button');

        setButtonContent(button, text, display);

        button.style.cssText = `
            display:flex;
            align-items:center;
            gap:3px;
            background:${buttonColor(text)};
            color:${buttonColor(text) === '#f2c200' ? '#222' : '#fff'};
            border:none;
            border-radius:4px;
            padding:3px;
            justify-content:center;
            text-align:center;
            font-family:system-ui,sans-serif;
            font-size:10px;
            font-weight:normal;
            text-transform:uppercase;
            cursor:pointer;
            opacity:.85;
        `;

        button.addEventListener('click', clickHandler);

        getFloatingContainer().appendChild(button);

        return button;
    }

    function pauseCarouselByDefault() {
        let attempts = 0;
        const timer = setInterval(() => {
            const toggle = document.querySelector('.timer-animation');
            attempts++;
            // The toggle has class "pause" while autoplaying; clicking it pauses once.
            if (toggle && toggle.classList.contains('pause')) {
                toggle.click();
                clearInterval(timer);
            } else if (toggle?.classList.contains('play') || attempts > 40) {
                clearInterval(timer);
            }
        }, 250);
    }

    function startPhotoFilmstrip() {
        const slider = document.querySelector('.advanced-slider');
        const sliderBox = slider?.closest('.SliderBox') || slider?.parentElement;
        if (!slider || !sliderBox) {
            return false;
        }

        const filmstrip = document.createElement('div');
        filmstrip.id = 'ocdj-filmstrip';
        filmstrip.style.cssText = `
            position:absolute;
            top:100%;
            left:0;
            right:0;
            display:flex;
            gap:4px;
            overflow-x:auto;
            padding:4px 0;
            margin-top:4px;
            scrollbar-width:thin;
        `;

        const viewer = document.createElement('div');
        viewer.id = 'ocdj-filmstrip-viewer';
        viewer.style.cssText = `
            display:none;
            position:absolute;
            inset:0;
            z-index:20;
            background:#fff;
            align-items:center;
            justify-content:center;
        `;
        const viewerImage = document.createElement('img');
        viewerImage.style.cssText = 'max-width:100%;max-height:100%;object-fit:contain;';
        viewer.appendChild(viewerImage);

        let photos = [];
        let thumbs = [];
        let current = -1;
        let manual = false;

        function readPhotos() {
            return [...slider.querySelectorAll('li.slide')]
                .map(slide => {
                    const image = slide.querySelector('img');
                    const link = slide.querySelector('a');
                    const src = image?.currentSrc || image?.src || link?.href || '';
                    return src ? { src, title: image?.alt || '' } : null;
                })
                .filter(Boolean);
        }

        function nativeIndex() {
            return [...slider.querySelectorAll('li.slide')]
                .filter(slide => slide.querySelector('img'))
                .findIndex(slide => slide.classList.contains('active'));
        }

        function highlight(index) {
            current = index;
            thumbs.forEach((thumb, i) => {
                const selected = i === index;
                thumb.style.outline = selected ? '2px solid #2d6cdf' : '2px solid transparent';
                thumb.style.opacity = selected ? '1' : '.65';
            });
            const selectedThumb = thumbs[index];
            if (selectedThumb) {
                const left = selectedThumb.offsetLeft;
                const target = left - (filmstrip.clientWidth - selectedThumb.offsetWidth) / 2;
                filmstrip.scrollLeft = Math.max(0, target);
            }
        }

        function show(index) {
            if (!photos.length) {
                return;
            }
            const next = (index + photos.length) % photos.length;
            manual = true;
            viewerImage.src = photos[next].src;
            viewerImage.alt = photos[next].title;
            viewer.style.display = 'flex';
            highlight(next);
        }

        function build() {
            photos = readPhotos();
            filmstrip.replaceChildren();
            thumbs = photos.map((photo, index) => {
                const thumb = document.createElement('img');
                thumb.src = photo.src;
                thumb.alt = photo.title;
                thumb.title = photo.title;
                thumb.loading = 'lazy';
                thumb.style.cssText = `
                    flex:0 0 auto;
                    width:72px;
                    height:54px;
                    object-fit:cover;
                    border-radius:3px;
                    cursor:pointer;
                `;
                thumb.addEventListener('click', event => {
                    event.preventDefault();
                    show(index);
                });
                filmstrip.appendChild(thumb);
                return thumb;
            });
            highlight(manual ? current : Math.max(0, nativeIndex()));
        }

        function makeArrow(label, offset, side) {
            const arrow = document.createElement('button');
            arrow.type = 'button';
            arrow.textContent = label;
            arrow.setAttribute('aria-label', offset < 0 ? 'Previous photo' : 'Next photo');
            arrow.style.cssText = `
                position:absolute;
                top:50%;
                ${side}:8px;
                transform:translateY(-50%);
                padding:8px 10px;
                border:0;
                border-radius:4px;
                background:rgba(0,0,0,.55);
                color:#fff;
                font:bold 16px Verdana,sans-serif;
                line-height:1;
                cursor:pointer;
            `;
            arrow.addEventListener('click', event => {
                event.preventDefault();
                event.stopPropagation();
                show(current + offset);
            });
            return arrow;
        }
        viewer.append(makeArrow('‹', -1, 'left'), makeArrow('›', 1, 'right'));

        document.addEventListener('keydown', event => {
            if (viewer.style.display === 'none' ||
                /^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName)) {
                return;
            }
            if (event.key === 'ArrowLeft') {
                show(current - 1);
            } else if (event.key === 'ArrowRight') {
                show(current + 1);
            }
        });

        const slideWrapper = slider.querySelector('.slide-wrapper') || slider;
        if (getComputedStyle(slider).position === 'static') {
            slider.style.position = 'relative';
        }
        slider.appendChild(viewer);
        sliderBox.insertAdjacentElement('afterend', filmstrip);
        // The slider sizes itself from its outer box, so overlay the filmstrip below it and reserve the room
        sliderBox.parentElement.style.marginBottom = '70px';

        // Follow the native carousel until a thumbnail has been chosen
        new MutationObserver(() => {
            if (!manual) {
                highlight(Math.max(0, nativeIndex()));
            }
        }).observe(slideWrapper, { subtree: true, attributes: true, attributeFilter: ['class'] });

        build();
        const rebuildTimer = setInterval(() => {
            const count = readPhotos().length;
            if (count !== photos.length) {
                build();
            }
        }, 1000);
        setTimeout(() => clearInterval(rebuildTimer), 30000);
        return true;
    }

    if (handleInventoryPage()) {
        const changedCards = new Set();
        let updateScheduled = false;

        const inventoryObserver = new MutationObserver(records => {
            for (const record of records) {
                const target = record.target.nodeType === Node.ELEMENT_NODE
                    ? record.target
                    : record.target.parentElement;
                const targetCard = target?.closest('.carBoxOuter');

                if (targetCard) {
                    changedCards.add(targetCard);
                }

                for (const node of record.addedNodes) {
                    if (node.nodeType !== Node.ELEMENT_NODE) {
                        continue;
                    }

                    if (node.matches('.carBoxOuter')) {
                        changedCards.add(node);
                    }

                    node.querySelectorAll('.carBoxOuter').forEach(card => {
                        changedCards.add(card);
                    });
                }
            }

            if (!changedCards.size || updateScheduled) {
                return;
            }

            updateScheduled = true;
            requestAnimationFrame(() => {
                updateScheduled = false;
                const cardsToUpdate = [...changedCards];
                changedCards.clear();
                handleInventoryPage(cardsToUpdate);
            });
        });

        inventoryObserver.observe(document.body, {
            childList: true,
            subtree: true
        });

        return;
    }

    startPhotoFilmstrip();
    pauseCarouselByDefault();

    const vin = getVIN();
    const stockNumber = getStockNumber();

    if (!vin) {
        return;
    }

    let copyBtn;
    copyBtn = createFloatingButton(
        'VIN',
        () => copyVIN(vin, copyBtn),
        vin
    );

    if (stockNumber) {
        createFloatingButton(
            'Stock',
            function () {
                copyValue(stockNumber, this, 'stock number');
            },
            stockNumber
        );
    }

    if (isCDJR(vin)) {
        createFloatingButton(
            'Sticker',
            () => window.open(
                `https://www.chrysler.com/hostd/windowsticker/getWindowStickerPdf.do?vin=${vin}`,
                '_blank'
            )
        );
    }

    createFloatingButton(
        'Decode',
        () => decodeVIN(vin)
    );

})();