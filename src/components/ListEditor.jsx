import { useState } from "react";
import { toast } from "sonner";

// A short list of words edited as chips, e.g. the vehicle types in Settings.
//
//   items       — the words, in the order they're shown
//   onChange    — (newItems) → void
//   name        — what one of them is called, e.g. "vehicle type"
//   placeholder — example shown in the empty box
export default function ListEditor({ items, onChange, name, placeholder }) {
  const [text, setText] = useState("");

  const add = () => {
    const word = text.trim();
    if (!word) return;
    if (items.some((i) => i.toLowerCase() === word.toLowerCase())) {
      toast.error(`${word} is already in the list.`);
      return;
    }
    onChange([...items, word]);
    setText("");
  };

  return (
    <div className="space-y-4">
      <ul className="flex flex-wrap gap-2">
        {items.map((item) => (
          <li
            key={item}
            className="flex items-center gap-1 bg-gray-100 dark:bg-gray-700 px-2.5 py-1 rounded-full"
          >
            <span className="text-xs text-gray-700 dark:text-gray-300">
              {item}
            </span>
            <button
              type="button"
              className="btn-remove"
              aria-label={`Remove ${item}`}
              onClick={() => onChange(items.filter((i) => i !== item))}
            >
              ✕
            </button>
          </li>
        ))}
      </ul>
      <div className="flex gap-2">
        <input
          className="input flex-1"
          aria-label={`New ${name}`}
          value={text}
          maxLength={40}
          placeholder={placeholder}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            e.preventDefault();
            add();
          }}
        />
        <button type="button" className="btn-secondary text-sm" onClick={add}>
          + Add
        </button>
      </div>
    </div>
  );
}
