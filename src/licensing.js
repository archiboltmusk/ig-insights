/**
 * Pro licensing & plan limits configuration.
 * Supports Dodo Payments (recommended for India), Gumroad, Lemon Squeezy (legacy),
 * custom verify endpoints, or offline key format.
 */

export const FREE_LIMITS = {
  maxAccounts: 1,
  maxSnapshotsPerAccount: 2,
};

export const BILLING_CONFIG = {
  // 'dodo' | 'gumroad' | 'lemonsqueezy' | 'custom' | 'offline'
  provider: 'dodo',
  // Set to true only when testing against test.dodopayments.com
  dodoTestMode: false,
  // Disabled for store release readiness
  allowDemoKey: false,
  // Replace with your live Dodo Payments checkout URL before publishing
  checkoutUrl: '',
  // Required for Gumroad provider (your Gumroad product permalink / ID)
  gumroadProductId: '',
  // Optional custom verification endpoint when provider === 'custom'
  verifyUrl: '',
  // Demo key for local testing when allowDemoKey === true and provider === 'offline'
  demoKey: 'IGPRO-DEMO-2026-LOCAL',
};

export function getLicensingSecurityStatus() {
  const warnings = [];
  if (BILLING_CONFIG.provider === 'offline') {
    warnings.push('Billing provider is set to offline mode.');
  }
  if (BILLING_CONFIG.allowDemoKey) {
    warnings.push('allowDemoKey is enabled (disable before store release).');
  }
  if (BILLING_CONFIG.provider === 'dodo' && !BILLING_CONFIG.checkoutUrl) {
    warnings.push('Dodo Payments checkoutUrl is empty (add your live checkout URL before release).');
  }
  return {
    productionReady: warnings.length === 0,
    warnings,
  };
}

/**
 * Validate a Pro license key against the configured provider.
 * @param {string} rawKey
 * @returns {Promise<{ valid: boolean, reason?: string, networkError?: boolean }>}
 */
export async function validateLicenseKey(rawKey) {
  const key = String(rawKey || '').trim().toUpperCase();
  if (!key) {
    return { valid: false, reason: 'Please enter a license key.' };
  }

  if (BILLING_CONFIG.provider === 'offline' && BILLING_CONFIG.allowDemoKey && key === BILLING_CONFIG.demoKey) {
    return { valid: true };
  }

  if (BILLING_CONFIG.provider === 'dodo') {
    const endpoint = BILLING_CONFIG.dodoTestMode
      ? 'https://test.dodopayments.com/licenses/validate'
      : 'https://live.dodopayments.com/licenses/validate';
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ license_key: String(rawKey || '').trim() }),
      });
      const data = await res.json();
      if (data && data.valid === true) return { valid: true };
      return { valid: false, reason: data?.message || data?.error || 'Dodo Payments license key is invalid or expired.' };
    } catch {
      return { valid: false, networkError: true, reason: 'Network error while verifying Dodo Payments license.' };
    }
  }

  if (BILLING_CONFIG.provider === 'lemonsqueezy') {
    try {
      const res = await fetch('https://api.lemonsqueezy.com/v1/licenses/validate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ license_key: key }),
      });
      const data = await res.json();
      if (data && data.valid) return { valid: true };
      return { valid: false, reason: data?.error || 'Lemon Squeezy key is invalid or expired.' };
    } catch {
      return { valid: false, networkError: true, reason: 'Network error while verifying Lemon Squeezy license.' };
    }
  }

  if (BILLING_CONFIG.provider === 'gumroad') {
    try {
      const body = new URLSearchParams({
        product_id: BILLING_CONFIG.gumroadProductId,
        license_key: key,
      });
      const res = await fetch('https://api.gumroad.com/v2/licenses/verify', {
        method: 'POST',
        body,
      });
      const data = await res.json();
      if (data && data.success && !data.purchase?.refunded && !data.purchase?.chargebacked) {
        return { valid: true };
      }
      return { valid: false, reason: data?.message || 'Gumroad license key could not be verified.' };
    } catch {
      return { valid: false, networkError: true, reason: 'Network error while verifying Gumroad license.' };
    }
  }

  if (BILLING_CONFIG.provider === 'custom' && BILLING_CONFIG.verifyUrl) {
    try {
      const res = await fetch(BILLING_CONFIG.verifyUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ license_key: key }),
      });
      const data = await res.json();
      if (data && (data.valid || data.activated || data.success)) {
        return { valid: true };
      }
      return { valid: false, reason: data?.error || 'License key could not be verified.' };
    } catch {
      return { valid: false, reason: 'Network error while verifying license key.' };
    }
  }

  const looksValid = /^(IGPRO-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}|[A-F0-9]{8}-[A-F0-9]{4}-[A-F0-9]{4}-[A-F0-9]{4}-[A-F0-9]{12})$/.test(key);
  if (!looksValid) {
    return {
      valid: false,
      reason: BILLING_CONFIG.allowDemoKey ? `Invalid key format. Use IGPRO-XXXX-XXXX-XXXX (or ${BILLING_CONFIG.demoKey} for local testing).` : 'Invalid key format. Use IGPRO-XXXX-XXXX-XXXX.',
    };
  }

  return { valid: true };
}
