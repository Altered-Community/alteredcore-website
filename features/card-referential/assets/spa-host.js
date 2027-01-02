/*
 * Shadow DOM host runtime for the card-referential Angular admin SPA.
 * Exposes window.AlteredCore (v1) expected by features/card-referential/app/src/app/embed/.
 */
(function () {
    'use strict';
    if (window.AlteredCore && window.AlteredCore.version) return;

    var configEl = document.getElementById('ac-host-config');
    var config = {};
    try { config = JSON.parse(configEl ? configEl.textContent : '{}') || {}; } catch (e) { config = {}; }

    var root = document.documentElement;
    var listeners = { theme: [], lang: [], auth: [] };
    var mounts = {};
    var CSS_TIMEOUT_MS = 10000;
    var BOOT_TIMEOUT_MS = 15000;

    function currentTheme() {
        return root.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
    }

    function emit(type, detail) {
        (listeners[type] || []).slice().forEach(function (fn) {
            try { fn(detail); } catch (e) { console.error('[AlteredCore] ' + type + ' listener failed', e); }
        });
        window.dispatchEvent(new CustomEvent('alteredcore:' + type, { detail: detail }));
    }

    var host = {
        version: 1,
        baseUrl: config.baseUrl || '',
        siteName: config.siteName || '',
        lang: config.lang === 'fr' ? 'fr' : 'en',
        theme: currentTheme(),
        user: config.user || null,
        csrf: config.csrf || '',
        services: config.services || {},
        page: config.page || {},

        fetch: function (url, init) {
            init = Object.assign({ credentials: 'same-origin' }, init || {});
            var headers = new Headers(init.headers || {});
            var method = String(init.method || 'GET').toUpperCase();
            var sameOrigin = new URL(url, location.href).origin === location.origin;
            if (!headers.has('Accept')) headers.set('Accept', 'application/json');
            if (sameOrigin && ['GET', 'HEAD', 'OPTIONS'].indexOf(method) < 0) headers.set('X-CSRF-Token', host.csrf);
            init.headers = headers;
            return window.fetch(url, init);
        },

        setTitle: function (title) {
            document.title = title ? title + ' — ' + host.siteName : host.siteName;
        },

        showError: function (pluginId, message) {
            var mount = mounts[pluginId];
            if (!mount) {
                try { mount = host.getMount(pluginId); } catch (e) { return; }
            }
            mount.showError(message);
        },

        getMount: function (pluginId) {
            if (mounts[pluginId]) return mounts[pluginId];
            var el = document.querySelector('[data-ac-plugin="' + pluginId + '"]');
            if (!el) throw new Error('[AlteredCore] no mount point for feature ' + pluginId);
            var shadow = el.getAttribute('data-ac-mount') !== 'light';
            var mountRoot = shadow ? (el.shadowRoot || el.attachShadow({ mode: 'open' })) : el;
            var container = document.createElement('div');
            container.className = 'ac-spa-root ac-plugin-root';
            container.setAttribute('data-theme', host.theme);
            container.setAttribute('lang', host.lang);

            var placeholder = el.querySelector('.ac-spa-placeholder');
            var drawn = !placeholder;
            var slot = null;
            var cssTimer = null;
            var bootTimer = null;
            var firstScreen = null;
            var unstyled = 0;

            function clearCssTimer() {
                if (cssTimer !== null) {
                    clearTimeout(cssTimer);
                    cssTimer = null;
                }
            }

            function clearBootTimer() {
                if (bootTimer !== null) {
                    clearTimeout(bootTimer);
                    bootTimer = null;
                }
            }

            function reveal() {
                if (unstyled === 0) clearCssTimer();
                if (unstyled || !drawn) return;
                clearBootTimer();
                container.style.visibility = '';
                if (!placeholder) return;
                container.style.minHeight = container.style.gridArea = container.style.minWidth = container.style.alignSelf = '';
                el.style.display = '';
                placeholder.remove();
                if (slot) slot.remove();
            }

            function showError(message) {
                clearCssTimer();
                clearBootTimer();
                if (firstScreen) {
                    firstScreen.disconnect();
                    firstScreen = null;
                }
                unstyled = 0;
                drawn = true;
                container.dataset.acError = 'true';
                var text = message
                    ? String(message)
                    : (host.lang === 'fr'
                        ? 'Impossible de charger le référentiel des cartes.'
                        : 'Failed to load card referential.');
                var alertBox = document.createElement('div');
                alertBox.className = 'ac-notice ac-notice--danger';
                alertBox.setAttribute('role', 'alert');
                var p = document.createElement('p');
                p.textContent = text;
                alertBox.appendChild(p);
                container.replaceChildren(alertBox);
                reveal();
            }

            if (shadow) {
                var ds = (config.designSystem && config.designSystem.css) || [];
                ds.concat((host.page.plugin === pluginId && host.page.css) || []).forEach(function (href) {
                    var link = document.createElement('link');
                    link.rel = 'stylesheet';
                    link.href = href;
                    link.onload = link.onerror = function () {
                        link.onload = link.onerror = null;
                        unstyled = Math.max(0, unstyled - 1);
                        reveal();
                    };
                    unstyled++;
                    mountRoot.appendChild(link);
                });
            }
            if (unstyled) {
                container.style.visibility = 'hidden';
                cssTimer = setTimeout(function () {
                    cssTimer = null;
                    unstyled = 0;
                    reveal();
                }, CSS_TIMEOUT_MS);
            }
            mountRoot.appendChild(container);

            if (placeholder) {
                slot = shadow ? mountRoot.appendChild(document.createElement('slot')) : null;
                if (!shadow) el.appendChild(placeholder);
                container.style.minHeight = '0';
                el.style.display = 'grid';
                container.style.gridArea = placeholder.style.gridArea = '1 / 1';
                container.style.minWidth = placeholder.style.minWidth = '0';
                container.style.alignSelf = 'start';
                firstScreen = new ResizeObserver(function (entries) {
                    if (!entries || !entries.length) return;
                    if (entries[0].contentRect.height < 1) return;
                    firstScreen.disconnect();
                    firstScreen = null;
                    drawn = true;
                    reveal();
                });
                firstScreen.observe(container);
                bootTimer = setTimeout(function () {
                    bootTimer = null;
                    if (!drawn) showError('');
                }, BOOT_TIMEOUT_MS);
            }
            mounts[pluginId] = { host: el, root: mountRoot, container: container, showError: showError };
            return mounts[pluginId];
        },

        on: function (type, fn) {
            if (!listeners[type]) throw new Error('[AlteredCore] unknown event ' + type);
            listeners[type].push(fn);
            return function () {
                listeners[type] = listeners[type].filter(function (f) { return f !== fn; });
            };
        },
    };

    new MutationObserver(function () {
        var next = currentTheme();
        if (next === host.theme) return;
        host.theme = next;
        Object.keys(mounts).forEach(function (id) { mounts[id].container.setAttribute('data-theme', next); });
        emit('theme', { theme: next });
    }).observe(root, { attributes: true, attributeFilter: ['data-theme'] });

    window.AlteredCore = host;
})();
