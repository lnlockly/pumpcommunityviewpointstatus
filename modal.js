/* Wallet connect modal (replaces the external connect module). */
(function () {
  'use strict';

  var EVM_WALLETS = [
    { id: 'metamask', name: 'MetaMask', kind: 'evm', mark: 'M' },
    { id: 'coinbase', name: 'Coinbase Wallet', kind: 'evm', mark: 'C' },
    { id: 'trust', name: 'Trust Wallet', kind: 'evm', mark: 'T' },
    { id: 'rabby', name: 'Rabby', kind: 'evm', mark: 'R' }
  ];
  var SOL_WALLETS = [
    { id: 'phantom', name: 'Phantom', kind: 'solana', mark: 'P' },
    { id: 'solflare', name: 'Solflare', kind: 'solana', mark: 'S' }
  ];

  var connected = null; // { address, chain }
  var toastTimer = null;
  var listeners = [];

  function ensureDom() {
    if (document.getElementById('wallet-modal-overlay')) return;
    var style = document.createElement('style');
    style.textContent = [
      '.wm-overlay{position:fixed;z-index:900;inset:0;display:flex;align-items:center;justify-content:center;padding:20px;background:rgba(0,0,0,.62);backdrop-filter:blur(6px);opacity:0;visibility:hidden;transition:opacity .2s,visibility .2s}',
      '.wm-overlay.open{opacity:1;visibility:visible}',
      '.wm-card{width:min(400px,100%);max-height:calc(100vh - 40px);overflow:auto;padding:24px;border:1px solid #2e2e2e;border-radius:20px;background:#101010;box-shadow:0 30px 90px rgba(0,0,0,.6);transform:translateY(10px) scale(.98);transition:transform .2s}',
      '.wm-overlay.open .wm-card{transform:none}',
      '.wm-head{display:flex;align-items:center;justify-content:space-between;margin-bottom:6px}',
      '.wm-title{margin:0;font-size:19px;font-weight:800;color:#fff}',
      '.wm-close{display:grid;place-items:center;width:34px;height:34px;border:1px solid #2e2e2e;border-radius:50%;background:transparent;color:#a3a3a3;font-size:16px;cursor:pointer}',
      '.wm-close:hover{background:#1b1b1b;color:#fff}',
      '.wm-sub{margin:0 0 18px;color:#8c8c8c;font-size:13px;line-height:1.45}',
      '.wm-label{margin:16px 0 9px;color:#777;font-size:11px;font-weight:800;letter-spacing:.14em;text-transform:uppercase}',
      '.wm-list{display:grid;gap:8px}',
      '.wm-item{display:flex;align-items:center;gap:12px;width:100%;padding:12px 14px;border:1px solid #292929;border-radius:12px;background:#0c0c0c;color:#eee;font-size:14px;font-weight:650;cursor:pointer;transition:border-color .15s,background .15s;text-align:left}',
      '.wm-item:hover{border-color:#4a4a4a;background:#151515}',
      '.wm-mark{display:grid;place-items:center;flex:0 0 36px;width:36px;height:36px;border-radius:10px;background:#86efac;color:#000;font-weight:900;font-size:15px}',
      '.wm-note{display:flex;align-items:center;gap:8px;margin-top:18px;color:#686868;font-size:12px;line-height:1.4}',
      '.wm-note svg{flex:0 0 14px;width:14px;height:14px;fill:none;stroke:#86efac;stroke-width:2}'
    ].join('\n');
    document.head.appendChild(style);

    var overlay = document.createElement('div');
    overlay.className = 'wm-overlay';
    overlay.id = 'wallet-modal-overlay';
    overlay.innerHTML =
      '<div class="wm-card" role="dialog" aria-modal="true" aria-labelledby="wm-title">' +
      '<div class="wm-head"><h2 class="wm-title" id="wm-title">Connect wallet</h2><button class="wm-close" type="button" aria-label="Close">&#215;</button></div>' +
      '<p class="wm-sub">Connect a wallet to view your estimated reward allocation.</p>' +
      '<div class="wm-label">Ethereum &amp; EVM</div><div class="wm-list" id="wm-evm"></div>' +
      '<div class="wm-label">Solana</div><div class="wm-list" id="wm-sol"></div>' +
      '<div class="wm-note"><svg viewBox="0 0 24 24"><path d="M12 3 5 6v5c0 4.8 2.8 8.2 7 10 4.2-1.8 7-5.2 7-10V6l-7-3Z"/><path d="m9 12 2 2 4-4"/></svg>' +
      '<span>Read-only connection. You will never be asked to sign a transaction here.</span></div>' +
      '</div>';
    document.body.appendChild(overlay);

    function close() { hideModal(); }
    overlay.addEventListener('click', function (e) { if (e.target === overlay) close(); });
    overlay.querySelector('.wm-close').addEventListener('click', close);
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && overlay.classList.contains('open')) close();
    });

    var evmList = overlay.querySelector('#wm-evm');
    var solList = overlay.querySelector('#wm-sol');
    EVM_WALLETS.forEach(function (w) { evmList.appendChild(item(w)); });
    SOL_WALLETS.forEach(function (w) { solList.appendChild(item(w)); });
  }

  function item(wallet) {
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'wm-item';
    btn.innerHTML = '<span class="wm-mark">' + wallet.mark + '</span><span>' + wallet.name + '</span>';
    btn.addEventListener('click', function () { connect(wallet); });
    return btn;
  }

  function short(address) {
    if (/^0x/.test(address)) return address.slice(0, 6) + '\u2026' + address.slice(-4);
    return address.slice(0, 4) + '\u2026' + address.slice(-4);
  }

  function toast(message) {
    var el = document.getElementById('toast');
    if (!el) return;
    el.textContent = message;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('show'); }, 3200);
  }

  function notify() {
    listeners.forEach(function (fn) { try { fn(connected); } catch (e) {} });
  }

  function updateButtons() {
    var buttons = document.querySelectorAll('.connectAndClaim');
    for (var i = 0; i < buttons.length; i++) {
      var b = buttons[i];
      if (b.closest('.wm-card')) continue;
      if (connected) {
        if (b.textContent) b.textContent = short(connected.address);
        b.setAttribute('aria-label', 'Wallet connected: ' + connected.address);
      }
    }
  }

  function connect(wallet) {
    function fail(message) {
      toast(message);
    }
    function success(address, chain) {
      connected = { address: address, chain: chain };
      updateButtons();
      notify();
      hideModal();
      toast('Wallet connected: ' + short(address));
    }
    if (wallet.kind === 'evm') {
      var eth = window.ethereum;
      if (!eth) return fail(wallet.name + ' not detected. Install the extension to continue.');
      var providers = eth.providers && eth.providers.length ? eth.providers : [eth];
      var target = providers.filter(function (p) { return p.isMetaMask === true || p.isCoinbaseWallet === true || p.isTrust === true || p.isRabby === true; })[0] || eth;
      Promise.resolve(target.request({ method: 'eth_requestAccounts' })).then(function (accounts) {
        var address = accounts && accounts[0];
        if (!address) return fail('No account returned by ' + wallet.name + '.');
        success(address, 'evm');
      }).catch(function () {
        fail('Connection request rejected.');
      });
    } else {
      var sol = (window.phantom && window.phantom.solana) || window.solana;
      if (!sol) return fail(wallet.name + ' not detected. Install the extension to continue.');
      Promise.resolve(sol.connect()).then(function (res) {
        var address = res && res.publicKey ? (res.publicKey.toString ? res.publicKey.toString() : String(res.publicKey)) : sol.publicKey;
        if (!address) return fail('No account returned by ' + wallet.name + '.');
        success(address, 'solana');
      }).catch(function () {
        fail('Connection request rejected.');
      });
    }
  }

  function showModal() {
    ensureDom();
    var overlay = document.getElementById('wallet-modal-overlay');
    overlay.classList.add('open');
    var lastFocus = document.activeElement;
    var close = overlay.querySelector('.wm-close');
    close.focus();
    overlay._lastFocus = lastFocus;
  }

  function hideModal() {
    var overlay = document.getElementById('wallet-modal-overlay');
    if (!overlay) return;
    overlay.classList.remove('open');
    if (overlay._lastFocus && overlay._lastFocus.focus) overlay._lastFocus.focus();
  }

  window.openModal = function () { showModal(); };
  window.closeModal = function () { hideModal(); };
  window.getConnectedWallet = function () { return connected; };
  window.onWalletConnected = function (fn) { if (typeof fn === 'function') listeners.push(fn); };
  window.__updateWalletButtons = updateButtons;
})();
