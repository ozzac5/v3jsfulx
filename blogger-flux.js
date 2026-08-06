/* ============================================================
 * Blogger-Flux v3.1.1 — Safelink Engine (Simple 2-Step Flow)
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
 *  AD BANNERS (v3.1.1):
 *    Built-in rotating image ad banners (Monetag, etc.)
 *    - ad_images: array of image/GIF URLs
 *    - ad_links:  array of click URLs
 *    - ad_rotate_seconds: rotation interval (default 9)
 *    Two positions: ad above timer, ad below button
 *
 *  SMART LINK POPUP (v3.1.1):
 *    Opens when clicking Next button.
 *    - smart_link_url: popup URL
 *    - smart_link_cookie_hours: cooldown in hours (default 24)
 *    - Only fires once per cooldown period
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
    url_param:    'url',       // query param name for target URL
    url_encoding: 'base64',    // 'base64' or 'plain'

    /* --- Multi-page --- */
    max_pages:      3,         // pages to visit before redirecting to Adlinkfly
    safelink_posts: [],        // blog post URLs (empty = auto-detect via Feed API)
    feed_max_results: 50,

    /* --- Adlinkfly bridge --- */
    adlinkfly_enabled:           false,
    adlinkfly_domain:            '',
    adlinkfly_api_key:           '',
    adlinkfly_use_full_endpoint: true,
    pass_param:                 'bflux_pass',

    /* --- Timer --- */
    delay_seconds: 10,         // countdown duration in seconds

    /* --- Button text --- */
    timer_text:     'Loading Link ... Wait {s} Seconds',
    btn_next_text:  'Next',
    btn_final_text: 'Get Link',

    /* --- Colors --- */
    timer_text_color: '#333333',
    btn_bg_color:     '#007BFF',   // Bootstrap blue
    btn_text_color:   '#FFFFFF',
    btn_hover_color:  '#0056b3',
    btn_radius:       '6px',
    page_info_color:  '#007BFF',

    /* --- Rotating Ad Banners (Monetag etc.) ---
     *
     *  ad_images:  array of image/GIF URLs to rotate
     *  ad_links:   array of click URLs to rotate
     *  ad_rotate_seconds: change image every N seconds (default 9)
     *  ad_show_above: show ad banner above timer/button (true/false)
     *  ad_show_below: show ad banner below timer/button (true/false)
     *
     *  Example:
     *    ad_images: ['https://example.com/ad1.jpg', 'https://example.com/ad2.gif'],
     *    ad_links:  ['https://omg10.com/4/10808457', 'https://omg10.com/4/11062635'],
     *    ad_rotate_seconds: 9,
     *    ad_show_above: true,
     *    ad_show_below: true
     */
    ad_images:          [],
    ad_links:           [],
    ad_rotate_seconds:  9,
    ad_show_above:      true,
    ad_show_below:      true,

    /* --- Custom ad HTML (fallback, used only if ad_images is empty) ---
     *   ads_above: HTML above the timer/button
     *   ads_below: HTML below the timer/button
     *   NOTE: <script> tags inside innerHTML do NOT execute.
     *         Use ad_images/ad_links for rotating banners instead.
     */
    ads_above: '',
    ads_below: '',

    /* --- Smart Link Popup ---
     *  Opens when clicking the Next button.
     *  Only fires once per cooldown period (smart_link_cookie_hours).
     *
     *  smart_link_enabled:      true/false
     *  smart_link_url:          URL to open in popup
     *  smart_link_cookie_hours: cooldown in hours (default 24)
     *                           After firing, won't fire again for N hours.
     *                           Set to 0 to fire on every Next click.
     */
    smart_link_enabled:      false,
    smart_link_url:          '',
    smart_link_cookie_hours: 24,

    /* --- Anti-Adblock (optional) --- */
    anti_adblock_enabled:  false,
    anti_adblock_title:    'Adblock Detected',
    anti_adblock_message:  'Please disable adblock to proceed.',

    /* --- Behavior --- */
    disable_right_click:        true,
    disable_devtools_shortcuts: true,

    /* --- Container (advanced) ---
     * If set, safelink UI goes into this element ID.
     * If empty, auto-detects position below the header.
     * NOTE: You can also just add <div id='bflux-container'></div>
     *       in your template — the script will find it automatically. */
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
    var a = ['[Blogger-Flux v3.1.1]'];
    for (var i = 0; i < arguments.length; i++) a.push(arguments[i]);
    try { console.log.apply(console, a); } catch (e) {}
  }

  /* ==========================================================
   * 3) STATE MANAGEMENT (sessionStorage)
   *
   *  Session state: target URL + page counter (persists across navigations)
   *  Page state:    flow step + timer remaining (persists across reloads)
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
   *
   *  Fires when the Next button is clicked.
   *  Uses localStorage cooldown — only fires once per
   *  smart_link_cookie_hours hours.
   * ========================================================== */
  var SL_KEY = 'bflux_sl_ts';

  function shouldFireSmartLink() {
    if (!C.smart_link_enabled || !C.smart_link_url) return false;
    try {
      var ts = parseInt(localStorage.getItem(SL_KEY), 10);
      var hours = C.smart_link_cookie_hours || 24;
      // If hours is 0, fire every time
      if (hours <= 0) return true;
      // If no timestamp or expired, fire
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
        // Popup blocked — try location.href after short delay
        log('smart link: popup blocked, will try redirect');
        markSmartLinkFired();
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
   *
   *  Priority:
   *    1. Existing #bflux-container in the DOM (user manually placed it)
   *    2. C.container_id if configured
   *    3. Auto-insert AFTER the header/navigation element
   *    4. Auto-insert at the TOP of the main content area
   *    5. Fallback: top of <body>
   * ========================================================== */
  function findOrCreateContainer() {

    // --- Priority 1: User already added <div id='bflux-container'> in template ---
    var existing = document.getElementById('bflux-container');
    if (existing) {
      log('found existing #bflux-container in DOM');
      return existing;
    }

    // --- Priority 2: User set container_id in config ---
    if (C.container_id) {
      var el = document.getElementById(C.container_id);
      if (el) {
        log('found container_id:', C.container_id);
        return el;
      }
    }

    // --- Priority 3: Insert AFTER the header/navigation ---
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

    // --- Priority 4: Insert at the TOP of the main content area ---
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

    // --- Priority 5: Fallback — top of <body> ---
    var container3 = document.createElement('div');
    container3.id = 'bflux-container';
    document.body.insertBefore(container3, document.body.firstChild);
    log('inserted at top of body (fallback)');
    return container3;
  }

  /* ==========================================================
   * 10) ROTATING AD BANNER
   *
   *  Creates a self-contained rotating image ad.
   *  No <script> tags in innerHTML — the rotation logic
   *  is built into the script itself.
   * ========================================================== */
  var adRotationTimer = null;

  function createAdBanner(positionSuffix) {
    // positionSuffix: 'above' or 'below'
    if (!C.ad_images || C.ad_images.length === 0) return null;

    var wrapper = document.createElement('div');
    wrapper.className = 'bflux-ad-banner';

    var link = document.createElement('a');
    link.id = 'bflux-ad-link-' + positionSuffix;
    link.target = '_blank';
    link.rel = 'nofollow';

    // Set initial link
    var linkIdx = 0;
    if (C.ad_links && C.ad_links.length > 0) {
      link.href = C.ad_links[0];
    }

    var img = document.createElement('img');
    img.id = 'bflux-ad-img-' + positionSuffix;
    img.src = C.ad_images[0];
    img.alt = 'Ad';
    img.className = 'bflux-ad-img';

    link.appendChild(img);
    wrapper.appendChild(link);

    // Start rotation if more than 1 image
    if (C.ad_images.length > 1) {
      var imgIdx = 0;
      var interval = (C.ad_rotate_seconds || 9) * 1000;

      setInterval(function () {
        imgIdx = (imgIdx + 1) % C.ad_images.length;
        img.src = C.ad_images[imgIdx];

        if (C.ad_links && C.ad_links.length > 0) {
          linkIdx = (linkIdx + 1) % C.ad_links.length;
          link.href = C.ad_links[linkIdx];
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

  /* --- Timer completed → show Next/Get Link button --- */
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

  /* --- Next button click → fire smart link + navigate --- */
  function onNextClick() {
    // Fire smart link popup BEFORE navigation (if cooldown allows)
    fireSmartLink();

    // Small delay so the popup can open before navigation
    setTimeout(function () {
      clearPageState();
      var s = loadSession();
      if (!s) return;

      // If this is the last page → redirect to Adlinkfly
      if (s.currentPage >= s.maxPages) {
        clearSession();
        var target = getTargetUrl();
        if (!target) { alert('No target URL.'); return; }
        window.location.href = addPassParam(buildFinalUrl(target));
        return;
      }

      // Otherwise → go to next page
      s.currentPage++;
      saveSession(s);

      pickRandomPost(function (postUrl) {
        var target = getTargetUrl();
        var sep = postUrl.indexOf('?') !== -1 ? '&' : '?';
        var newUrl = postUrl + sep + C.url_param + '=' + encodeURIComponent(encodeTargetUrl(target));
        log('page', s.currentPage, '/', s.maxPages, '→', newUrl);
        window.location.href = newUrl;
      });
    }, 150); // 150ms delay for popup to open
  }

  /* ==========================================================
   * 12) RENDER
   *
   *  CRITICAL: We NEVER use container.innerHTML = ''
   *  Instead, we only remove our own #bflux-wrap element.
   *  The article content is NEVER touched.
   * ========================================================== */
  function render(container) {
    var session = loadSession();
    var last = isLastPage();

    // --- Remove only our own previous content ---
    var oldWrap = document.getElementById('bflux-wrap');
    if (oldWrap && oldWrap.parentNode) {
      oldWrap.parentNode.removeChild(oldWrap);
    }

    // --- Build the safelink UI ---
    var wrap = document.createElement('div');
    wrap.id = 'bflux-wrap';

    // Page indicator
    if (session && session.maxPages > 1) {
      var info = document.createElement('div');
      info.id = 'bflux-page-info';
      info.textContent = 'Step ' + session.currentPage + ' of ' + session.maxPages;
      wrap.appendChild(info);
    }

    // ====== AD BANNER: ABOVE ======
    var hasAdImages = C.ad_images && C.ad_images.length > 0;

    if (hasAdImages && C.ad_show_above) {
      var bannerAbove = createAdBanner('above');
      if (bannerAbove) wrap.appendChild(bannerAbove);
    } else if (C.ads_above) {
      var adA = document.createElement('div');
      adA.className = 'bflux-ad';
      adA.innerHTML = C.ads_above;
      wrap.appendChild(adA);
    }

    // --- Timer section (Step 1) — NO background, NO "advertisement" label ---
    var timerDiv = document.createElement('div');
    timerDiv.id = 'bflux-timer';
    timerDiv.style.display = 'none';

    var timerText = document.createElement('div');
    timerText.id = 'bflux-timer-text';
    timerText.className = 'bflux-timer-text';
    timerText.textContent = C.timer_text.replace('{s}', C.delay_seconds);
    timerDiv.appendChild(timerText);

    wrap.appendChild(timerDiv);

    // --- Button section (Step 2) — NO background, NO "advertisement" label ---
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

    // ====== AD BANNER: BELOW ======
    if (hasAdImages && C.ad_show_below) {
      var bannerBelow = createAdBanner('below');
      if (bannerBelow) wrap.appendChild(bannerBelow);
    } else if (C.ads_below) {
      var adB = document.createElement('div');
      adB.className = 'bflux-ad';
      adB.innerHTML = C.ads_below;
      wrap.appendChild(adB);
    }

    // --- Append to container (NOT innerHTML replacement) ---
    container.appendChild(wrap);

    // --- State restore ---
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
      /* Container — full width, clear floats, separate from article */
      '#bflux-container{width:100%;clear:both;margin:0;padding:0;}',

      /* Wrapper — centered, NO background */
      '#bflux-wrap{max-width:700px;margin:15px auto;padding:15px 20px;text-align:center;font-family:Arial,Helvetica,sans-serif;}',

      /* Page indicator */
      '#bflux-page-info{margin-bottom:10px;font-size:13px;font-weight:600;color:' + C.page_info_color + ';}',

      /* Timer — NO background */
      '#bflux-timer{padding:25px 15px;}',

      /* Timer text */
      '.bflux-timer-text{font-size:18px;font-weight:600;color:' + C.timer_text_color + ';line-height:1.5;}',

      /* Button area — NO background */
      '#bflux-btn{padding:25px 15px;}',

      /* Blue "Next" / "Get Link" button — Bootstrap style */
      '.bflux-next-btn{display:inline-block;padding:10px 36px;font-size:16px;font-weight:600;',
      '  color:' + C.btn_text_color + ';background:' + C.btn_bg_color + ';border:1px solid ' + C.btn_bg_color + ';',
      '  border-radius:' + C.btn_radius + ';cursor:pointer;',
      '  transition:background .2s,border-color .2s,transform .1s;}',
      '.bflux-next-btn:hover{background:' + C.btn_hover_color + ';border-color:' + C.btn_hover_color + ';transform:translateY(-1px);}',
      '.bflux-next-btn:active{transform:translateY(0);}',

      /* Ad banner — rotating image ad */
      '.bflux-ad-banner{margin:15px 0;text-align:center;}',
      '.bflux-ad-banner a{display:inline-block;text-decoration:none;}',
      '.bflux-ad-img{max-width:100%;height:auto;border-radius:5px;box-shadow:0 4px 8px rgba(0,0,0,0.1);}',

      /* Custom ad HTML slot */
      '.bflux-ad{margin:10px 0;text-align:center;}',

      /* Anti-adblock overlay */
      '.bflux-adb-overlay{display:none;position:fixed;inset:0;background:rgba(0,0,0,.85);z-index:10000;text-align:center;}',
      '.bflux-adb-box{position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);',
      '  padding:30px 40px;background:#fff;border-radius:12px;min-width:300px;max-width:90%;}',
      '.bflux-adb-box h3{color:#dc3545;margin:0 0 10px 0;}',
      '.bflux-adb-box p{color:#555;margin:0;}'
    ].join('\n');
    document.head.appendChild(s);
  }

  /* ==========================================================
   * 14) ANTI-ADBLOCK
   * ========================================================== */
  function injectAdblockOverlay() {
    if (!C.anti_adblock_enabled) return;
    var ov = document.createElement('div');
    ov.className = 'bflux-adb-overlay';
    ov.innerHTML = '<div class="bflux-adb-box"><h3>' + C.anti_adblock_title + '</h3><p>' + C.anti_adblock_message + '</p></div>';
    document.body.appendChild(ov);
    var blocked = false;
    fetch(new Request('https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js'))
      .catch(function () { blocked = true; })
      .then(function () { if (blocked) { ov.style.display = 'block'; timerCount = 99999; } });
  }

  /* ==========================================================
   * 15) BOOTSTRAP
   * ========================================================== */
  function boot() {
    // Only activate when ?url= parameter exists
    var target = getTargetUrl();
    if (!target) { log('no ?url= — normal visit, script idle'); return; }

    log('activating safelink — target:', target);

    // Initialize or resume session
    var session = loadSession();
    if (!session) {
      session = { targetUrl: target, currentPage: 1, maxPages: C.max_pages };
      saveSession(session);
    }
    log('page', session.currentPage, 'of', session.maxPages);

    // Find or create container (NEVER touches article content)
    var container = findOrCreateContainer();
    if (!container) { log('no container found — abort'); return; }

    // Render the safelink UI (only appends, never clears article)
    injectCSS();
    render(container);
    injectAdblockOverlay();

    // Disable right-click
    if (C.disable_right_click) {
      document.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    }
    // Disable DevTools shortcuts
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
