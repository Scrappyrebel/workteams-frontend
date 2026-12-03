import { supabase } from "./supabase";
import { TIERS } from "./tiers";
import { buildTierPriceReadout } from "./tier-price-read.mjs";

// Whether the signed-in user is the product owner. Answered by the
// server (/api/admin/tier-prices checks PRODUCT_OWNER_EMAIL, which has no
// hard-coded fallback) — the UI never decides privilege from an email
// constant. Result is cached per page load.
let ownerCheckCache = null;
export async function isProductOwner() {
  if (ownerCheckCache !== null) return ownerCheckCache;
  try {
    const { data: { session } } = await supabase().auth.getSession();
    if (!session?.access_token) {
      ownerCheckCache = false;
      return false;
    }
    const res = await fetch("/api/admin/tier-prices", {
      headers: { Authorization: `Bearer ${session.access_token}` },
    });
    const json = await res.json().catch(() => ({}));
    ownerCheckCache = res.ok && json.isProductOwner === true;
  } catch {
    ownerCheckCache = false;
  }
  return ownerCheckCache;
}

// Tier prices, from the database when available, falling back to the
// approved example prices in lib/tiers.js when the price table is missing
// or contains invalid data. The readout identifies whether each displayed
// value was verified from storage or came from an approved fallback.
export async function getTierPriceReadout() {
  try {
    const { data, error } = await supabase().from("product_tiers").select("tier, price");
    if (error || !data || data.length === 0) {
      return buildTierPriceReadout([], TIERS);
    }
    return buildTierPriceReadout(data, TIERS);
  } catch {
    return buildTierPriceReadout([], TIERS);
  }
}

export async function getTierPrices() {
  const readout = await getTierPriceReadout();
  Object.defineProperties(readout.prices, {
    __priceSource: { value: readout.source, enumerable: false },
    __fallbackTiers: { value: readout.fallbackTiers, enumerable: false },
  });
  return readout.prices;
}