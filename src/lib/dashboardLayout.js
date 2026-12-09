// ── The user's Dashboard layout (P4-11) ──────────────────────────────────────
// Saved on the login itself (Supabase user data), so it follows the user to
// any device and each user has their own. A copy on the device makes it load
// at once and keeps working offline. No table needed.

import { useState } from "react";
import { supabase } from "./supabase";
import { useAuth } from "../context/AuthContext";
import { DEFAULT_ORDER } from "../components/dashboard/registry";

const KEY = "dash_layout";

/** Known ids only, every section present once, in the user's order */
const tidy = (layout) => {
  const order = (layout?.order || []).filter((id) =>
    DEFAULT_ORDER.includes(id),
  );
  DEFAULT_ORDER.forEach((id, i) => {
    if (!order.includes(id)) order.splice(Math.min(i, order.length), 0, id);
  });
  const hidden = (layout?.hidden || []).filter((id) =>
    DEFAULT_ORDER.includes(id),
  );
  return { order, hidden };
};

export function useDashboardLayout() {
  const { user } = useAuth();
  const [layout, setLayout] = useState(() => {
    let local = null;
    try {
      local = JSON.parse(localStorage.getItem(KEY) || "null");
    } catch {
      /* ignore */
    }
    return tidy(user?.user_metadata?.dashboard || local);
  });

  const save = (next) => {
    const t = tidy(next);
    setLayout(t);
    try {
      localStorage.setItem(KEY, JSON.stringify(t));
    } catch {
      /* ignore */
    }
    // to the login, in the background — the device copy covers a failure
    supabase.auth.updateUser({ data: { dashboard: t } }).catch(() => {});
  };

  return {
    layout,
    isDefault:
      !layout.hidden.length && layout.order.join() === DEFAULT_ORDER.join(),
    toggle: (id) =>
      save({
        ...layout,
        hidden: layout.hidden.includes(id)
          ? layout.hidden.filter((x) => x !== id)
          : [...layout.hidden, id],
      }),
    move: (id, by) => {
      const order = [...layout.order];
      const i = order.indexOf(id);
      const j = i + by;
      if (i < 0 || j < 0 || j >= order.length) return;
      [order[i], order[j]] = [order[j], order[i]];
      save({ ...layout, order });
    },
    show: (id) =>
      save({ ...layout, hidden: layout.hidden.filter((x) => x !== id) }),
    reset: () => save({ order: DEFAULT_ORDER, hidden: [] }),
  };
}
