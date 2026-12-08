"use client";

import {
  Children,
  isValidElement,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

const IDLE_RESUME_MS = 3000;
/** Larghezza CSS del bottone pallino (globals.css). */
const DOT_BUTTON_WIDTH = 24;
const DESKTOP_MQ = "(min-width: 1024px)";

function chunk<T>(items: T[], size: number): T[][] {
  const pages: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    pages.push(items.slice(i, i + size));
  }
  return pages;
}

export function CardCarousel({
  children,
  label,
  autoPlay = true,
  intervalMs = 5000,
  limitToDotRowMobile = false,
  hideNav = false,
  peekMobile = false,
  equalHeight = true,
}: {
  children: ReactNode;
  label: string;
  autoPlay?: boolean;
  /** Intervallo scorrimento automatico in ms (blog = 3000). */
  intervalMs?: number;
  /**
   * Solo mobile: mostra al massimo N slide, con N = pallini che stanno in una riga.
   * I pallini restano sempre visibili. Desktop invariato.
   */
  limitToDotRowMobile?: boolean;
  /** Nasconde le frecce (restano i pallini). */
  hideNav?: boolean;
  /** Mobile: lascia intravedere la scheda successiva. */
  peekMobile?: boolean;
  /** DV: se false le card restano alte quanto il contenuto (niente spazio bianco). */
  equalHeight?: boolean;
}) {
  const root = useRef<HTMLDivElement>(null);
  const swipeStart = useRef<{ x: number; y: number } | null>(null);
  const swiped = useRef(false);
  const resumeTimer = useRef<number | null>(null);
  const allChildren = Children.toArray(children);
  const [desktop, setDesktop] = useState(false);
  const [page, setPage] = useState(0);
  const [paused, setPaused] = useState(false);
  const [hovered, setHovered] = useState(false);
  /**
   * Solo mobile: max slide = quanti pallini stanno in una riga.
   * Infinity su desktop / prima della misura.
   */
  const [mobileSlideCap, setMobileSlideCap] = useState(
    Number.POSITIVE_INFINITY,
  );
  const visibleChildren =
    limitToDotRowMobile &&
    !desktop &&
    Number.isFinite(mobileSlideCap) &&
    mobileSlideCap < allChildren.length
      ? allChildren.slice(0, Math.max(1, mobileSlideCap))
      : allChildren;
  const perPage = desktop ? 3 : 1;
  const pageGroups = chunk(visibleChildren, perPage);
  const pages = Math.max(1, pageGroups.length);
  const activePage = page < pages ? page : 0;
  const rotateMs = Math.max(2000, Math.min(intervalMs, 30000));

  function clearResumeTimer() {
    if (resumeTimer.current != null) {
      window.clearTimeout(resumeTimer.current);
      resumeTimer.current = null;
    }
  }

  function pauseForInteraction() {
    setPaused(true);
    clearResumeTimer();
    resumeTimer.current = window.setTimeout(() => {
      resumeTimer.current = null;
      setPaused(false);
    }, IDLE_RESUME_MS);
  }

  useEffect(() => () => clearResumeTimer(), []);

  useLayoutEffect(() => {
    const query = window.matchMedia(DESKTOP_MQ);
    const update = () => {
      setDesktop(query.matches);
      setPage(0);
    };
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  useLayoutEffect(() => {
    if (!limitToDotRowMobile) {
      return;
    }
    const el = root.current;
    if (!el) return;

    const check = () => {
      if (window.matchMedia("(min-width: 768px)").matches) {
        setMobileSlideCap(Number.POSITIVE_INFINITY);
        return;
      }
      const width = el.clientWidth;
      const fit = Math.max(1, Math.floor(width / DOT_BUTTON_WIDTH));
      setMobileSlideCap(fit);
    };

    check();
    const ro = new ResizeObserver(check);
    ro.observe(el);
    window.addEventListener("resize", check);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", check);
    };
  }, [limitToDotRowMobile]);

  function go(next: number) {
    setPage((next + pages) % pages);
  }

  useEffect(() => {
    if (
      new URLSearchParams(window.location.search).has("cms-preview") ||
      !autoPlay ||
      paused ||
      hovered ||
      pages < 2 ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      return;
    }
    const id = window.setTimeout(() => setPage((activePage + 1) % pages), rotateMs);
    return () => window.clearTimeout(id);
  }, [paused, hovered, pages, autoPlay, rotateMs, activePage]);

  if (!allChildren.length) return null;

  function renderSlide(child: ReactNode, index: number, total: number) {
    return (
      <div
        key={
          isValidElement(child) && child.key != null ? String(child.key) : index
        }
        className="card-carousel-slide"
        role="group"
        aria-label={`${index + 1} di ${total}`}
      >
        {child}
      </div>
    );
  }

  return (
    <div
      ref={root}
      className={`card-carousel${peekMobile ? " card-carousel-peek" : ""}${
        desktop ? " card-carousel-desktop" : ""
      }${!equalHeight ? " card-carousel-auto-height" : ""}`}
      role="region"
      aria-roledescription="carosello"
      aria-label={label}
      onPointerEnter={(event) => {
        if (event.pointerType === "mouse") setHovered(true);
      }}
      onPointerLeave={(event) => {
        if (event.pointerType === "mouse") setHovered(false);
      }}
    >
      <div className="card-carousel-stage">
        {pages > 1 && !hideNav && (
          <button
            type="button"
            className="card-carousel-nav card-carousel-nav-prev"
            aria-label="Schede precedenti"
            onClick={() => {
              pauseForInteraction();
              go(activePage - 1);
            }}
          >
            <ChevronLeft size={20} aria-hidden />
          </button>
        )}
        <div
          className="card-carousel-viewport"
          onPointerDown={(event) => {
            swiped.current = false;
            if (desktop || pages < 2 || event.pointerType !== "touch") return;
            swipeStart.current = { x: event.clientX, y: event.clientY };
            pauseForInteraction();
          }}
          onPointerCancel={() => { swipeStart.current = null; }}
          onPointerUp={(event) => {
            const start = swipeStart.current;
            swipeStart.current = null;
            if (!start) return;
            const dx = event.clientX - start.x;
            const dy = event.clientY - start.y;
            if (Math.abs(dx) < 40 || Math.abs(dx) <= Math.abs(dy)) return;
            swiped.current = true;
            go(activePage + (dx < 0 ? 1 : -1));
          }}
          onClickCapture={(event) => {
            if (!swiped.current || !event.detail) return;
            event.preventDefault();
            event.stopPropagation();
          }}
        >
          <div
            className="card-carousel-track"
            style={{ "--carousel-page": activePage } as CSSProperties}
          >
            {pageGroups.map((group, pageIndex) => (
              <div key={pageIndex} className="card-carousel-page" inert={pageIndex !== activePage}>
                {group.map((child, index) =>
                  renderSlide(child, pageIndex * perPage + index, visibleChildren.length),
                )}
              </div>
            ))}
          </div>
        </div>
        {pages > 1 && !hideNav && (
          <button
            type="button"
            className="card-carousel-nav card-carousel-nav-next"
            aria-label="Schede successive"
            onClick={() => {
              pauseForInteraction();
              go(activePage + 1);
            }}
          >
            <ChevronRight size={20} aria-hidden />
          </button>
        )}
      </div>
      {pages > 1 && (
        <div className="card-carousel-dots" role="tablist" aria-label="Pagine">
          {Array.from({ length: pages }, (_, index) => (
            <button
              key={index}
              type="button"
              role="tab"
              aria-label={`Vai alla pagina ${index + 1} di ${pages}`}
              aria-current={activePage === index ? "true" : undefined}
              onClick={() => {
                pauseForInteraction();
                go(index);
              }}
            >
              <span />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
