// before the first drawing: the look and the size of the writing chosen on this device, so nothing flashes
(function () { try {
  var l = localStorage.getItem('ezpm2gui-theme'), s = localStorage.getItem('ez-text-size'), h = document.documentElement;
  var light = l === 'light' || (l === 'auto' && window.matchMedia('(prefers-color-scheme: light)').matches);
  h.setAttribute('data-theme', light ? 'light' : 'dark'); h.style.fontSize = s === 'larger' ? '118%' : s === 'large' ? '108%' : '';
} catch (e) { /* storage closed: the dark look */ } })();
