import { createClient } from "@supabase/supabase-js";

// Points to the PLATFORM project (Crown Cars) — not the client's own DB.
// Licences are managed centrally by the platform owner only.
const platformClient = createClient(
  import.meta.env.VITE_PLATFORM_SUPABASE_URL,
  import.meta.env.VITE_PLATFORM_ANON_KEY,
  {
    auth: {
      storageKey: "sb-platform-auth-token",
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  },
);

// Paid add-ons from the last good check, so they still show during offline grace
const FEATURES_KEY = "cc_licence_features";

function rememberFeatures(features) {
  try {
    localStorage.setItem(FEATURES_KEY, JSON.stringify(features || {}));
  } catch {
    /* storage full or blocked — not important */
  }
}

function rememberedFeatures() {
  try {
    return JSON.parse(localStorage.getItem(FEATURES_KEY) || "{}") || {};
  } catch {
    return {};
  }
}

// Does this licence include a paid add-on? e.g. hasFeature(client, "accounts")
export function hasFeature(client, name) {
  return !!client?.features?.[name];
}

// If the licence server can't be reached, allow 24 hours from the last good check
function offlineGrace() {
  const lastCheck = localStorage.getItem("cc_last_valid_check");
  if (lastCheck) {
    const hoursSince = (Date.now() - parseInt(lastCheck)) / 1000 / 60 / 60;
    if (hoursSince < 24)
      return {
        valid: true,
        reason: "offline_grace",
        client: { features: rememberedFeatures() },
      };
  }
  return { valid: false, reason: "unreachable" };
}

export async function validateLicence(licenceKey) {
  try {
    // Checked through a database function that only returns this one key's
    // status — the licences table itself is not readable from outside
    const { data, error } = await platformClient.rpc("validate_licence", {
      p_key: licenceKey,
    });

    if (error) {
      console.error("Licence check failed:", error);
      return offlineGrace();
    }

    const licence = data?.[0];
    if (!licence) {
      return { valid: false, reason: "invalid_key" };
    }

    if (licence.status === "suspended") {
      return { valid: false, reason: "suspended", client: licence };
    }

    if (licence.status === "expired") {
      return { valid: false, reason: "expired", client: licence };
    }

    // Check expiry date
    if (licence.expires_at) {
      const expiry = new Date(licence.expires_at);
      if (expiry < new Date()) {
        return { valid: false, reason: "expired", client: licence };
      }
    }

    const features = licence.features || {};
    rememberFeatures(features);
    return { valid: true, client: { ...licence, features } };
  } catch (e) {
    console.error("Licence check failed:", e);
    return offlineGrace();
  }
}

// Tells the platform whether this site's add-on storage works — ticks
// "Connected" on the platform owner's licences page. Never blocks the app.
export async function reportAddonCheck(licenceKey, addon, ok) {
  if (!licenceKey) return;
  try {
    await platformClient.rpc("report_addon_check", {
      p_key: licenceKey,
      p_addon: addon,
      p_ok: !!ok,
    });
  } catch {
    /* not important — try again next time */
  }
}
