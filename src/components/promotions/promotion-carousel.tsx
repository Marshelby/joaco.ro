"use client";

import { ChevronLeft, ChevronRight, Pause, Play } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import type { PointerEvent, ReactNode } from "react";

import styles from "./promotion-carousel.module.css";

const rotationDelay = 6000;
const controlClass = "inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-full border border-border bg-card/95 text-primary shadow-sm hover:bg-secondary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring aria-disabled:cursor-default aria-disabled:opacity-60";

type Direction = -1 | 1;
type Position = { active: number; previous: number; direction: Direction };

function advance(active: number, direction: Direction, count: number) {
  return (active + direction + count) % count;
}

export function PromotionCarousel({ slides }: { slides: ReactNode[] }) {
  const viewportId = useId();
  const carousel = useRef<HTMLDivElement>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const gesture = useRef<{ id: number; x: number; y: number; canSwipe: boolean } | null>(null);
  const [position, setPosition] = useState<Position>({ active: 0, previous: -1, direction: 1 });
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [touching, setTouching] = useState(false);
  const [paused, setPaused] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [announcement, setAnnouncement] = useState("");
  const count = slides.length;

  useEffect(() => {
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReducedMotion(preference.matches);
    update();
    preference.addEventListener("change", update);
    return () => preference.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    const container = viewport.current;
    if (!container) return;

    const updateExpanded = () => setExpanded(Boolean(container.querySelector("details[open]")));
    const handleToggle = (event: Event) => {
      if (event.target instanceof HTMLDetailsElement) updateExpanded();
    };

    container.addEventListener("toggle", handleToggle, true);
    updateExpanded();
    return () => container.removeEventListener("toggle", handleToggle, true);
  }, []);

  useEffect(() => {
    if (hovered || focused || expanded || touching || paused || reducedMotion) return;

    const timer = window.setTimeout(() => {
      if (gesture.current || carousel.current?.querySelector(":focus-visible")
        || viewport.current?.querySelector("details[open]")) return;

      setPosition(({ active }) => ({
        active: advance(active, 1, count),
        previous: active,
        direction: 1,
      }));
    }, rotationDelay);

    return () => window.clearTimeout(timer);
  }, [count, expanded, focused, hovered, paused, position, reducedMotion, touching]);

  function navigate(index: number, direction: Direction) {
    if (index === position.active || viewport.current?.querySelector("details[open]")) return;

    if (viewport.current?.contains(document.activeElement)) {
      carousel.current?.focus({ preventScroll: true });
    }
    setPosition({ active: index, previous: position.active, direction });
    setAnnouncement(`Promoción ${index + 1} de ${count}`);
  }

  function step(direction: Direction) {
    navigate(advance(position.active, direction, count), direction);
  }

  function startGesture(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerType !== "touch" || !event.isPrimary) return;

    const { target } = event;
    gesture.current = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      canSwipe: target instanceof Element && !target.closest("summary, button"),
    };
    setTouching(true);
  }

  function finishGesture(event: PointerEvent<HTMLDivElement>) {
    const start = gesture.current;
    if (!start || start.id !== event.pointerId) return;

    gesture.current = null;
    setTouching(false);
    if (event.type !== "pointerup" || !start.canSwipe) return;

    const x = event.clientX - start.x;
    const y = event.clientY - start.y;
    if (Math.abs(x) >= 48 && Math.abs(x) > Math.abs(y) * 1.25) {
      step(x < 0 ? 1 : -1);
    }
  }

  return (
    <div
      ref={carousel}
      role="group"
      aria-roledescription="carrusel"
      aria-label="Promociones disponibles"
      tabIndex={-1}
      className="min-w-0"
      onPointerEnter={(event) => {
        if (event.pointerType === "mouse") setHovered(true);
      }}
      onPointerLeave={(event) => {
        if (event.pointerType === "mouse") setHovered(false);
      }}
      onFocus={(event) => setFocused(event.target.matches(":focus-visible"))}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false);
      }}
      onKeyDown={(event) => {
        setFocused(true);
        const { target } = event;
        if (expanded || (target instanceof Element && target.closest("details")) || event.altKey
          || event.ctrlKey || event.metaKey || event.shiftKey) return;
        if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
          event.preventDefault();
          step(event.key === "ArrowLeft" ? -1 : 1);
        }
      }}
    >
      <div className="relative md:px-14">
        <div
          id={viewportId}
          ref={viewport}
          className={styles.viewport}
          data-direction={position.direction === 1 ? "forward" : "backward"}
          onPointerDown={startGesture}
          onPointerUp={finishGesture}
          onPointerCancel={finishGesture}
          onLostPointerCapture={finishGesture}
        >
          {slides.map((slide, index) => {
            const active = index === position.active;

            return (
              <div
                key={index}
                role="group"
                aria-roledescription="diapositiva"
                aria-label={`${index + 1} de ${count}`}
                aria-hidden={active ? undefined : true}
                inert={!active}
                className={styles.slide}
                data-state={active
                  ? (position.previous < 0 ? "initial" : "entering")
                  : (index === position.previous ? "leaving" : "inactive")}
              >
                {slide}
              </div>
            );
          })}
        </div>
        <button
          type="button"
          aria-label="Promoción anterior"
          aria-controls={viewportId}
          aria-disabled={expanded}
          className={`${controlClass} absolute top-3 left-3 z-10 md:top-1/2 md:left-0 md:-translate-y-1/2`}
          onClick={() => step(-1)}
        >
          <ChevronLeft aria-hidden="true" className="size-5" />
        </button>
        <button
          type="button"
          aria-label="Promoción siguiente"
          aria-controls={viewportId}
          aria-disabled={expanded}
          className={`${controlClass} absolute top-3 right-3 z-10 md:top-1/2 md:right-0 md:-translate-y-1/2`}
          onClick={() => step(1)}
        >
          <ChevronRight aria-hidden="true" className="size-5" />
        </button>
      </div>

      <div className="mt-2 flex flex-wrap items-center justify-center">
        {slides.map((_, index) => (
          <button
            key={index}
            type="button"
            aria-label={`Ir a la promoción ${index + 1} de ${count}`}
            aria-controls={viewportId}
            aria-current={index === position.active ? "true" : undefined}
            aria-disabled={expanded}
            className="group flex size-11 cursor-pointer items-center justify-center rounded-full focus-visible:outline-2 focus-visible:outline-ring aria-disabled:cursor-default"
            onClick={() => navigate(index, index > position.active ? 1 : -1)}
          >
            <span aria-hidden="true" className="size-2.5 rounded-full bg-primary/35 group-aria-[current=true]:w-5 group-aria-[current=true]:bg-primary" />
          </button>
        ))}
        {!reducedMotion && (
          <button
            type="button"
            aria-label={paused ? "Reanudar rotación automática" : "Pausar rotación automática"}
            aria-controls={viewportId}
            className="inline-flex size-11 cursor-pointer items-center justify-center rounded-full text-primary hover:bg-secondary focus-visible:outline-2 focus-visible:outline-ring"
            onClick={() => setPaused(!paused)}
          >
            {paused ? <Play aria-hidden="true" className="size-4" /> : <Pause aria-hidden="true" className="size-4" />}
          </button>
        )}
      </div>
      <p role="status" className="sr-only">{announcement}</p>
    </div>
  );
}
