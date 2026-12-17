"use client";

import { useId, useRef, useState } from "react";
import { ImagePlus, X } from "lucide-react";
import styles from "./rich-content.module.css";
import { useRichTextField } from "./useRichTextField";
import { uploadAdminImage } from "./ImageSourceField";
import { InternalGalleryPicker } from "./InternalGalleryPicker";

const ACCEPT = "image/jpeg,image/png,image/webp";

export function RichTextEditor({
  label,
  html,
  text = "",
  onChange,
  allowImages = false,
}: {
  label: string;
  html?: string;
  text?: string;
  onChange: (html: string, plain: string) => void;
  allowImages?: boolean;
}) {
  const labelId = useId();
  const field = useRichTextField(html, text, onChange, true);
  const savedRange = useRef<Range | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [imageUrl, setImageUrl] = useState("");
  const [imageAlt, setImageAlt] = useState("");
  const [imageCaption, setImageCaption] = useState("");
  const [uploading, setUploading] = useState(false);
  const [imageError, setImageError] = useState("");

  function captureCursor() {
    const editor = field.ref.current;
    if (!editor) return;
    const sel = window.getSelection();
    if (sel?.rangeCount) {
      const range = sel.getRangeAt(0);
      if (
        editor.contains(range.startContainer) &&
        editor.contains(range.endContainer)
      ) {
        savedRange.current = range.cloneRange();
        return;
      }
    }
    savedRange.current = null;
  }

  function insertImageAtCursor(url: string, alt: string, caption: string) {
    const cleanUrl = url.trim();
    if (!cleanUrl || !/^\/(?!\/)|^https:\/\//.test(cleanUrl)) {
      setImageError("Inserisci un URL valido o seleziona un’immagine.");
      return;
    }
    const editor = field.ref.current;
    if (!editor) return;

    const figure = document.createElement("figure");
    const img = document.createElement("img");
    img.setAttribute("src", cleanUrl);
    img.setAttribute("alt", alt.trim());
    img.setAttribute("loading", "lazy");
    figure.appendChild(img);
    if (caption.trim()) {
      const figcaption = document.createElement("figcaption");
      figcaption.textContent = caption.trim();
      figure.appendChild(figcaption);
    }
    const afterP = document.createElement("p");
    afterP.appendChild(document.createElement("br"));

    editor.focus({ preventScroll: true });
    const range = savedRange.current;
    if (
      range &&
      editor.contains(range.startContainer) &&
      editor.contains(range.endContainer)
    ) {
      const sel = window.getSelection();
      sel?.removeAllRanges();
      sel?.addRange(range);
      range.deleteContents();
      const frag = document.createDocumentFragment();
      frag.appendChild(figure);
      frag.appendChild(afterP);
      range.insertNode(frag);
      const nextRange = document.createRange();
      nextRange.setStart(afterP, 0);
      nextRange.collapse(true);
      sel?.removeAllRanges();
      sel?.addRange(nextRange);
    } else {
      editor.appendChild(figure);
      editor.appendChild(afterP);
    }

    field.onInput();
    setImageUrl("");
    setImageAlt("");
    setImageCaption("");
    setImageError("");
    setPickerOpen(false);
  }

  async function onUploadFile(file: File | undefined) {
    if (!file) return;
    setUploading(true);
    setImageError("");
    try {
      const url = await uploadAdminImage(file);
      setImageUrl(url);
    } catch (error) {
      setImageError(
        error instanceof Error ? error.message : "Caricamento non riuscito",
      );
    } finally {
      setUploading(false);
    }
  }

  return (
    <div className="rich-text-editor grid gap-2 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        {label ? <span id={labelId}>{label}</span> : <span />}
        {allowImages && (
          <button
            type="button"
            className="button-secondary inline-flex items-center gap-1.5"
            style={{ padding: "5px 10px", fontSize: "12px" }}
            aria-expanded={pickerOpen}
            onMouseDown={(event) => {
              event.preventDefault();
              captureCursor();
            }}
            onClick={() => {
              setImageError("");
              setPickerOpen((open) => !open);
            }}
          >
            <ImagePlus size={14} aria-hidden />
            {pickerOpen ? "Chiudi inserimento immagine" : "Inserisci immagine nel testo"}
          </button>
        )}
      </div>

      {allowImages && pickerOpen && (
        <div
          className="grid gap-3 rounded-xl border border-slate-200 bg-white p-3 shadow-sm"
          role="region"
          aria-label="Inserisci immagine nel testo"
        >
          <div className="flex items-center justify-between gap-2">
            <strong className="text-xs uppercase tracking-wide text-slate-600">
              Inserisci immagine nel punto del cursore
            </strong>
            <button
              type="button"
              className="button-secondary"
              style={{ padding: "3px 8px", fontSize: "12px" }}
              aria-label="Chiudi pannello immagine"
              onClick={() => setPickerOpen(false)}
            >
              <X size={13} aria-hidden />
            </button>
          </div>

          <InternalGalleryPicker
            selectedUrl={imageUrl}
            onSelect={(item) => {
              setImageUrl(item.url);
              if (!imageAlt.trim()) setImageAlt(item.label);
              setImageError("");
            }}
          />

          <div className="grid gap-2 sm:grid-cols-2">
            <label className="grid gap-1 text-xs">
              URL immagine
              <input
                className="text-input"
                value={imageUrl}
                disabled={uploading}
                placeholder="https://… oppure /api/media/…"
                onChange={(e) => setImageUrl(e.target.value)}
              />
            </label>
            <label className="grid gap-1 text-xs">
              Oppure carica dal computer (max 5 MB)
              <input
                type="file"
                accept={ACCEPT}
                disabled={uploading}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  void onUploadFile(file);
                }}
              />
            </label>
          </div>

          <div className="grid gap-2 sm:grid-cols-2">
            <label className="grid gap-1 text-xs">
              Testo alternativo (alt)
              <input
                className="text-input"
                value={imageAlt}
                maxLength={250}
                placeholder="Descrizione breve della foto"
                onChange={(e) => setImageAlt(e.target.value)}
              />
            </label>
            <label className="grid gap-1 text-xs">
              Didascalia (facoltativa)
              <input
                className="text-input"
                value={imageCaption}
                maxLength={250}
                placeholder="Testo visibile sotto la foto"
                onChange={(e) => setImageCaption(e.target.value)}
              />
            </label>
          </div>

          {imageError && (
            <p className="text-xs text-red-700" role="alert">
              {imageError}
            </p>
          )}

          <div className="flex justify-end gap-2">
            <button
              type="button"
              className="button-secondary"
              style={{ padding: "6px 12px", fontSize: "13px" }}
              onClick={() => setPickerOpen(false)}
            >
              Annulla
            </button>
            <button
              type="button"
              className="button-primary"
              style={{ padding: "6px 14px", fontSize: "13px" }}
              disabled={uploading || !imageUrl.trim()}
              onClick={() => insertImageAtCursor(imageUrl, imageAlt, imageCaption)}
            >
              {uploading ? "Caricamento…" : "Inserisci nel testo"}
            </button>
          </div>
        </div>
      )}

      <div
        {...field}
        contentEditable
        suppressContentEditableWarning
        role="textbox"
        aria-multiline
        {...(label
          ? { "aria-labelledby": labelId }
          : { "aria-label": "Note operative" })}
        className={`text-input min-h-28 ${styles.content}`}
        onPaste={(event) => {
          event.preventDefault();
          document.execCommand(
            "insertText",
            false,
            event.clipboardData.getData("text/plain"),
          );
        }}
        onDrop={(event) => event.preventDefault()}
      />
    </div>
  );
}
