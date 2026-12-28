"use client";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { DONE, STATUS, type StatusKey } from "@/lib/report";
import { Icon, KeyText, type IconName } from "./ui";

export type Slide = {
  title: string;
  body: React.ReactNode;
  cover?: boolean;
  /** Shown under the title in the red panel */
  sub?: React.ReactNode;
  /** Short version only: which step of the story this slide belongs to */
  group?: { name: string; count: number; icon: IconName };
};
export type Line = { title: string; text?: string; tag?: React.ReactNode; status?: StatusKey; icon?: IconName };

/** Splits a long list over several even slides; the panel says which part you're on. */
export function pages<T>(title: string, list: T[], size: number, body: (part: T[]) => React.ReactNode, sub?: React.ReactNode): Slide[] {
  const n = Math.ceil(list.length / size);
  const per = Math.ceil(list.length / Math.max(1, n));
  return Array.from({ length: n }, (_, i) => ({
    title,
    sub: (
      <>
        {sub}
        {n > 1 && (
          <p>
            Part {i + 1} of {n}
          </p>
        )}
      </>
    ),
    body: body(list.slice(i * per, (i + 1) * per)),
  }));
}

const iconFor = (s: StatusKey): IconName => (DONE.has(s) ? "check" : s === "missed" || s === "blocked" ? "alert" : "clock");

/** `known` is the status the slide title already says, so it isn't repeated on every line. */
export function Rows({ lines, brief, known }: { lines: Line[]; brief?: boolean; known?: string }) {
  return (
    <div className={"rows" + (brief ? " brief" : "")}>
      {lines.map((x, i) => (
        <div className="srow" key={i}>
          <span className="disc" style={x.status ? { background: STATUS[x.status][1] } : undefined}>
            <Icon name={x.icon ?? (x.status ? iconFor(x.status) : "arrow")} />
          </span>
          <div>
            <b>{x.title}</b>
            {x.text && (
              <p>
                <KeyText>{x.text}</KeyText>
              </p>
            )}
          </div>
          {(x.tag || (x.status && STATUS[x.status][0] !== known)) && (
            <span className="tag">
              {x.status && STATUS[x.status][0] !== known && <b>{STATUS[x.status][0]}</b>}
              {x.tag}
            </span>
          )}
        </div>
      ))}
    </div>
  );
}

/** The short version: what's completed, what's in progress and what's next. A long list shows titles only, so each stays on a slide or two. */
export function shortSlides(groups: { title: string; icon: IconName; sub?: string; lines: Line[] }[]): Slide[] {
  return groups.flatMap((g) =>
    pages(
      g.title,
      g.lines.length > 8 ? g.lines.map((x) => ({ ...x, text: "" })) : g.lines,
      12,
      (part) => <Rows lines={part} brief known={g.title} />,
      g.sub && <p>{g.sub}</p>,
    ).map((s) => ({
      ...s,
      group: { name: g.title, count: g.lines.length, icon: g.icon },
    })),
  );
}

/** A button that opens the slides over the whole screen. */
export default function Present({ short, full, label }: { short: Slide[]; full: Slide[]; label: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="present" onClick={() => setOpen(true)}>
        <Icon name="play" />
        Present
      </button>
      {open && <Deck short={short} full={full} label={label} onClose={() => setOpen(false)} />}
    </>
  );
}

function Deck({ short, full, label, onClose }: { short: Slide[]; full: Slide[]; label: string; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const screen = useRef<HTMLDivElement>(null);
  const area = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const swipe = useRef<number | null>(null);
  const [detail, setDetail] = useState(!short.length);
  const slides = detail ? full : short;
  const [at, setAt] = useState(0);
  const [size, setSize] = useState({ w: 1280, h: 720, scale: 0 });
  const last = slides.length - 1;
  const slide = slides[Math.min(at, last)];
  const go = useCallback((n: number) => setAt((v) => Math.max(0, Math.min(last, v + n))), [last]);
  const tall = size.h > size.w;
  const steps = slides.flatMap((s, i) => (s.group && s.group.name !== slides[i - 1]?.group?.name ? [{ ...s.group, first: i }] : []));

  // Fill the window, and the whole screen where the browser allows it. Leaving full screen ends the presentation.
  useEffect(() => {
    const d = dialog.current!;
    if (!d.open) d.showModal();
    screen.current?.requestFullscreen?.().catch(() => {});
    let was = false;
    const change = () => {
      if (document.fullscreenElement) was = true;
      else if (was) onClose();
    };
    document.addEventListener("fullscreenchange", change);
    return () => {
      document.removeEventListener("fullscreenchange", change);
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Slides are drawn at a fixed scale and stretched to the shape of the screen, so there are no empty bands.
  useLayoutEffect(() => {
    const el = area.current!;
    const fit = () => {
      const ratio = el.clientWidth / Math.max(1, el.clientHeight);
      const w = ratio < 0.9 ? 600 : Math.max(1120, 720 * ratio);
      setSize({ w, h: w / ratio, scale: el.clientWidth / w });
    };
    fit();
    const o = new ResizeObserver(fit);
    o.observe(el);
    return () => o.disconnect();
  }, []);

  // Text is as large as the slide allows: a short list reads from the back of the room, a long one still fits.
  useLayoutEffect(() => {
    const el = body.current;
    if (!el) return;
    const shrink = () => {
      let px = 28;
      el.style.fontSize = px + "px";
      while (px > 12 && el.scrollHeight > el.clientHeight + 1) el.style.fontSize = --px + "px";
    };
    shrink();
    document.fonts?.ready.then(shrink);
  }, [at, size, slides, detail]);

  // Listened for on the whole page: a button that turns off at the last slide drops the keyboard focus.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const onButton = e.target instanceof Element && !!e.target.closest("button");
      if (["ArrowRight", "ArrowDown", "PageDown"].includes(e.key) || (!onButton && [" ", "Enter"].includes(e.key))) go(1);
      else if (["ArrowLeft", "ArrowUp", "PageUp", "Backspace"].includes(e.key)) go(-1);
      else if (e.key === "Home") setAt(0);
      else if (e.key === "End") setAt(last);
      else return;
      e.preventDefault();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [go, last]);

  return (
    <dialog ref={dialog} className="deck" aria-label={`Presentation: ${label}`} onCancel={(e) => (e.preventDefault(), onClose())}>
      <div className="screen" ref={screen}>
        <div
          className="area"
          ref={area}
          onPointerDown={(e) => (swipe.current = e.clientX)}
          onPointerUp={(e) => {
            const dx = e.clientX - (swipe.current ?? e.clientX);
            swipe.current = null;
            if (Math.abs(dx) > 40) go(dx < 0 ? 1 : -1);
            else if (!(e.target as HTMLElement).closest("button")) go(e.clientX < window.innerWidth / 5 ? -1 : 1);
          }}
        >
          <section
            className={"slide" + (slide.cover ? " cover" : "") + (tall ? " tall" : "")}
            style={{ width: size.w, height: size.h, transform: `scale(${size.scale})` }}
          >
            <div className="panel woven">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/mpesa-logo.png" alt="M-PESA" />
              <div className="ptitle" aria-live="polite">
                <h2 className={slide.title.length > 34 ? "long" : undefined}>{slide.title}</h2>
                {slide.sub}
                {slide.cover && slide.body}
              </div>
              {steps.length > 1 && (
                <ol className="steps">
                  {steps.map((s) => (
                    <li key={s.name}>
                      <button type="button" aria-current={s.name === slide.group?.name ? "step" : undefined} onClick={() => setAt(s.first)}>
                        <span className="disc">
                          <Icon name={s.icon} />
                        </span>
                        <span className="sname">{s.name}</span>
                        <b>{s.count}</b>
                      </button>
                    </li>
                  ))}
                </ol>
              )}
            </div>
            {!slide.cover && (
              <div className="sbody" ref={body} key={`${detail}-${at}`}>
                {slide.body}
              </div>
            )}
          </section>
        </div>
        <div className="dbar">
          <span className="dlabel">{label}</span>
          {short.length > 0 && (
            <span className="seg" role="group" aria-label="How much to show">
              <button type="button" aria-pressed={!detail} onClick={() => (setDetail(false), setAt(0))}>
                Short
              </button>
              <button type="button" aria-pressed={detail} onClick={() => (setDetail(true), setAt(0))}>
                Full
              </button>
            </span>
          )}
          <button type="button" className="ic back" aria-label="Previous slide" onClick={() => go(-1)} disabled={at === 0}>
            <Icon name="arrow" />
          </button>
          <span className="count">
            {at + 1} / {slides.length}
          </span>
          <button type="button" className="ic" aria-label="Next slide" onClick={() => go(1)} disabled={at === last}>
            <Icon name="arrow" />
          </button>
          <button type="button" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </dialog>
  );
}
