/* viewer/viewer.js — 발표 페이지 동작(화살표·목차·QR·전체화면·도움말·내려 읽기·인쇄). build.js 가 index.html 안에 끼워 넣는다. */
(function () {
  'use strict';

  const SLIDE_W = 1280;
  const SLIDE_H = 720;
  const HIDE_CHROME_AFTER = 2500; // 전체화면에서 조작 막대를 숨기기까지 기다리는 시간(ms)

  const $ = (id) => document.getElementById(id);
  const wrap = $('stageWrap');
  const stage = $('stage');
  const bar = $('bar');
  const slides = Array.from(stage.querySelectorAll('.deck-slide'));
  const total = slides.length;

  const counter = $('counter');
  const progress = $('progress');
  const prevBtn = $('prevBtn');
  const nextBtn = $('nextBtn');
  const tocBtn = $('tocBtn');
  const qrBtn = $('qrBtn');
  const fsBtn = $('fsBtn');
  const helpBtn = $('helpBtn');
  const toc = $('toc');
  const qr = $('qr');
  const qrCode = $('qrCode');
  const qrUrl = $('qrUrl');
  const qrHint = $('qrHint');
  const copyBtn = $('copyBtn');
  const qrBigBtn = $('qrBigBtn');
  const printBtn = $('printBtn');
  const help = $('help');
  const helpClose = $('helpClose');
  const rotateHint = $('rotateHint');
  const scrim = $('scrim');
  const tocItems = Array.from(toc.querySelectorAll('.toc-item'));

  let current = -1;
  let hideTimer = 0;
  let reading = false; // 휴대폰 세로: 장을 위아래로 이어 붙여 내려 읽는다
  const readingQuery = window.matchMedia('(orientation: portrait) and (max-width: 699px)');
  const canHover = window.matchMedia('(hover: hover)');
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  if (!total) {
    counter.textContent = '0 / 0';
    return;
  }

  /* ---------- 화면 맞춤: 1280×720 무대를 통째로 축소·확대 ---------- */
  function fit() {
    if (reading) { // 내려 읽기: 장마다 화면 폭에 맞춘다
      stage.style.transform = '';
      stage.style.setProperty('--fit', String(stage.clientWidth / SLIDE_W));
      return;
    }
    const scale = Math.min(wrap.clientWidth / SLIDE_W, wrap.clientHeight / SLIDE_H);
    stage.style.transform = `translate(-50%, -50%) scale(${scale})`;
  }
  if ('ResizeObserver' in window) new ResizeObserver(fit).observe(wrap);
  window.addEventListener('resize', fit);
  fit();

  /* ---------- 슬라이드 이동 ---------- */
  function indexFromHash() {
    const n = parseInt(location.hash.slice(1).replace(/^slide-?/i, ''), 10); // #3 과 #slide-3 둘 다
    return Number.isFinite(n) ? n - 1 : 0;
  }

  // scroll: 내려 읽기에서 그 장으로 화면을 옮길지(스크롤로 장이 바뀐 때는 false)
  function go(target, { scroll = true, behavior = 'smooth' } = {}) {
    const index = Math.max(0, Math.min(total - 1, target));
    if (index === current) { if (reading && scroll) scrollToSlide(index, behavior); return; }

    stage.dataset.dir = index > current ? 'next' : 'prev';
    slides.forEach((el, i) => {
      el.classList.toggle('is-active', i === index);
      el.setAttribute('aria-hidden', String(!reading && i !== index));
    });
    current = index;

    counter.textContent = `${index + 1} / ${total}`;
    progress.style.width = `${((index + 1) / total) * 100}%`;
    // disabled 대신 aria-disabled: 끝 장에 닿아도 버튼에 있던 초점이 사라지지 않는다
    prevBtn.setAttribute('aria-disabled', String(index === 0));
    nextBtn.setAttribute('aria-disabled', String(index === total - 1));
    tocItems.forEach((b) => b.classList.toggle('is-current', Number(b.dataset.go) === index));

    const hash = `#${index + 1}`;
    if (location.hash !== hash) {
      try { history.replaceState(null, '', hash); } catch (err) { location.hash = hash; }
    }
    if (isOpen(qr)) renderQr(); // 주소가 바뀌었으니 QR도 새로 그린다
    if (reading && scroll) scrollToSlide(index, behavior);
  }
  const next = () => go(current + 1);
  const prev = () => go(current - 1);

  prevBtn.addEventListener('click', prev);
  nextBtn.addEventListener('click', next);
  window.addEventListener('hashchange', () => go(indexFromHash()));
  slides.forEach((el, i) => { el.dataset.page = `${i + 1} / ${total}`; }); // 인쇄할 때 쪽 아래에 찍는 번호

  document.addEventListener('keydown', (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const onButton = e.target instanceof Element && e.target.closest('button');
    if (e.key === 'Tab') { trapFocus(e); return; }
    if (isOpen(toc) && moveInToc(e.key)) { e.preventDefault(); return; }
    switch (e.key) {
      case 'ArrowRight': case 'ArrowDown': case 'PageDown':
        e.preventDefault(); next(); break;
      case ' ':
        if (onButton) return; // 버튼에 초점이 있으면 버튼이 처리한다
        e.preventDefault(); next(); break;
      case 'ArrowLeft': case 'ArrowUp': case 'PageUp': case 'Backspace':
        e.preventDefault(); prev(); break;
      case 'Home': e.preventDefault(); go(0); break;
      case 'End': e.preventDefault(); go(total - 1); break;
      case 'Escape': closeAll(true); break;
      case 'f': case 'F': toggleFullscreen(); break;
      case '?': e.preventDefault(); togglePanel(help, helpBtn); break;
      default:
        if (/^[1-9]$/.test(e.key) && Number(e.key) <= total) go(Number(e.key) - 1); // 숫자 키: 그 장으로
        break;
    }
  });

  // 터치: 좌우로 밀어서 넘기기(위아래로 미는 것은 내려 읽기 스크롤로 둔다)
  function onSwipe(el, handler) {
    let start = null;
    el.addEventListener('touchstart', (e) => { const t = e.changedTouches[0]; start = [t.clientX, t.clientY]; }, { passive: true });
    el.addEventListener('touchend', (e) => {
      if (!start) return;
      const t = e.changedTouches[0];
      const dx = t.clientX - start[0];
      const dy = t.clientY - start[1];
      start = null;
      if (Math.abs(dx) >= 50 && Math.abs(dx) > Math.abs(dy) * 1.5) handler(dx);
    }, { passive: true });
  }
  onSwipe(wrap, (dx) => { if (dx < 0) next(); else prev(); });

  /* ---------- 휴대폰 세로: 내려 읽기 ---------- */
  let programmatic = false; // 버튼·키로 옮기는 동안에는 스크롤 위치로 장을 다시 고르지 않는다
  let releaseTimer = 0;
  function holdScroll() {
    programmatic = true;
    clearTimeout(releaseTimer);
    releaseTimer = setTimeout(() => { programmatic = false; }, 200);
  }
  function scrollToSlide(i, behavior) {
    holdScroll();
    slides[i].scrollIntoView({ block: 'start', behavior: reduceMotion.matches ? 'auto' : behavior });
  }
  // 화면 위쪽(장 높이의 절반 지점)에 걸친 장이 지금 장
  function slideAtScroll() {
    const line = 12 + slides[0].getBoundingClientRect().height / 2;
    const i = slides.findIndex((el) => el.getBoundingClientRect().bottom > line);
    return i === -1 ? total - 1 : i;
  }
  let scrollFrame = 0;
  window.addEventListener('scroll', () => {
    if (!reading) return;
    if (programmatic) { holdScroll(); return; }
    if (scrollFrame) return;
    scrollFrame = requestAnimationFrame(() => {
      scrollFrame = 0;
      if (!reading || programmatic) return; // 화면을 돌리는 중이면 이미 한 장씩 보기로 바뀌었을 수 있다
      go(slideAtScroll(), { scroll: false });
    });
  }, { passive: true });
  function setReading(on) {
    reading = on;
    document.documentElement.classList.toggle('reading', on);
    slides.forEach((el, i) => el.setAttribute('aria-hidden', String(!on && i !== current)));
    fit();
    if (on && current >= 0) scrollToSlide(current, 'auto');
  }
  const onReadingChange = () => setReading(readingQuery.matches);
  if (readingQuery.addEventListener) readingQuery.addEventListener('change', onReadingChange);
  else readingQuery.addListener(onReadingChange); // 옛 사파리

  /* ---------- 목차·QR·도움말 패널 ---------- */
  const PANELS = [[toc, tocBtn], [qr, qrBtn], [help, helpBtn]];
  const isOpen = (panel) => panel.classList.contains('is-open');
  const anyOpen = () => PANELS.some(([panel]) => isOpen(panel));
  const openPanel = () => (PANELS.find(([panel]) => isOpen(panel)) || [])[0];
  let opener = null; // 패널을 닫으면 초점을 돌려줄 곳

  function setOpen(panel, btn, open) {
    panel.classList.toggle('is-open', open);
    panel.setAttribute('aria-hidden', String(!open));
    btn.setAttribute('aria-expanded', String(open));
    if (panel === qr && !open) setQrBig(false); // 다음에 열 때는 작은 말풍선부터
    scrim.hidden = !anyOpen();
    if (open) { showChrome(); clearTimeout(hideTimer); } else { armHide(); }
  }
  // restoreFocus: 패널 안에 있던 초점을 연 버튼으로 되돌린다(Esc·바깥 클릭)
  function closeAll(restoreFocus) {
    const wasOpen = openPanel();
    PANELS.forEach(([panel, btn]) => setOpen(panel, btn, false));
    const lost = !document.activeElement || document.activeElement === document.body ||
      (wasOpen && wasOpen.contains(document.activeElement));
    if (restoreFocus && wasOpen && lost && opener) opener.focus();
  }
  // 하나를 열면 나머지는 닫는다. 연 뒤에는 초점을 패널 안으로 옮긴다.
  function togglePanel(panel, btn) {
    const open = !isOpen(panel);
    if (!open) { closeAll(true); return; }
    PANELS.forEach(([p, b]) => { if (p !== panel) setOpen(p, b, false); });
    opener = btn.offsetParent ? btn : (document.activeElement !== document.body ? document.activeElement : null);
    setOpen(panel, btn, true);
    if (panel === qr) renderQr();
    const target = panel === toc ? (tocItems[current] || tocItems[0]) : panel === qr ? copyBtn : helpClose;
    if (target) target.focus();
  }
  function focusables(panel) {
    return Array.from(panel.querySelectorAll('button, a[href], [tabindex]:not([tabindex="-1"])'))
      .filter((el) => !el.disabled && el.getClientRects().length);
  }
  // 패널이 열려 있으면 Tab·Shift+Tab 이 패널과 아래 조작 막대 안에서만 돈다.
  // 패널은 모달이 아니다: 목차·QR을 연 채로 막대의 ← → 로 장을 넘길 수 있다(QR 주소도 따라 바뀐다).
  function trapFocus(e) {
    const panel = openPanel();
    if (!panel) return;
    const items = focusables(panel).concat(focusables(bar));
    e.preventDefault();
    const i = items.indexOf(document.activeElement);
    const n = items.length;
    items[i === -1 ? 0 : (i + (e.shiftKey ? n - 1 : 1)) % n].focus();
  }
  // 목차가 열려 있을 때 ↑ ↓ Home End 는 장을 넘기지 않고 목차 항목 사이를 움직인다
  function moveInToc(key) {
    const i = tocItems.indexOf(document.activeElement);
    const from = i === -1 ? Math.max(0, current) : i;
    const to = { ArrowDown: from + 1, ArrowUp: from - 1, Home: 0, End: tocItems.length - 1 }[key];
    if (to === undefined) return false;
    const item = tocItems[Math.max(0, Math.min(tocItems.length - 1, to))];
    if (item) item.focus();
    return true;
  }

  tocBtn.addEventListener('click', () => togglePanel(toc, tocBtn));
  qrBtn.addEventListener('click', () => togglePanel(qr, qrBtn));
  helpBtn.addEventListener('click', () => togglePanel(help, helpBtn));
  helpClose.addEventListener('click', () => closeAll(true));
  $('tocClose').addEventListener('click', () => closeAll(true));
  onSwipe(toc, (dx) => { if (dx > 0) closeAll(true); }); // 목차를 오른쪽으로 밀어 닫기
  printBtn.addEventListener('click', () => { closeAll(); tocBtn.focus(); window.print(); });
  scrim.addEventListener('click', () => closeAll(true));
  toc.addEventListener('click', (e) => {
    const item = e.target.closest('.toc-item');
    if (!item) return;
    go(Number(item.dataset.go));
    closeAll();
    tocBtn.focus(); // 닫힌 목차 안에 초점이 남지 않게 목차 버튼으로
  });

  /* ---------- 휴대폰 세로 화면 안내(닫으면 이번 방문 동안 다시 안 보임) ---------- */
  const HINT_KEY = 'deck-rotate-hint-closed';
  try { if (sessionStorage.getItem(HINT_KEY)) rotateHint.classList.add('is-dismissed'); } catch (err) { /* 저장소를 못 쓰면 그냥 보인다 */ }
  $('rotateClose').addEventListener('click', () => {
    rotateHint.classList.add('is-dismissed');
    try { sessionStorage.setItem(HINT_KEY, '1'); } catch (err) { /* 무시 */ }
  });

  /* ---------- QR: 지금 페이지 주소 ---------- */
  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function qrSvg(text) {
    if (qrcode.stringToBytesFuncs && qrcode.stringToBytesFuncs['UTF-8']) {
      qrcode.stringToBytes = qrcode.stringToBytesFuncs['UTF-8'];
    }
    let code = null;
    let lastError = null;
    for (let type = 0; type <= 40 && !code; type += 1) {
      try {
        const c = qrcode(type, 'M');
        c.addData(text);
        c.make();
        code = c;
      } catch (err) { lastError = err; }
    }
    if (!code) throw lastError || new Error('주소가 너무 길어 QR로 만들 수 없습니다.');

    const n = code.getModuleCount();
    const margin = 2;
    const size = n + margin * 2;
    let d = '';
    for (let r = 0; r < n; r += 1) {
      for (let c = 0; c < n; c += 1) {
        if (code.isDark(r, c)) d += `M${c + margin} ${r + margin}h1v1h-1z`;
      }
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges" role="img" aria-label="현재 페이지 주소 QR 코드">` +
      `<rect width="${size}" height="${size}" fill="#fffdf8"/><path d="${d}" fill="#1f2e2a"/></svg>`;
  }

  function renderQr() {
    const url = location.href;
    qrUrl.textContent = url;
    try {
      if (typeof qrcode !== 'function') throw new Error('vendor/qrcode.min.js 가 포함되지 않았습니다.');
      qrCode.innerHTML = qrSvg(url);
    } catch (err) {
      qrCode.innerHTML = `<p class="qr-error">QR을 만들 수 없습니다.<br>${escapeHtml(err && err.message ? err.message : err)}</p>`;
    }
    if (location.protocol === 'file:') {
      qrHint.textContent = '지금은 내 컴퓨터의 파일 주소라서 휴대전화에서 열리지 않습니다. 웹에 올린 뒤 그 주소로 열면 바로 쓸 수 있습니다.';
      qrHint.classList.add('is-warn');
    } else {
      qrHint.textContent = '휴대전화 카메라로 스캔하면 이 발표 페이지가 열립니다.';
      qrHint.classList.remove('is-warn');
    }
  }

  // 투사 화면용 크게 보기
  function setQrBig(on) {
    qr.classList.toggle('is-big', on);
    qrBigBtn.setAttribute('aria-pressed', String(on));
    qrBigBtn.textContent = on ? '작게 보기' : '크게 보기';
  }
  qrBigBtn.addEventListener('click', () => setQrBig(!qr.classList.contains('is-big')));

  copyBtn.addEventListener('click', async () => {
    const original = '주소 복사';
    try {
      await navigator.clipboard.writeText(location.href);
      copyBtn.textContent = '복사했습니다';
    } catch (err) {
      copyBtn.textContent = '복사하지 못했습니다. 위 주소를 직접 선택해 주세요.';
    }
    setTimeout(() => { copyBtn.textContent = original; }, 1800);
  });

  /* ---------- 전체화면 ---------- */
  function toggleFullscreen() {
    if (!document.fullscreenEnabled) return;
    if (document.fullscreenElement) { document.exitFullscreen(); return; }
    const p = document.documentElement.requestFullscreen();
    if (p && p.catch) p.catch(() => {});
  }
  fsBtn.addEventListener('click', toggleFullscreen);
  if (!document.fullscreenEnabled) {
    fsBtn.disabled = true;
    fsBtn.title = '이 브라우저에서는 전체화면을 쓸 수 없습니다.';
  }
  document.addEventListener('fullscreenchange', () => {
    const on = Boolean(document.fullscreenElement);
    fsBtn.setAttribute('aria-pressed', String(on));
    fsBtn.textContent = on ? '전체화면 해제' : '전체화면';
    showChrome();
    armHide();
  });

  /* ---------- 전체화면에서 가만히 두면 조작 막대를 숨긴다 ---------- */
  function showChrome() { document.body.classList.remove('chrome-hidden'); }
  function armHide() {
    clearTimeout(hideTimer);
    if (!document.fullscreenElement || anyOpen()) return;
    hideTimer = setTimeout(() => {
      // 마우스가 막대 위에 있으면 기다린다. 터치 화면은 누른 뒤에도 :hover 가 남으므로 보지 않는다.
      if (canHover.matches && bar.matches(':hover')) { armHide(); return; }
      document.body.classList.add('chrome-hidden');
    }, HIDE_CHROME_AFTER);
  }
  ['mousemove', 'mousedown', 'keydown', 'touchstart'].forEach((ev) => {
    document.addEventListener(ev, () => { showChrome(); armHide(); }, { passive: true });
  });

  /* ---------- 시작 ---------- */
  setReading(readingQuery.matches);
  go(indexFromHash(), { behavior: 'auto' });
})();
