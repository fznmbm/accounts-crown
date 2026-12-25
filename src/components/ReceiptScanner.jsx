import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  loadPhoto,
  findCorners,
  wholePhoto,
  straighten,
  upright,
  cleanUp,
  toScanFile,
} from "../lib/scan";

// Scan a receipt from a photo: finds its edges, straightens it and makes the
// paper white. When the edges are clear it goes straight to the result;
// otherwise the best guess is shown first, with corners to drag into place.
//
//   <ReceiptScanner file={photo} onDone={(file) => …} onCancel={() => …} />

const LOOKS = [
  ["clear", "Clear"],
  ["colour", "Colour"],
  ["photo", "Photo"],
];
const LENS = 112; // the magnifier shown while dragging a corner

/** Lets the "Working…" message show before the heavy part starts */
const breathe = () =>
  new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));

const Shown = ({ canvas, className }) => {
  const ref = useRef(null);
  useEffect(() => {
    if (!ref.current || !canvas) return;
    ref.current.width = canvas.width;
    ref.current.height = canvas.height;
    ref.current.getContext("2d").drawImage(canvas, 0, 0);
  }, [canvas]);
  return <canvas ref={ref} className={className} />;
};

export default function ReceiptScanner({ file, onDone, onCancel }) {
  const [source, setSource] = useState(file);
  const [photo, setPhoto] = useState(null);
  const [corners, setCorners] = useState(null);
  const [sure, setSure] = useState(true); // edges clear, or set by hand
  const [step, setStep] = useState("working"); // working | corners | result
  const [look, setLook] = useState("clear");
  const [page, setPage] = useState(null); // straightened
  const [result, setResult] = useState(null); // …and cleaned up
  const [drag, setDrag] = useState(null); // corner being moved, 0–3
  const [error, setError] = useState("");
  const lens = useRef(null);
  const boxRef = useRef(null);

  // Escape closes the scanner only, not the form underneath
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== "Escape") return;
      e.stopImmediatePropagation();
      onCancel();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onCancel]);

  const makeResult = async (from, pts, as) => {
    setStep("working");
    await breathe();
    const flat = straighten(from, pts);
    setPage(flat);
    setResult(cleanUp(flat, as));
    setStep("result");
  };

  useEffect(() => {
    let live = true;
    (async () => {
      setStep("working");
      setError("");
      await breathe();
      let canvas;
      try {
        canvas = await loadPhoto(source);
      } catch {
        // This browser can't open the picture — add it as it is
        if (live) onDone(source);
        return;
      }
      if (!live) return;
      const guess = findCorners(canvas);
      const pts = guess?.corners || wholePhoto(canvas);
      setPhoto(canvas);
      setSure(!!guess?.sure);
      if (guess?.sure) {
        const right = upright(canvas, pts);
        setCorners(right);
        makeResult(canvas, right, "clear");
      } else {
        setCorners(pts);
        setStep("corners");
      }
      setLook("clear");
    })();
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source]);

  const pickLook = async (as) => {
    setLook(as);
    await breathe();
    setResult(cleanUp(page, as));
  };
  // Turning the page = starting from the next corner round
  const turn = () => {
    const next = [corners[3], corners[0], corners[1], corners[2]];
    setCorners(next);
    makeResult(photo, next, look);
  };
  const cornersDone = async () => {
    setStep("working");
    await breathe();
    // First time only, so a page already turned by hand stays that way
    const pts = sure ? corners : upright(photo, corners);
    setSure(true);
    setCorners(pts);
    makeResult(photo, pts, look);
  };
  const use = async () => {
    setStep("working");
    await breathe();
    try {
      onDone(await toScanFile(result, source.name));
    } catch (e) {
      setError(e.message);
      setStep("result");
    }
  };

  // ── Dragging a corner ─────────────────────────────────────────────────────
  const moveTo = (e, i) => {
    const box = boxRef.current.getBoundingClientRect();
    const p = {
      x: Math.min(
        photo.width,
        Math.max(0, ((e.clientX - box.left) / box.width) * photo.width),
      ),
      y: Math.min(
        photo.height,
        Math.max(0, ((e.clientY - box.top) / box.height) * photo.height),
      ),
    };
    setCorners((all) => all.map((c, j) => (j === i ? p : c)));
  };
  useEffect(() => {
    if (drag == null || !lens.current) return;
    const ctx = lens.current.getContext("2d");
    const c = corners[drag];
    const span = Math.max(photo.width, photo.height) / 9;
    ctx.fillStyle = "#111827";
    ctx.fillRect(0, 0, LENS, LENS);
    ctx.drawImage(
      photo,
      c.x - span / 2,
      c.y - span / 2,
      span,
      span,
      0,
      0,
      LENS,
      LENS,
    );
    ctx.strokeStyle = "#3b82f6";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(LENS / 2, LENS / 2 - 12);
    ctx.lineTo(LENS / 2, LENS / 2 + 12);
    ctx.moveTo(LENS / 2 - 12, LENS / 2);
    ctx.lineTo(LENS / 2 + 12, LENS / 2);
    ctx.stroke();
  }, [drag, corners, photo]);

  const nudge = (e, i) => {
    const by = Math.max(photo.width, photo.height) / 200;
    const d = {
      ArrowLeft: [-by, 0],
      ArrowRight: [by, 0],
      ArrowUp: [0, -by],
      ArrowDown: [0, by],
    }[e.key];
    if (!d) return;
    e.preventDefault();
    setCorners((all) =>
      all.map((c, j) =>
        j === i
          ? {
              x: Math.min(photo.width, Math.max(0, c.x + d[0])),
              y: Math.min(photo.height, Math.max(0, c.y + d[1])),
            }
          : c,
      ),
    );
  };

  const quiet =
    "min-h-11 px-3 rounded-lg text-sm font-medium text-gray-200 hover:bg-gray-800";
  const main =
    "min-h-11 px-5 rounded-lg text-sm font-semibold bg-blue-600 hover:bg-blue-700 text-white";
  const names = ["top left", "top right", "bottom right", "bottom left"];

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Scan receipt"
      className="fixed inset-0 z-[60] h-dvh flex flex-col bg-gray-950 text-gray-100"
    >
      <div className="flex items-center justify-between gap-2 px-3 py-2">
        <button type="button" className={quiet} onClick={onCancel}>
          Cancel
        </button>
        <p className="text-sm font-semibold">
          {step === "corners" ? "Set the corners" : "Scan receipt"}
        </p>
        <label className={`${quiet} flex items-center cursor-pointer`}>
          Retake
          <input
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={(e) => {
              const next = e.target.files?.[0];
              e.target.value = "";
              if (next) setSource(next);
            }}
          />
        </label>
      </div>

      <div className="relative flex-1 min-h-0 flex items-center justify-center px-5 py-3">
        {step === "working" && (
          <p className="text-sm text-gray-300" aria-live="polite">
            Working…
          </p>
        )}

        {step === "corners" && photo && (
          <div
            ref={boxRef}
            className="relative select-none"
            style={{
              // As big as fits, in the photo's own shape
              aspectRatio: `${photo.width} / ${photo.height}`,
              width: `min(100%, calc((100dvh - 15rem) * ${photo.width / photo.height}))`,
            }}
          >
            <Shown canvas={photo} className="w-full h-full block" />
            <svg
              className="absolute inset-0 w-full h-full pointer-events-none"
              viewBox={`0 0 ${photo.width} ${photo.height}`}
              preserveAspectRatio="none"
              aria-hidden="true"
            >
              <polygon
                points={corners.map((c) => `${c.x},${c.y}`).join(" ")}
                fill="rgba(59,130,246,0.18)"
                stroke="#3b82f6"
                strokeWidth="2.5"
                vectorEffect="non-scaling-stroke"
              />
            </svg>
            {corners.map((c, i) => (
              <button
                key={names[i]}
                type="button"
                aria-label={`Move the ${names[i]} corner`}
                className="absolute w-12 h-12 -ml-6 -mt-6 flex items-center justify-center touch-none cursor-grab"
                style={{
                  left: `${(c.x / photo.width) * 100}%`,
                  top: `${(c.y / photo.height) * 100}%`,
                }}
                onPointerDown={(e) => {
                  e.currentTarget.setPointerCapture(e.pointerId);
                  setDrag(i);
                }}
                onPointerMove={(e) => drag === i && moveTo(e, i)}
                onPointerUp={() => setDrag(null)}
                onPointerCancel={() => setDrag(null)}
                onKeyDown={(e) => nudge(e, i)}
              >
                <span className="w-6 h-6 rounded-full border-[3px] border-blue-500 bg-white/80" />
              </button>
            ))}
          </div>
        )}
        {/* Your finger hides the corner, so it's shown enlarged up here */}
        {drag != null && (
          <canvas
            ref={lens}
            width={LENS}
            height={LENS}
            className={`absolute top-2 rounded-full border-2 border-white pointer-events-none ${
              corners[drag].x < photo.width / 2 ? "right-3" : "left-3"
            }`}
          />
        )}

        {step === "result" && result && (
          <Shown
            canvas={result}
            className="max-w-full max-h-full object-contain bg-white"
          />
        )}
      </div>

      <div className="px-3 pt-2 pb-4 space-y-3 max-w-lg w-full mx-auto">
        {error && <p className="text-sm text-red-300 text-center">{error}</p>}

        {step === "corners" && (
          <>
            <p className="text-sm text-gray-300 text-center">
              {sure
                ? "Drag the dots to the corners of the receipt."
                : "Check each dot is on a corner of the receipt. Drag any that aren't."}
            </p>
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                className={quiet}
                onClick={() => onDone(source)}
              >
                Skip, use the photo
              </button>
              <button type="button" className={main} onClick={cornersDone}>
                Done
              </button>
            </div>
          </>
        )}

        {step === "result" && (
          <>
            <div className="flex justify-center gap-1.5">
              {LOOKS.map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={look === key}
                  onClick={() => pickLook(key)}
                  className={`min-h-10 px-4 rounded-lg text-sm font-medium border ${
                    look === key
                      ? "bg-white text-gray-900 border-white"
                      : "border-gray-600 text-gray-200"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="flex items-center justify-between gap-1">
              <button
                type="button"
                className={quiet}
                onClick={() => setStep("corners")}
              >
                Fix corners
              </button>
              <button type="button" className={quiet} onClick={turn}>
                Turn
              </button>
              <button type="button" className={main} onClick={use}>
                Use scan
              </button>
            </div>
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}
