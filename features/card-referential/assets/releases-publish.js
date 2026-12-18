/**
 * Release validation orchestrator for features/card-referential/admin/releases.php.
 *
 * Delegates card payload conversion and canonical common baseline selection to the shared
 * window.AlteredRender bundle (eliminating duplicate Vanilla JS logic), regenerates all 5 locales
 * for each stale print, uploads them to CardApi, and then submits the release form.
 */
(function () {
  'use strict';

  const PREVIEW_LANGS = ['en', 'fr', 'es', 'de', 'it'];

  const form = document.getElementById('cr-publish-form');
  if (!form) return;

  const rawCfg = form.getAttribute('data-cr-release-config');
  if (!rawCfg) return;

  let cfg;
  try {
    cfg = JSON.parse(rawCfg);
  } catch {
    return;
  }

  const staleItems = Array.isArray(cfg.staleItems) ? cfg.staleItems : [];
  if (staleItems.length === 0) return;

  const progressBox = document.getElementById('cr-publish-progress');
  const openBtn = document.querySelector('[data-cr-open="cr-publish-dialog"]');
  const dialog = document.getElementById('cr-publish-dialog');
  const allowStaleBox = form.querySelector('input[name="allowStaleVisuals"]');
  const dialogBodyP = dialog ? dialog.querySelector('.ac-dialog__body p') : null;
  let running = false;

  if (allowStaleBox && dialogBodyP && cfg.labels) {
    const syncConfirmCopy = function () {
      const nextText = allowStaleBox.checked ? cfg.labels.confirmSkip : cfg.labels.confirmVisuals;
      if (typeof nextText === 'string' && nextText.length > 0) {
        dialogBodyP.textContent = nextText;
      }
    };
    allowStaleBox.addEventListener('change', syncConfirmCopy);
    syncConfirmCopy();
  }

  function setProgress(tone, message, spinning) {
    if (!progressBox) return;
    progressBox.hidden = false;
    progressBox.className = 'ac-notice' + (tone ? ' ac-notice--' + tone : '');
    progressBox.setAttribute('role', tone === 'danger' ? 'alert' : 'status');
    progressBox.textContent = '';

    const wrap = document.createElement('div');
    const p = document.createElement('p');
    p.style.margin = '0';
    p.textContent = (spinning ? '⏳ ' : '') + message;
    wrap.appendChild(p);
    progressBox.appendChild(wrap);
  }

  function formatMsg(template, vars) {
    let out = String(template || '');
    for (const [k, v] of Object.entries(vars || {})) {
      out = out.replace('{' + k + '}', String(v));
    }
    return out;
  }

  function buildSetLogoUrl(setObj) {
    if (!setObj || !setObj.hasLogo) return null;
    const base = cfg.communityCdnUrl || cfg.cdnUrl || '';
    if (!base) return null;
    const ext = setObj.logoExtension || 'svg';
    const v = setObj.logoVersion ? '?v=' + setObj.logoVersion : '';
    return base + '/community/assets/logos/' + encodeURIComponent(setObj.reference) + '.' + ext + v;
  }

  async function fetchJson(url) {
    const res = await fetch(url, {
      credentials: 'same-origin',
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) {
      let detail = 'HTTP ' + res.status;
      try {
        const body = await res.json();
        detail = body.detail || body.error || detail;
      } catch {
        // ignore non-json error body
      }
      throw new Error(detail);
    }
    return res.json();
  }

  async function resolveCommonBaseline(card, refs, familyCache, commonCardCache, api) {
    const print = card.print || {};
    if (print.rarityReference !== 'R' || !print.cardFamilyId) return null;
    const apiBase = cfg.apiBase;
    let fam = familyCache.get(print.cardFamilyId);
    if (fam === undefined) {
      try {
        fam = await fetchJson(apiBase + '/cardapi?path=' + encodeURIComponent('/api/families/' + print.cardFamilyId));
      } catch {
        fam = null;
      }
      familyCache.set(print.cardFamilyId, fam);
    }
    const commonPrint = fam ? api.pickCanonicalCommon(fam.prints, print) : null;
    if (!commonPrint) return null;

    let commonDetail = commonCardCache.get(commonPrint.reference);
    if (commonDetail === undefined) {
      try {
        commonDetail = await fetchJson(apiBase + '/cardapi?path=' + encodeURIComponent('/api/cards/' + commonPrint.reference));
      } catch {
        commonDetail = null;
      }
      commonCardCache.set(commonPrint.reference, commonDetail);
    }
    return commonDetail ? api.toCardRenderDataFromApi(commonDetail, refs, null, api.DEFAULT_ART_CONFIG) : null;
  }

  async function regenerateOne(item, refs, setsByRef, familyCache, commonCardCache, api) {
    const ref = item.reference;
    const apiBase = cfg.apiBase;

    const card = await fetchJson(apiBase + '/cardapi?path=' + encodeURIComponent('/api/cards/' + ref));
    const commonCard = await resolveCommonBaseline(card, refs, familyCache, commonCardCache, api);
    const artRes = await fetch(apiBase + '/source-art?reference=' + encodeURIComponent(ref), {
      credentials: 'same-origin',
    });
    if (!artRes.ok) {
      throw new Error('Source art HTTP ' + artRes.status);
    }
    const sourceBlob = await artRes.blob();

    const printObj = card && card.print ? card.print : null;
    if (!printObj) {
      throw new Error('Card API response missing print payload for ' + ref);
    }
    const setObj = setsByRef.get(printObj.setReference) || item.set || null;
    const artConfig = Object.assign({}, api.DEFAULT_ART_CONFIG, printObj.artConfig || item.artConfig || {});
    const renderData = api.toCardRenderDataFromApi(card, refs, setObj, artConfig);
    const setLogoUrl = buildSetLogoUrl(setObj);

    const fd = new FormData();
    let assetBlob = null;
    let heroBlob = null;

    for (const lang of PREVIEW_LANGS) {
      const blobs = await api.exportImages(renderData, {
        locale: lang,
        assetsBaseUrl: cfg.assetsBaseUrl,
        cdnUrl: cfg.cdnUrl || undefined,
        communityCdnUrl: cfg.communityCdnUrl || cfg.cdnUrl || undefined,
        illustrationSource: sourceBlob,
        bgTransform: artConfig,
        setLogoSource: setLogoUrl,
        commonCard: commonCard || undefined,
        qrNonce: false,
      });
      fd.append('sd_' + lang, blobs.sdWebp, lang + '.webp');
      fd.append('hd_' + lang, blobs.hdJpg, lang + '.jpg');
      if (!assetBlob && blobs.assetWebp) assetBlob = blobs.assetWebp;
      if (!heroBlob && blobs.heroWebp) heroBlob = blobs.heroWebp;
    }

    if (!assetBlob) {
      throw new Error('Asset WebP generation returned empty result.');
    }
    fd.append('asset', assetBlob, 'asset.webp');
    if (heroBlob) {
      fd.append('hero', heroBlob, 'hero.webp');
    }
    fd.append('artConfig', JSON.stringify(artConfig));
    fd.append('reason', 'Auto-regenerate stale visuals on release');

    const uploadRes = await fetch(apiBase + '/upload-images?reference=' + encodeURIComponent(ref), {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'X-CSRF-Token': cfg.csrfToken || '' },
      body: fd,
    });
    if (!uploadRes.ok) {
      let detail = 'Upload HTTP ' + uploadRes.status;
      try {
        const body = await uploadRes.json();
        detail = body.detail || body.error || detail;
      } catch {
        // ignore non-json error body
      }
      throw new Error(detail);
    }
  }

  form.addEventListener('submit', async function (event) {
    if (form.dataset.visualsReady === '1') return;
    if (allowStaleBox && allowStaleBox.checked) return;
    event.preventDefault();
    if (running) return;
    running = true;

    if (dialog && typeof dialog.close === 'function' && dialog.open) {
      dialog.close();
    }
    if (openBtn) openBtn.disabled = true;

    const labels = cfg.labels || {};
    try {
      const api = window.AlteredRender;
      if (
        !api ||
        typeof api.exportImages !== 'function' ||
        typeof api.toCardRenderDataFromApi !== 'function' ||
        typeof api.pickCanonicalCommon !== 'function' ||
        !api.DEFAULT_ART_CONFIG
      ) {
        throw new Error(labels.rendererMissing || 'Universal card renderer is not loaded.');
      }

      setProgress('', labels.loadingRefs || 'Loading referentials…', true);
      const refs = await fetchJson(cfg.apiBase + '/cardapi?path=' + encodeURIComponent('/api/referentials'));
      const setsByRef = new Map((refs.sets || []).map((s) => [s.reference, s]));
      const familyCache = new Map();
      const commonCardCache = new Map();

      for (let i = 0; i < staleItems.length; i++) {
        const item = staleItems[i];
        setProgress(
          '',
          formatMsg(labels.regenStep || 'Regenerating visuals {done}/{total} ({ref})…', {
            done: i + 1,
            total: staleItems.length,
            ref: item.reference,
          }),
          true,
        );
        try {
          await regenerateOne(item, refs, setsByRef, familyCache, commonCardCache, api);
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          throw new Error(item.reference + ': ' + msg);
        }
      }

      setProgress('', labels.submitting || 'Creating release…', true);
      form.dataset.visualsReady = '1';
      form.submit();
    } catch (err) {
      running = false;
      if (openBtn) openBtn.disabled = false;
      const msg = err instanceof Error ? err.message : String(err);
      setProgress('danger', formatMsg(labels.regenError || 'Visual regeneration failed: {error}', { error: msg }), false);
    }
  });
})();
