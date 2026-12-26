import { useEffect, useRef, useState } from "react";
import { supabase } from "../lib/supabase";
import { CONFIG } from "../config";
import { DEFAULT_SETTINGS } from "../context/AppContext";
import PoolFields from "../components/PoolFields";
import { EMPTY_PERSON, phoneKey } from "../lib/pool";

// Public page (/join): people add themselves to the staff pool. No login, and
// it can only send: pool_form_options gives the lists, pool_join saves.

function Page({ title, children }) {
  return (
    <div className="min-h-dvh bg-gray-50 dark:bg-gray-950 sm:py-10 sm:px-4">
      <main className="max-w-lg mx-auto bg-white dark:bg-gray-900 min-h-dvh sm:min-h-0 sm:rounded-2xl sm:border border-gray-200 dark:border-gray-800 px-5 py-7 sm:p-8">
        <h1
          className="text-xl font-semibold text-gray-900 dark:text-gray-100"
          tabIndex={-1}
        >
          {title}
        </h1>
        {children}
      </main>
    </div>
  );
}

const Message = ({ children }) => (
  <p className="mt-2 text-sm text-gray-600 dark:text-gray-300">{children}</p>
);

export default function Join() {
  const [options, setOptions] = useState(null); // null = still loading
  const [form, setForm] = useState({ ...EMPTY_PERSON, role: "" });
  const [website, setWebsite] = useState(""); // hidden: only spam fills it
  const [errors, setErrors] = useState({});
  const [problem, setProblem] = useState("");
  const [sending, setSending] = useState(false);
  const [step, setStep] = useState("form"); // form | sent | closed
  const formRef = useRef(null);

  useEffect(() => {
    let gone = false;
    supabase
      .rpc("pool_form_options", { p_owner: CONFIG.ownerUserId })
      .then(({ data }) => {
        if (gone) return;
        if (data && data.open === false) setStep("closed");
        // If this didn't load, the usual lists still let them send
        setOptions(data || {});
      });
    return () => {
      gone = true;
    };
  }, []);

  const company = options?.companyName || CONFIG.companyName || "us";

  const change = (changes) => {
    setForm((p) => ({ ...p, ...changes }));
    setErrors((e) =>
      Object.fromEntries(Object.entries(e).filter(([k]) => !(k in changes))),
    );
  };

  const send = async (event) => {
    event.preventDefault();
    if (sending) return;
    const wrong = {};
    if (!form.role) wrong.role = "Choose one";
    if (form.name.trim().length < 2) wrong.name = "Enter your name";
    if (phoneKey(form.phone).length < 10)
      wrong.phone = "Enter your full mobile number";
    if (!form.area.trim() || !form.town.trim())
      wrong.area = "Enter your postcode, or your town and which part";
    setErrors(wrong);
    setProblem("");
    if (Object.keys(wrong).length) {
      // Take them to the first thing that needs fixing
      setTimeout(
        () =>
          formRef.current
            ?.querySelector("[data-problem]")
            ?.scrollIntoView({ block: "center", behavior: "smooth" }),
        50,
      );
      return;
    }
    setSending(true);
    const { data, error } = await supabase.rpc("pool_join", {
      p_owner: CONFIG.ownerUserId,
      p_form: { ...form, website },
    });
    setSending(false);
    if (!error && data === "ok") {
      setStep("sent");
      window.scrollTo(0, 0);
    } else if (!error && data === "closed") setStep("closed");
    else if (!error && data === "busy")
      setProblem("We're very busy right now. Please try again in an hour.");
    else if (!error && data === "invalid")
      setProblem("Something isn't right. Check your details and try again.");
    else
      setProblem(
        "That didn't send. Check your connection and try again. What you've typed is still here.",
      );
  };

  if (step === "sent")
    return (
      <Page title={`Thank you, ${form.name.trim().split(/\s+/)[0]}`}>
        <Message>
          {company} has your details and will call or message you when there's
          work that suits you. You can close this page.
        </Message>
      </Page>
    );
  if (step === "closed")
    return (
      <Page title={`Work with ${company}`}>
        <Message>
          We're not taking new details at the moment. Please try again another
          time.
        </Message>
      </Page>
    );
  if (!options)
    return (
      <Page title="Loading…">
        <Message>One moment, please.</Message>
      </Page>
    );

  return (
    <Page title={`Work with ${company}`}>
      <Message>
        School runs for drivers and passenger assistants. It takes about a
        minute.
      </Message>
      <form ref={formRef} onSubmit={send} noValidate className="mt-6 space-y-5">
        <PoolFields
          self
          form={form}
          onChange={change}
          errors={errors}
          vehicleTypes={options.vehicleTypes || DEFAULT_SETTINGS.vehicleTypes}
          councils={options.councils || DEFAULT_SETTINGS.licensingAuthorities}
        />
        <div aria-hidden="true" className="absolute -left-[9999px]">
          <label htmlFor="website">Leave this empty</label>
          <input
            id="website"
            name="website"
            tabIndex={-1}
            autoComplete="off"
            value={website}
            onChange={(e) => setWebsite(e.target.value)}
          />
        </div>
        {problem && (
          <p
            role="alert"
            className="alert-danger !p-3 text-sm text-red-700 dark:text-red-300"
          >
            {problem}
          </p>
        )}
        <button
          type="submit"
          className="btn-primary w-full !py-3"
          disabled={sending}
        >
          {sending ? "Sending…" : "Send"}
        </button>
        <p className="text-xs text-gray-500 dark:text-gray-400">
          {company} keeps these details only to contact you about work. Ask us
          any time to delete them.
        </p>
      </form>
    </Page>
  );
}
