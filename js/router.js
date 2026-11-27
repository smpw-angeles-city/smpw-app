// Minimal hash router: #/path?key=value
let renderFn = () => {};

export function parseHash() {
  const h = location.hash.replace(/^#\/?/, '');
  const [path, q = ''] = h.split('?');
  return { path: path || '', params: Object.fromEntries(new URLSearchParams(q)) };
}

export function navigate(path, params) {
  const q = params && Object.keys(params).length ? `?${new URLSearchParams(params)}` : '';
  const target = `#/${path}${q}`;
  if (location.hash === target) renderFn();
  else location.hash = target;
}

// Re-render the current route in place (after a data change).
export function refresh() {
  renderFn();
}

export function startRouter(fn) {
  renderFn = fn;
  window.addEventListener('hashchange', fn);
  fn();
}
