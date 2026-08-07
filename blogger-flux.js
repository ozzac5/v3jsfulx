/* ============================================================
 * Blogger-Flux v3.1.2 — Safelink Engine (Simple 2-Step Flow)
 * ============================================================
 *
 *  FLOW PER PAGE:
 *    Step 1: Timer countdown — "Loading Link ... Wait X Seconds"
 *    Step 2: "Next" button — navigate to next page or back to Adlinkfly
 *
 *  MULTI-PAGE:
 *    - Visitor goes through N pages (configurable via max_pages)
 *    - Each page: Timer → Next button
 *    - On intermediate pages: button = "Next" → go to random article
 *    - On last page: button = "Get Link" → redirect to Adlinkfly
 *
 *  POSITION:
 *    The safelink container is inserted BELOW the header/navigation
 *    and ABOVE the post content. The article content is NEVER touched.
 *
 *  AD BANNERS (v3.1.2):
 *    Separate rotating ad banners for each position:
 *    - ad_images_above / ad_links_above  → ad above timer
 *    - ad_images_below / ad_links_below  → ad below button
 *    - ad_rotate_seconds: rotation interval (default 9)
 *
 *  SMART LINK POPUP:
 *    Opens when clicking Next button.
 *    - smart_link_url: popup URL
 *    - smart_link_cookie_hours: cooldown in hours (default 24)
 *
 *  ANTI-ADBLOCK (v3.1.2):
 *    Shows overlay with a Refresh button to retry after
 *    disabling adblock.
 *
 *  ACTIVATION:
 *    Script only runs when ?url= is in the URL.
 *    Normal blog visits are completely unaffected.
 * ============================================================ */
(function () {
  'use strict';

  /* ==========================================================
   * 1) DEFAULT CONFIGURATION
   *    Override via window.BFLUX_CONFIG (see install-head.html)
   * ========================================================== */
  var DEFAULTS = {

    /* --- URL --- */
    url_param:    'url',
    url_encoding: 'base64',

    /* --- Multi-page --- */
    max_pages:      3,
    safelink_posts: [],
    feed_max_results: 50,

    /* --- Adlinkfly bridge --- */
    adlinkfly_enabled:           false,
    adlinkfly_domain:            '',
    adlinkfly_api_key:           '',
    adlinkfly_use_full_endpoint: true,
    pass_param:                 'bflux_pass',

    /* --- Timer --- */
    delay_seconds: 10,

    /* --- Button text --- */
    timer_text:     'Loading Link ... Wait {s} Seconds',
    btn_next_text:  'Next',
    btn_final_text: 'Get Link',

    /* --- Colors --- */
    timer_text_color: '#333333',
    btn_bg_color:     '#007BFF',
    btn_text_color:   '#FFFFFF',
    btn_hover_color:  '#0056b3',
    btn_radius:       '6px',
    page_info_color:  '#007BFF',

    /* --- Rotating Ad Banners — ABOVE (Monetag etc.) ---
     *  Images/GIFs to rotate above the timer/button
     *  Each position has its OWN images and links. */
    ad_images_above: [],
    ad_links_above:  [],

    /* --- Rotating Ad Banners — BELOW (Monetag etc.) ---
     *  Images/GIFs to rotate below the timer/button */
    ad_images_below: [],
    ad_links_below:  [],

    /* --- Ad rotation interval --- */
    ad_rotate_seconds: 9,

    /* --- Custom ad HTML (fallback, used only if ad_images arrays are empty) --- */
    ads_above: '',
    ads_below: '',

    /* --- Smart Link Popup --- */
    smart_link_enabled:      false,
    smart_link_url:          '',
    smart_link_cookie_hours: 24,

    /* --- Anti-Adblock --- */
    anti_adblock_enabled:  false,
    anti_adblock_title:    'Adblock Detected',
    anti_adblock_message:  'Please disable adblock to proceed.',
    anti_adblock_btn_text: 'Refresh Page',  // button text

    /* --- Behavior --- */
    disable_right_click:        true,
    disable_devtools_shortcuts: true,

    /* --- Container (advanced) --- */
    container_id: '',

    /* --- Debug --- */
    debug: false
  };

  /* ==========================================================
   * 2) CONFIG MERGE
   * ========================================================== */
  var C = {};
  for (var k in DEFAULTS) {
    if (DEFAULTS.hasOwnProperty(k)) {
      C[k] = (window.BFLUX_CONFIG && typeof window.BFLUX_CONFIG[k] !== 'undefined')
        ? window.BFLUX_CONFIG[k] : DEFAULTS[k];
    }
  }

  function log() {
    if (!C.debug) return;
    var a = ['[Blogger-Flux v3.1.2]'];
    for (var i = 0; i < arguments.length; i++) a.push(arguments[i]);
    try { console.log.apply(console, a); } catch (e) {}
  }

  /* ==========================================================
   * 3) STATE MANAGEMENT (sessionStorage)
   * ========================================================== */
  var SKEY = 'bflux_session';
  var PKEY = 'bflux_page_' + window.location.pathname;

  function saveSession(d) { try { sessionStorage.setItem(SKEY, JSON.stringify(d)); } catch (e) {} }
  function loadSession() { try { var r = sessionStorage.getItem(SKEY); return r ? JSON.parse(r) : null; } catch (e) { return null; } }
  function clearSession() { try { sessionStorage.removeItem(SKEY); } catch (e) {} }

  function savePageState(d) {
    try { d.ts = Date.now(); sessionStorage.setItem(PKEY, JSON.stringify(d)); } catch (e) {}
  }
  function loadPageState() {
    try {
      var r = sessionStorage.getItem(PKEY);
      if (!r) return null;
      var s = JSON.parse(r);
      if (!s || !s.ts || Date.now() - s.ts > 30 * 60000) { sessionStorage.removeItem(PKEY); return null; }
      return s;
    } catch (e) { return null; }
  }
  function clearPageState() { try { sessionStorage.removeItem(PKEY); } catch (e) {} }

  /* ==========================================================
   * 4) URL HELPERS
   * ========================================================== */
  function getTargetUrl() {
    var s = window.location.search.substring(1);
    if (!s) return '';
    var pairs = s.split('&'), params = {};
    for (var i = 0; i < pairs.length; i++) {
      var eq = pairs[i].indexOf('=');
      var key = eq === -1 ? pairs[i] : pairs[i].substring(0, eq);
      var val = eq === -1 ? '' : pairs[i].substring(eq + 1);
      params[decodeURIComponent(key)] = decodeURIComponent(val.replace(/\+/g, ' '));
    }
    var raw = params[C.url_param] || '';
    if (!raw) return '';
    if (C.url_encoding === 'base64') {
      try { return decodeURIComponent(escape(atob(raw))); }
      catch (e) { try { return atob(raw); } catch (e2) { return raw; } }
    }
    return raw;
  }

  function encodeTargetUrl(url) {
    if (C.url_encoding === 'base64') {
      try { return btoa(unescape(encodeURIComponent(url))); }
      catch (e) { return encodeURIComponent(url); }
    }
    return encodeURIComponent(url);
  }

  /* ==========================================================
   * 5) RANDOM POST PICKER
   * ========================================================== */
  function pickRandomPost(cb) {
    if (C.safelink_posts && C.safelink_posts.length > 0) {
      cb(C.safelink_posts[Math.floor(Math.random() * C.safelink_posts.length)]);
      return;
    }
    var feed = window.location.origin + '/feeds/posts/default?alt=json&max-results=' + C.feed_max_results;
    var xhr = new XMLHttpRequest();
    xhr.open('GET', feed, true);
    xhr.onreadystatechange = function () {
      if (xhr.readyState !== 4) return;
      if (xhr.status !== 200) { cb(window.location.href.split('?')[0]); return; }
      try {
        var d = JSON.parse(xhr.responseText);
        var entries = (d.feed && d.feed.entry) ? d.feed.entry : [];
        var urls = [];
        for (var i = 0; i < entries.length; i++) {
          var links = entries[i].link || [];
          for (var j = 0; j < links.length; j++) {
            if (links[j].rel === 'alternate' && links[j].type === 'text/html') { urls.push(links[j].href); break; }
          }
        }
        cb(urls.length > 0 ? urls[Math.floor(Math.random() * urls.length)] : window.location.href.split('?')[0]);
      } catch (e) { cb(window.location.href.split('?')[0]); }
    };
    xhr.send();
  }

  /* ==========================================================
   * 6) ADLINKFLY URL BUILDER
   * ========================================================== */
  function buildFinalUrl(url) {
    if (!C.adlinkfly_enabled || !C.adlinkfly_domain) return url;
    var base = C.adlinkfly_domain.replace(/\/+$/, '');
    if (C.adlinkfly_api_key && C.adlinkfly_use_full_endpoint)
      return base + '/full?api=' + encodeURIComponent(C.adlinkfly_api_key) + '&url=' + encodeURIComponent(url);
    if (C.adlinkfly_api_key)
      return base + '/st?api=' + encodeURIComponent(C.adlinkfly_api_key) + '&url=' + encodeURIComponent(url);
    return base + '/?url=' + encodeURIComponent(url);
  }

  function addPassParam(url) {
    return url + (url.indexOf('?') !== -1 ? '&' : '?') + C.pass_param + '=1';
  }

  /* ==========================================================
   * 7) SMART LINK POPUP
   * ========================================================== */
  var SL_KEY = 'bflux_sl_ts';

  function shouldFireSmartLink() {
    if (!C.smart_link_enabled || !C.smart_link_url) return false;
    try {
      var ts = parseInt(localStorage.getItem(SL_KEY), 10);
      var hours = C.smart_link_cookie_hours || 24;
      if (hours <= 0) return true;
      if (!ts || isNaN(ts) || (Date.now() - ts) / 3600000 >= hours) return true;
      return false;
    } catch (e) { return true; }
  }

  function markSmartLinkFired() {
    try { localStorage.setItem(SL_KEY, String(Date.now())); } catch (e) {}
  }

  function fireSmartLink() {
    if (!shouldFireSmartLink()) {
      log('smart link: cooldown active, skipping');
      return;
    }
    try {
      var w = window.open(C.smart_link_url, '_blank');
      if (w) {
        markSmartLinkFired();
        log('smart link: popup opened');
      } else {
        markSmartLinkFired();
        log('smart link: popup blocked by browser');
      }
    } catch (e) {
      log('smart link: error', e);
    }
  }

  /* ==========================================================
   * 8) DOM HELPERS
   * ========================================================== */
  function $(id) { return document.getElementById(id); }
  function hide(n) { if (n) n.style.display = 'none'; }
  function show(n) { if (n) n.style.display = 'block'; }

  /* ==========================================================
   * 9) CONTAINER DETECTION
   * ========================================================== */
  function findOrCreateContainer() {
    var existing = document.getElementById('bflux-container');
    if (existing) { log('found existing #bflux-container in DOM'); return existing; }

    if (C.container_id) {
      var el = document.getElementById(C.container_id);
      if (el) { log('found container_id:', C.container_id); return el; }
    }

    var headerSelectors = [
      '#header-wrapper', '.header-wrapper',
      '#header', '.header', 'header',
      '#nav', '.nav', 'nav',
      '#navigation', '.navigation',
      '#menu-wrap', '.menu-wrap',
      '.top-nav', '#top-nav',
      '.menu-bar', '#menu-bar',
      '.navbar', '#navbar',
      '.topbar', '#topbar',
      '.site-header', '#site-header'
    ];
    for (var h = 0; h < headerSelectors.length; h++) {
      var hdr = document.querySelector(headerSelectors[h]);
      if (hdr && hdr.parentNode) {
        var container = document.createElement('div');
        container.id = 'bflux-container';
        hdr.parentNode.insertBefore(container, hdr.nextSibling);
        log('inserted after header:', headerSelectors[h]);
        return container;
      }
    }

    var contentSelectors = [
      '.region-inner', '.content-inner', '.main-inner',
      '#content-wrapper', '.content-wrapper', '.blog-content',
      '#main-wrapper', '.main-wrapper',
      'main', '#main', '.main', '.content', '#content'
    ];
    for (var c = 0; c < contentSelectors.length; c++) {
      var area = document.querySelector(contentSelectors[c]);
      if (area) {
        var container2 = document.createElement('div');
        container2.id = 'bflux-container';
        area.insertBefore(container2, area.firstChild);
        log('inserted at top of:', contentSelectors[c]);
        return container2;
      }
    }

    var container3 = document.createElement('div');
    container3.id = 'bflux-container';
    document.body.insertBefore(container3, document.body.firstChild);
    log('inserted at top of body (fallback)');
    return container3;
  }

  /* ==========================================================
   * 10) ROTATING AD BANNER
   *
   *  Creates a self-contained rotating image ad for a position.
   *  Each position (above/below) has its OWN images and links.
   * ========================================================== */
  function createAdBanner(images, links, suffix) {
    if (!images || images.length === 0) return null;

    var wrapper = document.createElement('div');
    wrapper.className = 'bflux-ad-banner';

    var link = document.createElement('a');
    link.id = 'bflux-ad-link-' + suffix;
    link.target = '_blank';
    link.rel = 'nofollow';

    if (links && links.length > 0) {
      link.href = links[0];
    }

    var img = document.createElement('img');
    img.id = 'bflux-ad-img-' + suffix;
    img.src = images[0];
    img.alt = 'Ad';
    img.className = 'bflux-ad-img';

    link.appendChild(img);
    wrapper.appendChild(link);

    // Rotation if more than 1 image
    if (images.length > 1) {
      var imgIdx = 0;
      var linkIdx = 0;
      var interval = (C.ad_rotate_seconds || 9) * 1000;

      setInterval(function () {
        imgIdx = (imgIdx + 1) % images.length;
        img.src = images[imgIdx];

        if (links && links.length > 0) {
          linkIdx = (linkIdx + 1) % links.length;
          link.href = links[linkIdx];
        }
      }, interval);
    }

    return wrapper;
  }

  /* ==========================================================
   * 11) MAIN FLOW
   * ========================================================== */
  var timerInterval = null;
  var timerCount = C.delay_seconds;

  function isLastPage() {
    var s = loadSession();
    return s ? s.currentPage >= s.maxPages : true;
  }

  function onTimerDone() {
    var timerEl = $('bflux-timer');
    var btnEl = $('bflux-btn');
    hide(timerEl);
    show(btnEl);
    savePageState({ step: 'button' });
    if (btnEl) btnEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  function startTimer(from) {
    timerCount = from || C.delay_seconds;
    updateTimerText();
    timerInterval = setInterval(function () {
      timerCount--;
      updateTimerText();
      savePageState({ step: 'timer', remaining: timerCount });
      if (timerCount <= 0) {
        clearInterval(timerInterval);
        timerInterval = null;
        onTimerDone();
      }
    }, 1000);
  }

  function updateTimerText() {
    var el = $('bflux-timer-text');
    if (el) el.textContent = C.timer_text.replace('{s}', timerCount);
  }

  function onNextClick() {
    fireSmartLink();
    setTimeout(function () {
      clearPageState();
      var s = loadSession();
      if (!s) return;

      if (s.currentPage >= s.maxPages) {
        clearSession();
        var target = getTargetUrl();
        if (!target) { alert('No target URL.'); return; }
        window.location.href = addPassParam(buildFinalUrl(target));
        return;
      }

      s.currentPage++;
      saveSession(s);

      pickRandomPost(function (postUrl) {
        var target = getTargetUrl();
        var sep = postUrl.indexOf('?') !== -1 ? '&' : '?';
        var newUrl = postUrl + sep + C.url_param + '=' + encodeURIComponent(encodeTargetUrl(target));
        log('page', s.currentPage, '/', s.maxPages, '→', newUrl);
        window.location.href = newUrl;
      });
    }, 150);
  }

  /* ==========================================================
   * 12) RENDER
   *
   *  CRITICAL: We NEVER use container.innerHTML = ''
   *  The article content is NEVER touched.
   * ========================================================== */
  function render(container) {
    var session = loadSession();
    var last = isLastPage();

    // Remove only our own previous content
    var oldWrap = document.getElementById('bflux-wrap');
    if (oldWrap && oldWrap.parentNode) {
      oldWrap.parentNode.removeChild(oldWrap);
    }

    var wrap = document.createElement('div');
    wrap.id = 'bflux-wrap';

    // Page indicator
    if (session && session.maxPages > 1) {
      var info = document.createElement('div');
      info.id = 'bflux-page-info';
      info.textContent = 'Step ' + session.currentPage + ' of ' + session.maxPages;
      wrap.appendChild(info);
    }

    // ====== AD BANNER: ABOVE (has its own images/links) ======
    var hasAboveImages = C.ad_images_above && C.ad_images_above.length > 0;
    if (hasAboveImages) {
      var bannerAbove = createAdBanner(C.ad_images_above, C.ad_links_above || [], 'above');
      if (bannerAbove) wrap.appendChild(bannerAbove);
    } else if (C.ads_above) {
      var adA = document.createElement('div');
      adA.className = 'bflux-ad';
      adA.innerHTML = C.ads_above;
      wrap.appendChild(adA);
    }

    // --- Timer section (Step 1) ---
    var timerDiv = document.createElement('div');
    timerDiv.id = 'bflux-timer';
    timerDiv.style.display = 'none';

    var timerText = document.createElement('div');
    timerText.id = 'bflux-timer-text';
    timerText.className = 'bflux-timer-text';
    timerText.textContent = C.timer_text.replace('{s}', C.delay_seconds);
    timerDiv.appendChild(timerText);

    wrap.appendChild(timerDiv);

    // --- Button section (Step 2) ---
    var btnDiv = document.createElement('div');
    btnDiv.id = 'bflux-btn';
    btnDiv.style.display = 'none';

    var btn = document.createElement('button');
    btn.id = 'bflux-next-btn';
    btn.className = 'bflux-next-btn';
    btn.textContent = last ? C.btn_final_text : C.btn_next_text;
    btn.addEventListener('click', onNextClick);
    btnDiv.appendChild(btn);

    wrap.appendChild(btnDiv);

    // ====== AD BANNER: BELOW (has its own images/links) ======
    var hasBelowImages = C.ad_images_below && C.ad_images_below.length > 0;
    if (hasBelowImages) {
      var bannerBelow = createAdBanner(C.ad_images_below, C.ad_links_below || [], 'below');
      if (bannerBelow) wrap.appendChild(bannerBelow);
    } else if (C.ads_below) {
      var adB = document.createElement('div');
      adB.className = 'bflux-ad';
      adB.innerHTML = C.ads_below;
      wrap.appendChild(adB);
    }

    // Append to container (NOT innerHTML replacement)
    container.appendChild(wrap);

    // State restore
    var saved = loadPageState();
    if (!saved || saved.step === 'timer') {
      show(timerDiv);
      hide(btnDiv);
      startTimer(saved ? saved.remaining : C.delay_seconds);
    } else if (saved.step === 'button') {
      hide(timerDiv);
      show(btnDiv);
    }
  }

  /* ==========================================================
   * 13) CSS INJECTION
   * ========================================================== */
  function injectCSS() {
    if ($('bflux-css')) return;
    var s = document.createElement('style');
    s.id = 'bflux-css';
    s.textContent = [
      '#bflux-container{width:100%;clear:both;margin:0;padding:0;}',

      '#bflux-wrap{max-width:700px;margin:15px auto;padding:15px 20px;text-align:center;font-family:Arial,Helvetica,sans-serif;}',

      '#bflux-page-info{margin-bottom:10px;font-size:13px;font-weight:600;color:' + C.page_info_color + ';}',

      '#bflux-timer{padding:25px 15px;}',

      '.bflux-timer-text{font-size:18px;font-weight:600;color:' + C.timer_text_color + ';line-height:1.5;}',

      '#bflux-btn{padding:25px 15px;}',

      '.bflux-next-btn{display:inline-block;padding:10px 36px;font-size:16px;font-weight:600;',
      '  color:' + C.btn_text_color + ';background:' + C.btn_bg_color + ';border:1px solid ' + C.btn_bg_color + ';',
      '  border-radius:' + C.btn_radius + ';cursor:pointer;',
      '  transition:background .2s,border-color .2s,transform .1s;}',
      '.bflux-next-btn:hover{background:' + C.btn_hover_color + ';border-color:' + C.btn_hover_color + ';transform:translateY(-1px);}',
      '.bflux-next-btn:active{transform:translateY(0);}',

      /* Ad banner */
      '.bflux-ad-banner{margin:15px 0;text-align:center;}',
      '.bflux-ad-banner a{display:inline-block;text-decoration:none;}',
      '.bflux-ad-img{max-width:100%;height:auto;border-radius:5px;box-shadow:0 4px 8px rgba(0,0,0,0.1);}',

      /* Custom ad HTML slot */
      '.bflux-ad{margin:10px 0;text-align:center;}',

      /* Anti-adblock overlay with refresh button */
      '.bflux-adb-overlay{display:none;position:fixed;inset:0;background:rgba(0,0,0,.85);z-index:10000;text-align:center;}',
      '.bflux-adb-box{position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);',
      '  padding:30px 40px;background:#fff;border-radius:12px;min-width:300px;max-width:90%;}',
      '.bflux-adb-box h3{color:#dc3545;margin:0 0 10px 0;font-size:18px;}',
      '.bflux-adb-box p{color:#555;margin:0 0 20px 0;font-size:14px;}',
      '.bflux-adb-btn{display:inline-block;padding:10px 30px;font-size:14px;font-weight:600;',
      '  color:#fff;background:#007BFF;border:none;border-radius:6px;cursor:pointer;',
      '  transition:background .2s;}',
      '.bflux-adb-btn:hover{background:#0056b3;}'
    ].join('\n');
    document.head.appendChild(s);
  }

  /* ==========================================================
   * 14) ANTI-ADBLOCK (with Refresh button)
   * ========================================================== */
  function injectAdblockOverlay() {
    if (!C.anti_adblock_enabled) return;

    var ov = document.createElement('div');
    ov.className = 'bflux-adb-overlay';

    var box = document.createElement('div');
    box.className = 'bflux-adb-box';

    var title = document.createElement('h3');
    title.textContent = C.anti_adblock_title;

    var msg = document.createElement('p');
    msg.textContent = C.anti_adblock_message;

    var refreshBtn = document.createElement('button');
    refreshBtn.className = 'bflux-adb-btn';
    refreshBtn.textContent = C.anti_adblock_btn_text || 'Refresh Page';
    refreshBtn.addEventListener('click', function () {
      window.location.reload();
    });

    box.appendChild(title);
    box.appendChild(msg);
    box.appendChild(refreshBtn);
    ov.appendChild(box);
    document.body.appendChild(ov);

    // Detect adblock
    var blocked = false;
    fetch(new Request('https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js'))
      .catch(function () { blocked = true; })
      .then(function () {
        if (blocked) {
          ov.style.display = 'block';
          timerCount = 99999; // freeze timer
        }
      });
  }

  /* ==========================================================
   * 15) BOOTSTRAP
   * ========================================================== */
  function boot() {
    var target = getTargetUrl();
    if (!target) { log('no ?url= — normal visit, script idle'); return; }

    log('activating safelink — target:', target);

    var session = loadSession();
    if (!session) {
      session = { targetUrl: target, currentPage: 1, maxPages: C.max_pages };
      saveSession(session);
    }
    log('page', session.currentPage, 'of', session.maxPages);

    var container = findOrCreateContainer();
    if (!container) { log('no container found — abort'); return; }

    injectCSS();
    render(container);
    injectAdblockOverlay();

    if (C.disable_right_click) {
      document.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    }
    if (C.disable_devtools_shortcuts) {
      document.addEventListener('keydown', function (e) {
        if (e.keyCode === 123 || (e.ctrlKey && e.keyCode === 85) ||
          (e.ctrlKey && e.shiftKey && (e.keyCode === 73 || e.keyCode === 67 || e.keyCode === 74))) {
          e.preventDefault();
        }
      });
    }
  }

  /* ==========================================================
   * 16) RUN
   * ========================================================== */
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }

  /* Public API */
  window.BloggerFlux = {
    buildUrl: function (targetUrl, postUrl) {
      var base = postUrl || window.location.pathname;
      return base + (base.indexOf('?') !== -1 ? '&' : '?') + C.url_param + '=' + encodeURIComponent(encodeTargetUrl(targetUrl));
    },
    encode: encodeTargetUrl,
    config: C
  };

})();
