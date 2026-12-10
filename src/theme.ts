/** Pure black background (for OLED screens). A per-device choice, kept on this device. */
const KEY = 'theme.black';
export const isBlack = () => { try { return localStorage.getItem(KEY) === '1'; } catch { return false; } };

export function applyTheme() {
  const black = isBlack();
  document.documentElement.dataset.theme = black ? 'black' : '';
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', black ? '#000000' : '#0b0d10');
}

export function setBlack(on: boolean) {
  try { localStorage.setItem(KEY, on ? '1' : '0'); } catch { /* private mode */ }
  applyTheme();
}
