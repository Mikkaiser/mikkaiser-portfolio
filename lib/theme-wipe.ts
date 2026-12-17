"use client";

/*
 * The theme switch is a circle that grows from the toggle, drawn with a View
 * Transition. A View Transition shows the old page as a still screenshot, so on
 * its own everything that moves would freeze outside the circle until the
 * circle reached it. To keep the page alive, anything that moves is marked
 * data-live and lifted out of the screenshot:
 *
 *   data-live="canvas"  the canvas keeps drawing itself, and for the length of
 *                       the wipe paints the old palette outside the circle and
 *                       the new one inside (see paintWiped).
 *   data-live="clone"   a live copy in the old theme runs outside the circle
 *                       while the element itself, in the new theme, runs inside.
 *
 * Only what is on screen is lifted; nothing changes for the rest of the page.
 */

type Wipe = {
  /** The circle's centre, in viewport px, and the radius it grows to. */
  x: number; y: number; max: number;
  /** The circle's own animation, once it runs: its eased progress is the radius. */
  anim: Animation | null;
  /** The old palette, read before the switch. */
  old: Map<string, string>;
  canvases: Set<Element>;
};

let wipe: Wipe | null = null;
const listeners = new Set<() => void>();

/** Called every frame while a wipe runs, and once when it ends: for canvases that only paint on change. */
export function onWipeFrame(cb: () => void) {
  listeners.add(cb);
  return () => { listeners.delete(cb); };
}

const DURATION = 650;
const EASING = "cubic-bezier(.4,0,.2,1)";
/** The palette tokens canvases read. */
const TOKENS = ["--ink", "--ink-soft", "--muted", "--faint", "--rule", "--raised", "--bg"];

const onScreen = (el: Element) => {
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth;
};

/** The circle's radius now. */
function radius(w: Wipe) {
  const p = w.anim?.effect?.getComputedTiming().progress;
  return (typeof p === "number" ? p : 0) * w.max;
}

/**
 * Paints a canvas frame. Outside a wipe, `draw` gets the canvas's own palette.
 * During one, on a lifted canvas, it is called twice: the old palette clipped
 * to outside the circle, then the new one clipped to inside it.
 */
export function paintWiped(
  ctx: CanvasRenderingContext2D,
  cv: HTMLCanvasElement,
  draw: (token: (name: string) => string) => void,
) {
  const cs = getComputedStyle(cv);
  const live = (n: string) => cs.getPropertyValue(n).trim();
  if (!wipe || !wipe.canvases.has(cv)) return draw(live);
  const old = wipe.old;
  const b = cv.getBoundingClientRect();
  const cx = wipe.x - b.left, cy = wipe.y - b.top, r = radius(wipe);
  const w = cv.clientWidth, h = cv.clientHeight;
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, w, h);
  ctx.arc(cx, cy, r, 0, 2 * Math.PI);
  ctx.clip("evenodd");
  draw((n) => old.get(n) ?? live(n));
  ctx.restore();
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, 2 * Math.PI);
  ctx.clip();
  draw(live);
  ctx.restore();
}

type VT = { ready: Promise<void>; finished: Promise<void> };
type Doc = Document & { startViewTransition?: (cb: () => void) => VT };

/** Switches the theme with the circle, keeping everything marked data-live moving. Returns false if it could not. */
export function wipeTheme(from: "dark" | "light", apply: () => void, x: number, y: number) {
  const doc = document as Doc;
  if (!doc.startViewTransition) return false;

  const max = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
  const root = getComputedStyle(document.documentElement);
  const old = new Map(TOKENS.map((n) => [n, root.getPropertyValue(n).trim()]));

  const lifted = [...document.querySelectorAll<HTMLElement>("[data-live]")].filter(onScreen);
  const canvases = new Set<Element>(lifted.filter((el) => el.dataset.live === "canvas"));
  const originals = lifted.filter((el) => el.dataset.live === "clone");
  lifted.forEach((el, i) => { el.style.setProperty("view-transition-name", `live-${i}`); el.style.setProperty("view-transition-class", "live"); });

  wipe = { x, y, max, anim: null, old, canvases };
  const clones: HTMLElement[] = [];

  const t = doc.startViewTransition(() => {
    apply();
    // Each clone is a copy of the element in the old theme, laid over it, its animations in step.
    originals.forEach((el) => {
      const b = el.getBoundingClientRect();
      const copy = el.cloneNode(true) as HTMLElement;
      copy.removeAttribute("data-live");
      copy.setAttribute("data-theme-scope", from);
      copy.setAttribute("aria-hidden", "true");
      copy.setAttribute("inert", "");
      copy.style.cssText = `position:fixed;left:${b.left}px;top:${b.top}px;width:${b.width}px;height:${b.height}px;margin:0;pointer-events:none;view-transition-name:${el.style.getPropertyValue("view-transition-name")}-old;view-transition-class:live`;
      document.body.appendChild(copy);
      const from_ = el.getAnimations({ subtree: true });
      copy.getAnimations({ subtree: true }).forEach((a, i) => { if (from_[i]) a.currentTime = from_[i].currentTime; });
      clones.push(copy);
    });
  });

  let raf = 0;
  const frame = () => { listeners.forEach((l) => l()); raf = requestAnimationFrame(frame); };

  t.ready.then(() => {
    const timing = { duration: DURATION, easing: EASING };
    wipe!.anim = document.documentElement.animate(
      { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${max}px at ${x}px ${y}px)`] },
      { ...timing, pseudoElement: "::view-transition-new(root)" },
    );
    // A lifted element shows inside the circle, its old-theme copy outside it.
    lifted.forEach((el, i) => {
      if (el.dataset.live !== "clone") return;
      const b = el.getBoundingClientRect();
      const cx = x - b.left, cy = y - b.top;
      const ring = (r: number) => `path(evenodd, "M0 0H${b.width}V${b.height}H0Z M${cx - r} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z")`;
      document.documentElement.animate(
        { clipPath: [`circle(0px at ${cx}px ${cy}px)`, `circle(${max}px at ${cx}px ${cy}px)`] },
        { ...timing, pseudoElement: `::view-transition-new(live-${i})` },
      );
      document.documentElement.animate(
        { clipPath: [ring(0.01), ring(max)] },
        { ...timing, pseudoElement: `::view-transition-new(live-${i}-old)` },
      );
    });
    frame();
  }).catch(() => {});

  t.finished.finally(() => {
    cancelAnimationFrame(raf);
    wipe = null;
    clones.forEach((c) => c.remove());
    lifted.forEach((el) => { el.style.removeProperty("view-transition-name"); el.style.removeProperty("view-transition-class"); });
    listeners.forEach((l) => l());
  });
  return true;
}
