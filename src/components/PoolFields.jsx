import { useId, useRef, useState } from "react";
import { POOL_ROLES, findPostcode, placeText, tidyPostcode } from "../lib/pool";

// The questions about someone who could work for us. The same ones in the
// office form and on the public link, so they always match.
//
//   form, onChange — the person, and (changes) → void to merge into it
//   errors         — { field: message } to show under a field
//   vehicleTypes, councils — the lists from Settings
//   self           — they're filling it in themselves (public link)

export function Choices({ label, options, value, onChange, error }) {
  return (
    <div role="group" aria-label={label} className="space-y-1">
      <p className="label">{label}</p>
      <div className="flex flex-wrap gap-2">
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            aria-pressed={value === o.value}
            onClick={(e) => {
              // Counts as typing, so closing a form asks before losing it
              e.currentTarget.dispatchEvent(
                new Event("input", { bubbles: true }),
              );
              onChange(o.value);
            }}
            className={`px-3.5 py-2 min-h-11 sm:min-h-0 rounded-lg border text-sm font-medium transition ${
              value === o.value
                ? "bg-blue-50 border-blue-500 text-blue-700 dark:bg-blue-900/30 dark:border-blue-500 dark:text-blue-300"
                : "bg-white border-gray-200 text-gray-700 hover:bg-gray-50 dark:bg-gray-800 dark:border-gray-600 dark:text-gray-200 dark:hover:bg-gray-700"
            }`}
          >
            {o.label}
          </button>
        ))}
      </div>
      <Problem text={error} />
    </div>
  );
}

function Problem({ id, text }) {
  return text ? (
    <p id={id} data-problem className="text-xs text-red-600 dark:text-red-400">
      {text}
    </p>
  ) : null;
}

function Text({ label, hint, error, area, ...rest }) {
  const id = useId();
  const Tag = area ? "textarea" : "input";
  return (
    <div className="space-y-1">
      <label className="label" htmlFor={id}>
        {label}
      </label>
      <Tag
        id={id}
        className="input"
        aria-invalid={!!error}
        aria-describedby={error ? `${id}-error` : undefined}
        {...rest}
      />
      {hint && (
        <p className="text-xs text-gray-500 dark:text-gray-400">{hint}</p>
      )}
      <Problem id={`${id}-error`} text={error} />
    </div>
  );
}

function Place({ form, onChange, error, hint }) {
  // Typing the area by hand: when they choose to, or there's no postcode
  const [byHand, setByHand] = useState(!!form.area && !form.postcode);
  const [looking, setLooking] = useState(false);
  const [problem, setProblem] = useState("");
  const asked = useRef(""); // the postcode we're waiting for

  const typePostcode = async (text) => {
    const postcode = tidyPostcode(text);
    setProblem("");
    if (postcode && postcode === form.postcode && form.area) return;
    // A different postcode: the old area no longer applies
    onChange({ postcode: text, area: "", town: "", lat: null, lng: null });
    asked.current = postcode;
    setLooking(!!postcode);
    if (!postcode) return;
    try {
      const found = await findPostcode(postcode);
      if (asked.current !== postcode) return; // they've typed on since
      if (found) onChange(found);
      else setProblem("We can't find that postcode. Check it's right.");
    } catch {
      if (asked.current !== postcode) return;
      setProblem("The postcode lookup isn't working. Type your area instead.");
      setByHand(true);
    }
    if (asked.current === postcode) setLooking(false);
  };

  return (
    <div className="space-y-3">
      <Text
        label="Home postcode"
        value={form.postcode}
        maxLength={8}
        autoComplete="postal-code"
        autoCapitalize="characters"
        placeholder="e.g. RH11 0NN"
        hint={hint}
        error={problem || (!byHand && error) || ""}
        onChange={(e) => typePostcode(e.target.value)}
      />
      {byHand ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Text
            label="Town"
            value={form.town}
            maxLength={80}
            placeholder="e.g. Crawley"
            onChange={(e) => onChange({ town: e.target.value })}
          />
          <Text
            label="Which part?"
            value={form.area}
            maxLength={80}
            placeholder="e.g. Ifield"
            error={error}
            onChange={(e) => onChange({ area: e.target.value })}
          />
        </div>
      ) : (
        <p
          className="flex flex-wrap items-center gap-x-2 text-sm text-gray-700 dark:text-gray-300"
          aria-live="polite"
        >
          {looking
            ? "Finding the area…"
            : form.area && (
                <span className="font-medium">📍 {placeText(form)}</span>
              )}
          {!looking && (
            <button
              type="button"
              className="btn-ghost -ml-2"
              onClick={() => setByHand(true)}
            >
              {form.area ? "Change" : "Type the area instead"}
            </button>
          )}
        </p>
      )}
    </div>
  );
}

export default function PoolFields({
  form,
  onChange,
  errors = {},
  vehicleTypes,
  councils,
  self = false,
}) {
  const licenceId = useId();
  const drives = form.role !== "pa";
  // Keep a type that has since been taken off the list in Settings
  const types = [
    ...new Set([...vehicleTypes, form.vehicleType].filter(Boolean)),
  ];
  const licences = [
    ...new Set(
      [...councils, form.licence === "none" ? "" : form.licence].filter(
        Boolean,
      ),
    ),
  ];

  return (
    <div className="space-y-4">
      <Choices
        label={self ? "I'm a" : "Role"}
        options={POOL_ROLES}
        value={form.role}
        error={errors.role}
        onChange={(role) => onChange({ role })}
      />
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Text
          label="Full name"
          value={form.name}
          maxLength={100}
          autoComplete="name"
          error={errors.name}
          onChange={(e) => onChange({ name: e.target.value })}
        />
        <Text
          label="Mobile number"
          type="tel"
          value={form.phone}
          maxLength={20}
          autoComplete="tel"
          error={errors.phone}
          onChange={(e) => onChange({ phone: e.target.value })}
        />
      </div>
      <Place
        form={form}
        onChange={onChange}
        error={errors.area}
        hint={self ? "We use this to find you work nearby." : undefined}
      />
      {drives && (
        <>
          <Choices
            label="Vehicle"
            options={types.map((t) => ({ value: t, label: t }))}
            value={form.vehicleType}
            error={errors.vehicleType}
            // Tapping it again clears it
            onChange={(t) =>
              onChange({ vehicleType: t === form.vehicleType ? "" : t })
            }
          />
          <div className="space-y-1">
            <label className="label" htmlFor={licenceId}>
              Taxi licence from
            </label>
            <select
              id={licenceId}
              className="input"
              value={form.licence}
              onChange={(e) => onChange({ licence: e.target.value })}
            >
              <option value="">Choose a council</option>
              {licences.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
              <option value="none">No licence yet</option>
            </select>
            <Problem text={errors.licence} />
          </div>
        </>
      )}
      <Text
        area
        label="Notes (optional)"
        rows={2}
        value={form.notes}
        maxLength={500}
        placeholder={`e.g. days or times ${self ? "you" : "they"} can work`}
        onChange={(e) => onChange({ notes: e.target.value })}
      />
    </div>
  );
}
