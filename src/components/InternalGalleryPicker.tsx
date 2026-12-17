"use client";

import { useEffect, useMemo, useState } from "react";
import { Images, RefreshCw, Search, X } from "lucide-react";

export type GalleryItemOption = {
  url: string;
  label: string;
  category: "Caricate" | "Tour" | "Blog" | "Sito";
};

const CATEGORIES = ["Tutte", "Caricate", "Tour", "Blog", "Sito"] as const;

export function InternalGalleryPicker({
  selectedUrl,
  onSelect,
  onClose,
}: {
  selectedUrl?: string;
  onSelect: (item: GalleryItemOption) => void;
  onClose?: () => void;
}) {
  const [items, setItems] = useState<GalleryItemOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<(typeof CATEGORIES)[number]>("Tutte");
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    async function fetchGallery() {
      try {
        const response = await fetch("/api/platform/admin/media", {
          cache: "no-store",
        });
        const data = await response.json();
        if (!response.ok)
          throw Error(data.error || "Impossibile caricare la galleria");
        if (!cancelled) {
          setItems(Array.isArray(data.items) ? data.items : []);
          setError("");
        }
      } catch (e) {
        if (!cancelled) {
          setError(
            e instanceof Error ? e.message : "Impossibile caricare la galleria",
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void fetchGallery();
    return () => {
      cancelled = true;
    };
  }, [reloadKey]);

  const availableCategories = useMemo(() => {
    const present = new Set(items.map((item) => item.category));
    return CATEGORIES.filter((cat) => cat === "Tutte" || present.has(cat));
  }, [items]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return items.filter((item) => {
      if (category !== "Tutte" && item.category !== category) return false;
      if (!needle) return true;
      return (
        item.label.toLowerCase().includes(needle) ||
        item.url.toLowerCase().includes(needle) ||
        item.category.toLowerCase().includes(needle)
      );
    });
  }, [items, category, query]);

  return (
    <div
      className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50/80 p-3"
      role="region"
      aria-label="Galleria interna del sito"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-800">
          <Images size={15} aria-hidden />
          Galleria interna ({filtered.length})
        </span>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            className="button-secondary"
            style={{ padding: "4px 10px", fontSize: "12px" }}
            disabled={loading}
            onClick={() => {
              setLoading(true);
              setReloadKey((k) => k + 1);
            }}
            title="Aggiorna galleria"
          >
            <RefreshCw size={13} aria-hidden />
          </button>
          {onClose && (
            <button
              type="button"
              className="button-secondary"
              style={{ padding: "4px 10px", fontSize: "12px" }}
              onClick={onClose}
              aria-label="Chiudi galleria interna"
            >
              <X size={13} aria-hidden />
            </button>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <label className="relative flex-1 min-w-[160px]">
          <Search
            size={14}
            aria-hidden
            className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400"
          />
          <input
            type="search"
            className="text-input w-full"
            style={{ paddingLeft: "30px", fontSize: "13px" }}
            placeholder="Cerca immagine…"
            aria-label="Cerca nella galleria interna"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <div className="flex flex-wrap gap-1" role="group" aria-label="Filtra categoria galleria">
          {availableCategories.map((cat) => (
            <button
              key={cat}
              type="button"
              aria-pressed={category === cat}
              className={category === cat ? "button-primary" : "button-secondary"}
              style={{ padding: "4px 10px", fontSize: "12px" }}
              onClick={() => setCategory(cat)}
            >
              {cat}
            </button>
          ))}
        </div>
      </div>

      {loading && <p className="text-xs text-slate-500">Caricamento immagini…</p>}
      {error && (
        <p className="text-xs text-red-700" role="alert">
          {error}
        </p>
      )}
      {!loading && !error && filtered.length === 0 && (
        <p className="text-xs text-slate-500">
          Nessuna immagine trovata con questo filtro.
        </p>
      )}
      {!loading && filtered.length > 0 && (
        <div
          className="grid max-h-64 gap-2 overflow-y-auto pr-1"
          style={{
            gridTemplateColumns: "repeat(auto-fill, minmax(112px, 1fr))",
          }}
        >
          {filtered.map((item) => {
            const active = selectedUrl === item.url;
            return (
              <button
                key={item.url}
                type="button"
                onClick={() => onSelect(item)}
                title={`${item.label} (${item.category})`}
                className="group grid gap-1 rounded-lg border bg-white p-1.5 text-left transition hover:border-orange-500 focus:outline-none focus:ring-2 focus:ring-orange-500"
                style={{
                  borderColor: active ? "#e64a19" : "#dce3ec",
                  boxShadow: active ? "0 0 0 2px rgba(230, 74, 25, 0.25)" : undefined,
                }}
              >
                <div className="aspect-[4/3] w-full overflow-hidden rounded bg-slate-100">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={item.url}
                    alt={item.label}
                    loading="lazy"
                    className="h-full w-full object-cover transition group-hover:scale-105"
                  />
                </div>
                <span className="truncate text-[11px] font-medium text-slate-700">
                  {item.label}
                </span>
                <span className="text-[10px] text-slate-400">
                  {item.category}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
