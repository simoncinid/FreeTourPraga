"use client";

import { useRef, useState } from "react";
import { Pencil, TicketPercent, Trash2 } from "lucide-react";
import styles from "./coupons-section.module.css";
import type { Coupon } from "@/lib/platform/model";
import { pragueLocal } from "@/lib/platform/time";

const newCoupon: Coupon = { id: "", code: "", percent: 10, active: true };

function couponStatus(coupon: Coupon, used: number, today: string) {
  if (!coupon.active) return { label: "Disattivato", style: "status-muted" };
  if (coupon.endsOn && coupon.endsOn < today) return { label: "Scaduto", style: "status-muted" };
  if (coupon.startsOn && coupon.startsOn > today) return { label: "Programmato", style: "status-warning" };
  if (coupon.maxUses && used >= coupon.maxUses) return { label: "Esaurito", style: "status-warning" };
  return { label: "Attivo", style: "status-success" };
}

function formatDate(date: string) {
  return date.split("-").reverse().join("/");
}

function CouponForm({ initial, busy, save, close }: {
  initial: Coupon;
  busy: boolean;
  save: (coupon: Coupon, editing: boolean) => Promise<{ ok?: boolean } | null>;
  close: () => void;
}) {
  const [draft, setDraft] = useState(initial);
  return (
    <form className="card grid gap-4 p-5" onSubmit={async (event) => {
      event.preventDefault();
      if ((await save(draft, Boolean(draft.id)))?.ok) close();
    }}>
      <h2 className="display-md">{draft.id ? "Modifica coupon" : "Nuovo coupon"}</h2>
      <div className={styles.formFields}>
        <label>
          Codice
          <input className="text-input" required minLength={3} maxLength={32} pattern="[A-Za-z0-9][A-Za-z0-9_\\-]{2,31}"
            value={draft.code} onChange={(event) => setDraft({ ...draft, code: event.target.value.toUpperCase() })} />
        </label>
        <label>
          Sconto (%)
          <input className="text-input" type="number" min={1} max={100} required
            value={draft.percent || ""} onChange={(event) => setDraft({ ...draft, percent: Number(event.target.value) })} />
        </label>
        <label>
          Valido dal
          <input className="text-input" type="date" value={draft.startsOn ?? ""}
            onChange={(event) => setDraft({ ...draft, startsOn: event.target.value || undefined })} />
        </label>
        <label>
          Valido fino al
          <input className="text-input" type="date" min={draft.startsOn} value={draft.endsOn ?? ""}
            onChange={(event) => setDraft({ ...draft, endsOn: event.target.value || undefined })} />
        </label>
        <label>
          Limite di utilizzi
          <input className="text-input" type="number" min={1} max={1000000} placeholder="Illimitato"
            value={draft.maxUses ?? ""} onChange={(event) => setDraft({ ...draft, maxUses: event.target.value ? Number(event.target.value) : undefined })} />
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={draft.active} onChange={(event) => setDraft({ ...draft, active: event.target.checked })} />
          Attivo
        </label>
      </div>
      <p className="text-sm text-muted">Le date di validità sono inclusive, secondo l’ora di Praga.</p>
      <div className="flex flex-wrap gap-2">
        <button type="submit" className="button-primary" disabled={busy}>Salva coupon</button>
        <button type="button" className="button-secondary" disabled={busy} onClick={close}>Annulla</button>
      </div>
    </form>
  );
}

export function CouponsSection({ coupons, uses, busy, save, remove, editor, onEditorChange }: {
  coupons: Coupon[];
  uses: Record<string, number>;
  busy: boolean;
  save: (coupon: Coupon, editing: boolean) => Promise<{ ok?: boolean } | null>;
  remove: (id: string) => Promise<unknown>;
  editor: Coupon | "new" | null;
  onEditorChange: (editor: Coupon | "new" | null) => void;
}) {
  const workspace = useRef<HTMLElement>(null);
  const today = pragueLocal(new Date().toISOString()).slice(0, 10);

  return (
    <section className={styles.workspace} ref={workspace}>
      <p className={styles.intro}>I coupon si applicano ai tour a pagamento senza offerte attive. Il cliente può usare un codice per ordine.</p>
      {editor && (
        <CouponForm key={editor === "new" ? editor : editor.id}
          initial={editor === "new" ? newCoupon : editor}
          busy={busy} save={save} close={() => onEditorChange(null)} />
      )}
      <section className={styles.list} aria-labelledby="saved-coupons">
        <h2 className="display-md" id="saved-coupons">Coupon salvati</h2>
        {!coupons.length && (
          <div className={`card ${styles.empty}`}>
            <TicketPercent size={24} aria-hidden />
            <strong>Nessun coupon creato</strong>
            <p className="text-sm">Crea un codice da condividere con i clienti.</p>
          </div>
        )}
        {coupons.map((coupon) => {
          const used = uses[coupon.id] ?? 0;
          const status = couponStatus(coupon, used, today);
          return (
            <article className={`card ${styles.row}`} key={coupon.id} aria-label={coupon.code}>
              <div className={styles.identity}>
                <strong>{coupon.code} · −{coupon.percent}%</strong>
                <span className={`status-chip ${status.style}`}>{status.label}</span>
              </div>
              <dl className={styles.fields}>
                <div>
                  <dt>Validità</dt>
                  <dd>
                    {coupon.startsOn && `Dal ${formatDate(coupon.startsOn)}`}
                    {coupon.startsOn && coupon.endsOn && <br />}
                    {coupon.endsOn && `Fino al ${formatDate(coupon.endsOn)}`}
                    {!coupon.startsOn && !coupon.endsOn && "Senza limiti di data"}
                  </dd>
                </div>
                <div>
                  <dt>Utilizzi</dt>
                  <dd>{used}{coupon.maxUses ? ` / ${coupon.maxUses}` : " · Illimitati"}</dd>
                </div>
              </dl>
              <div className={styles.actions}>
                <button type="button" className="button-secondary inline-flex items-center gap-1" disabled={busy} onClick={() => {
                  onEditorChange(coupon);
                  workspace.current?.scrollIntoView({ block: "start" });
                }}>
                  <Pencil size={14} aria-hidden /> Modifica
                </button>
                <button type="button" className="button-secondary" disabled={busy || (editor !== "new" && editor?.id === coupon.id)}
                  onClick={() => void save({ ...coupon, active: !coupon.active }, true)}>{coupon.active ? "Disattiva" : "Attiva"}</button>
                {used === 0 && (
                  <button type="button" className="button-secondary button-danger !p-2" aria-label={`Elimina ${coupon.code}`} title="Elimina coupon"
                    disabled={busy || (editor !== "new" && editor?.id === coupon.id)}
                    onClick={() => { if (window.confirm(`Eliminare il coupon ${coupon.code}?`)) void remove(coupon.id); }}>
                    <Trash2 size={16} aria-hidden />
                  </button>
                )}
              </div>
            </article>
          );
        })}
      </section>
    </section>
  );
}
