import type { AppSettings } from '../types/accounting';

function fallbackHashHex(input: string): string {
  // Deterministic 64-char hex hash fallback for non-HTTPS file:// offline contexts where crypto.subtle is unavailable
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  let h3 = 0x85ebca6b;
  let h4 = 0xc2b2ae35;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (ch + i), 0x85ebca6b) >>> 0;
    h3 = Math.imul(h3 ^ (ch * 31), 0xc2b2ae35) >>> 0;
    h4 = Math.imul(h4 ^ (ch + 17), 0x27d4eb2f) >>> 0;
  }
  return [h1, h2, h3, h4, h1 ^ h3, h2 ^ h4, (h1 + h2) >>> 0, (h3 + h4) >>> 0]
    .map((n) => n.toString(16).padStart(8, '0'))
    .join('');
}

export function generatePinSalt(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const bytes = new Uint8Array(12);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  }
  return `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

export async function hashPin(pin: string, salt: string): Promise<string> {
  const normalized = pin.trim();
  const payload = `haraj_pin_v1:${salt}:${normalized}`;
  if (typeof crypto !== 'undefined' && crypto.subtle && typeof TextEncoder !== 'undefined') {
    try {
      const encoded = new TextEncoder().encode(payload);
      const digest = await crypto.subtle.digest('SHA-256', encoded);
      return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
    } catch {
      return fallbackHashHex(payload);
    }
  }
  return fallbackHashHex(payload);
}

export async function verifyPin(pin: string, settings: AppSettings): Promise<boolean> {
  if (!settings.pinHash || !settings.pinSalt) return true;
  const computed = await hashPin(pin, settings.pinSalt);
  return computed === settings.pinHash;
}

export function hasPinConfigured(settings: AppSettings): boolean {
  return Boolean(settings.pinHash && settings.pinSalt);
}
