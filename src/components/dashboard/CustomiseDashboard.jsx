import Modal, { ModalFooter } from "../Modal";
import { SECTIONS } from "./registry";

// Show/hide and reorder the Dashboard's sections (P4-11). Changes apply as
// you make them; the layout is saved to your login.

const KIND = { alert: "Alert", figures: "Figures", list: "List" };

export default function CustomiseDashboard({ layout, available, onClose }) {
  const { order, hidden } = layout.layout;
  const list = order
    .map((id) => SECTIONS.find((s) => s.id === id))
    .filter((s) => s && available(s));

  return (
    <Modal title="Customise Dashboard" onClose={onClose} size="sm">
      <p className="text-xs text-gray-500 dark:text-gray-400 mb-3">
        Switch sections on or off and move them up or down. A hidden alert still
        shows a one-line warning at the top when something is urgent.
      </p>
      <ul className="divide-y divide-gray-100 dark:divide-gray-700">
        {list.map((s, i) => {
          const on = !hidden.includes(s.id);
          return (
            <li key={s.id} className="flex items-center gap-2 py-2">
              <label className="flex items-center gap-2 flex-1 min-w-0 text-sm cursor-pointer">
                <input
                  type="checkbox"
                  checked={on}
                  onChange={() => layout.toggle(s.id)}
                />
                <span className={on ? "" : "text-gray-400 dark:text-gray-500"}>
                  {s.label}
                </span>
                <span className="text-[11px] text-gray-400">
                  {KIND[s.kind]}
                </span>
              </label>
              <button
                className="btn-ghost px-2 py-1 text-xs"
                disabled={i === 0}
                aria-label={`Move ${s.label} up`}
                onClick={() => layout.move(s.id, -1)}
              >
                ↑
              </button>
              <button
                className="btn-ghost px-2 py-1 text-xs"
                disabled={i === list.length - 1}
                aria-label={`Move ${s.label} down`}
                onClick={() => layout.move(s.id, 1)}
              >
                ↓
              </button>
            </li>
          );
        })}
      </ul>
      <ModalFooter>
        <button
          className="btn-ghost mr-auto"
          onClick={layout.reset}
          disabled={layout.isDefault}
        >
          Show all and reset order
        </button>
        <button className="btn-primary" onClick={onClose}>
          Done
        </button>
      </ModalFooter>
    </Modal>
  );
}
