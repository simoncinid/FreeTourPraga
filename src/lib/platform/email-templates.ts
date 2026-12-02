import type { EmailKindTemplate, EmailTemplates, Settings } from "./model";
import { UWT_ADMIN_SUBJECT } from "./cf7-mail-map";
import { DEFAULT_CANCELLATION_CLAUSE } from "../tour-rules";

export const EMAIL_PLACEHOLDERS = [
  "tipo", "messaggio", "dettagli",
  "kind",
  "nome",
  "pnr",
  "tour",
  "uwtTour",
  "customerSubject",
  "data",
  "fecha",
  "hora",
  "persone",
  "cantidad",
  "ninos",
  "totale",
  "rimborso",
  "totalPagar",
  "incontro",
  "indirizzo",
  "mappa",
  "pagamento",
  "nota",
  "note_tour",
  "cancellazione",
  "manageUrl",
  "paymentUrl",
  "whatsappModifica",
  "calendarUrl",
  "assistenza",
  "telefonoContatto",
  "firma",
  "brand",
  "affiliate",
  "afiliado",
  "email",
  "telefono",
  "note",
  "adulti",
  "minori",
] as const;

/** Spiegazione operativa di ogni variabile mostrata in admin Email. */
export const EMAIL_PLACEHOLDER_HELP: Record<
  (typeof EMAIL_PLACEHOLDERS)[number],
  string
> = {
  tipo: "Tipo della richiesta inviata dal form contatti (es. gruppo, privato).",
  messaggio: "Testo libero scritto dal cliente nella richiesta.",
  dettagli: "Riepilogo operativo generato dal sistema (cancellazioni, posti bassi, ecc.).",
  kind: "Tipo di notifica inviata (confermata, cancellata, aggiornata, scaduta…).",
  nome: "Nome del cliente della prenotazione o della richiesta.",
  pnr: "Codice prenotazione (riferimento FTP-XX-…).",
  tour: "Titolo del tour sul sito.",
  uwtTour: "Nome tour nel formato UWT/CF7 (riga «Tour:» per l’app guide).",
  customerSubject: "Oggetto email cliente allineato al vecchio CF7 per quel tour.",
  data: "Data e ora della partenza in formato leggibile (Praga).",
  fecha: "Solo la data della partenza (fuso di Praga).",
  hora: "Solo l’orario della partenza (fuso di Praga).",
  persone: "Composizione partecipanti in testo (categorie o adulti/minori).",
  cantidad: "Numero adulti / fasce paganti (formato CF7 «Cantidad»).",
  ninos: "Numero minori / bambini (formato CF7 «Niños»).",
  adulti: "Alias di {cantidad}: conteggio adulti/fasce paganti.",
  minori: "Alias di {ninos}: conteggio minori/bambini.",
  totale: "Importo totale della prenotazione (cifra + valuta).",
  rimborso: "Importo rimborsato o da rimborsare.",
  totalPagar: "Totale da pagare nel formato usato da UWT («Total a pagar»).",
  incontro: "Punto di incontro del tour.",
  indirizzo: "Indirizzo del punto di incontro.",
  mappa: "Link alla mappa del punto di incontro.",
  pagamento: "Riga sullo stato/metodo di pagamento (contanti, acconto, rimborso…).",
  nota: "Nota commerciale della prenotazione (es. last-minute o free tour).",
  note_tour: "Note operative del tour (campo note tour in admin).",
  cancellazione: "Clausola di cancellazione applicata a quella prenotazione.",
  manageUrl: "Link per gestire modifica/cancellazione della prenotazione.",
  paymentUrl: "Link temporaneo per riaprire le opzioni WhatsApp del pagamento.",
  whatsappModifica: "Link WhatsApp precompilato per richiedere modifica o annullo.",
  calendarUrl: "Link per scaricare/aggiungere la partenza al calendario.",
  assistenza: "Contatti assistenza del sito (email · telefono).",
  telefonoContatto: "Solo il telefono di assistenza del sito.",
  firma: "Piè di pagina email (footer impostato in admin).",
  brand: "Nome brand del sito (es. freetourpraga.com).",
  affiliate: "Affiliate leggibile: nome, codice e eventuale id WordPress.",
  afiliado: "Codice affiliate compatibile UWT/CF7 (wpId o codice).",
  email: "Email del cliente.",
  telefono: "Telefono del cliente.",
  note: "Note lasciate dal cliente in prenotazione (+ eventuale contributo minimo).",
};

/** Corpo admin identico a CF7 mail 1: UWT fa parsing riga per riga. */
export function defaultAdminEmailTemplate(): {
  subject: string;
  text: string;
} {
  return {
    subject: UWT_ADMIN_SUBJECT,
    text: [
      "Tour: {uwtTour}",
      "",
      "De: {nome}",
      "",
      "Email: {email}",
      "",
      "Teléfono: {telefono}",
      "",
      "Fecha: {fecha}",
      "",
      "Hora: {hora}",
      "",
      "Cantidad de personas: {cantidad}",
      "",
      "Niños: {ninos}",
      "",
      "Total a pagar: {totalPagar}",
      "",
      "Idioma del Tour: italiano",
      "",
      "Afiliado: {afiliado}",
      "",
      "Mensaje:",
      "{note}",
      "",
      "--",
      "Este e-mail se ha enviado vía FORMULARIO DE RESERVAS desde Free Tour Praga https://freetourpraga.com",
    ].join("\n"),
  };
}

export function defaultEmailTemplates(): EmailTemplates {
  return {
    received: {
      subject: "Prenotazione ricevuta · {pnr} · {tour}",
      text: "Ciao {nome},\n\nAbbiamo ricevuto la tua prenotazione {pnr} per {tour} del {fecha} alle {hora} ({persone}).\nRiceverai la conferma quando il team avrà verificato la prenotazione.\n\n{pagamento}\n{nota}\n{incontro}, {indirizzo}\n\n{manageUrl}\nRiapri la scelta del pagamento: {paymentUrl}\n{firma}",
      html: '<p>Ciao {nome},</p><p>Abbiamo ricevuto la tua prenotazione <b>{pnr}</b> per {tour} del {fecha} alle {hora} ({persone}). Riceverai la conferma quando il team avrà verificato la prenotazione.</p><p>{pagamento}<br>{nota}</p><p>{incontro}, {indirizzo}</p><p><a href="{manageUrl}">Gestisci prenotazione</a></p><p><a href="{paymentUrl}">Riapri la scelta del pagamento</a></p><p>{firma}</p>',
    },
    adminCancelled: {
      subject: "Cancellazione freetourpraga.com italiano · {pnr}",
      text: "{dettagli}",
      html: "<p>Prenotazione {pnr} cancellata per {tour}.</p><p>{note}</p>",
    },
    inquiry: {
      subject: "Richiesta {tipo}",
      text: "{nome}\n{email}\n{telefono}\n{messaggio}",
      html: "<p>{nome}<br>{email}<br>{telefono}</p><p>{messaggio}</p>",
    },
    lowSeats: {
      subject: "Posti in esaurimento",
      text: "{dettagli}",
      html: "<p>{dettagli}</p>",
    },
    manualRefund: {
      subject: "Rimborso da gestire: {pnr}",
      text: "Gestire manualmente il rimborso di {rimborso} per {pnr} ({pagamento}).",
      html: "<p>Gestire manualmente il rimborso di {rimborso} per {pnr} ({pagamento}).</p>",
    },
    confirmed: {
      subject: "{customerSubject}",
      text: [
        "Ciao {nome},",
        "",
        "Grazie per aver prenotato con noi.",
        "",
        "Dettagli della prenotazione:",
        "- Nome: {nome}",
        "- Tour: {tour}",
        "- Data del tour: {fecha}",
        "- Ora: {hora}",
        "- Persone: {persone}",
        "- Lingua: italiano",
        "- Prezzo: {totale}",
        "- Riferimento: {pnr}",
        "",
        "Punto d'incontro: {incontro}, {indirizzo}",
        "Mappa: {mappa}",
        "",
        "{pagamento}",
        "{nota}",
        "{cancellazione}",
        "",
        "Gestisci modifica o cancellazione: {manageUrl}",
        "Richiedi modifica o annullo su WhatsApp: {whatsappModifica}",
        "Aggiungi al calendario: {calendarUrl}",
        "",
        "Assistenza: {assistenza}",
        "{firma}",
      ].join("\n"),
      html: `<div style="font-family:arial,sans-serif;margin:5px;color:#3c3c3c">
<p>Grazie per aver prenotato con noi.</p>
<h3 style="background-color:#167895;color:#ffffff;padding:5px">Dettagli della prenotazione</h3>
<ul>
<li style="margin-bottom:10px"><b>Nome:</b> {nome}</li>
<li style="margin-bottom:10px"><b>Tour:</b> {tour}</li>
<li style="margin-bottom:10px"><b>Data del tour:</b> {fecha}</li>
<li style="margin-bottom:10px"><b>Ora:</b> {hora}</li>
<li style="margin-bottom:10px"><b>Persone:</b> {persone}</li>
<li style="margin-bottom:10px"><b>Lingua:</b> italiano</li>
<li style="margin-bottom:10px"><b>Prezzo:</b> {totale}</li>
<li style="margin-bottom:10px"><b>Riferimento:</b> {pnr}</li>
</ul>
<h3 style="background-color:#167895;color:#ffffff;padding:5px">Punto di partenza</h3>
<p>{incontro} · {indirizzo}<br/>
<a href="{mappa}">Mappa »</a></p>
<p><b>Telefono assistenza:</b> {telefonoContatto}</p>
<p>{pagamento}</p>
<p>{nota}</p>
<p>{cancellazione}</p>
<p><a href="{manageUrl}">Gestisci modifica o cancellazione</a> · <a href="{whatsappModifica}">Richiedi modifica o annullo su WhatsApp</a> · <a href="{calendarUrl}">Aggiungi al calendario</a></p>
<p style="text-align:center;padding-top:20px">{firma}<br/>
<a href="{siteUrl}">{brand}</a></p>
</div>`,
    },
    modified: {
      subject: "Prenotazione aggiornata · {pnr} · {tour}",
      text: [
        "Ciao {nome},",
        "",
        "La tua prenotazione {pnr} è stata aggiornata.",
        "",
        "- Tour: {tour}",
        "- Data del tour: {fecha}",
        "- Ora: {hora}",
        "- Persone: {persone}",
        "- Prezzo: {totale}",
        "",
        "Punto d'incontro: {incontro}, {indirizzo}",
        "Mappa: {mappa}",
        "",
        "{cancellazione}",
        "",
        "Gestisci questa prenotazione: {manageUrl}",
        "Richiedi modifica o annullo su WhatsApp: {whatsappModifica}",
        "Calendario: {calendarUrl}",
        "Assistenza: {assistenza}",
        "{firma}",
      ].join("\n"),
      html: `<div style="font-family:arial,sans-serif;margin:5px;color:#3c3c3c">
<p>La tua prenotazione è stata aggiornata.</p>
<h3 style="background-color:#167895;color:#ffffff;padding:5px">Aggiornamento · {pnr}</h3>
<ul>
<li style="margin-bottom:10px"><b>Nome:</b> {nome}</li>
<li style="margin-bottom:10px"><b>Tour:</b> {tour}</li>
<li style="margin-bottom:10px"><b>Data del tour:</b> {fecha}</li>
<li style="margin-bottom:10px"><b>Ora:</b> {hora}</li>
<li style="margin-bottom:10px"><b>Persone:</b> {persone}</li>
<li style="margin-bottom:10px"><b>Totale:</b> {totale}</li>
</ul>
<p>{incontro} · {indirizzo}<br/><a href="{mappa}">Mappa »</a></p>
<p>{cancellazione}</p>
<p><a href="{manageUrl}">Gestisci modifica o cancellazione</a> · <a href="{whatsappModifica}">Richiedi modifica o annullo su WhatsApp</a> · <a href="{calendarUrl}">Aggiungi al calendario</a></p>
<p style="text-align:center;padding-top:20px">{firma}</p>
</div>`,
    },
    cancelled: {
      subject: "Cancellazione prenotazione · {pnr} · {tour}",
      text: [
        "Ciao {nome},",
        "",
        "La prenotazione {pnr} per {tour} del {fecha} alle {hora} è stata cancellata.",
        "",
        "Partecipanti: {persone}",
        "Importo della prenotazione: {totale}",
        "",
        "{pagamento}",
        "",
        "Se è previsto un rimborso, il nostro team lo gestirà manualmente e ti aggiornerà via email. Non è richiesta alcuna azione da parte tua, salvo diversa indicazione.",
        "",
        "Per assistenza indica sempre il riferimento {pnr}: {assistenza}",
        "",
        "{firma}",
      ].join("\n"),
      html: `<div style="font-family:arial,sans-serif;margin:5px;color:#3c3c3c">
<p>Ciao {nome},</p>
<p>La prenotazione <b>{pnr}</b> per <b>{tour}</b> del <b>{fecha}</b> alle <b>{hora}</b> è stata cancellata.</p>
<ul>
<li style="margin-bottom:10px"><b>Partecipanti:</b> {persone}</li>
<li style="margin-bottom:10px"><b>Importo:</b> {totale}</li>
</ul>
<p>{pagamento}</p>
<p>Se è previsto un rimborso, il nostro team lo gestirà manualmente e ti aggiornerà via email.</p>
<p>Assistenza (riferimento {pnr}): {assistenza}</p>
<p style="text-align:center;padding-top:20px">{firma}</p>
</div>`,
    },
    expired: {
      subject: "Prenotazione scaduta · {pnr} · {tour}",
      text: [
        "Ciao {nome},",
        "",
        "la tua prenotazione {pnr} per {tour} del {fecha} alle {hora} è scaduta.",
        "",
        "Non abbiamo ricevuto il tuo messaggio WhatsApp entro i tempi indicati, quindi i posti riservati sono stati liberati e la prenotazione non è più attiva.",
        "",
        "Partecipanti: {persone}",
        "Importo della prenotazione: {totale}",
        "",
        "Se vuoi ancora partecipare, effettua una nuova prenotazione dal sito oppure scrivici per assistenza: {assistenza}",
        "",
        "Riferimento: {pnr}",
        "",
        "{firma}",
      ].join("\n"),
      html: `<div style="font-family:arial,sans-serif;margin:5px;color:#3c3c3c">
<p>Ciao {nome},</p>
<p>La tua prenotazione <b>{pnr}</b> per <b>{tour}</b> del <b>{fecha}</b> alle <b>{hora}</b> è scaduta.</p>
<p>Non abbiamo ricevuto il tuo messaggio WhatsApp entro i tempi indicati, quindi i posti riservati sono stati liberati e la prenotazione non è più attiva.</p>
<ul>
<li style="margin-bottom:10px"><b>Partecipanti:</b> {persone}</li>
<li style="margin-bottom:10px"><b>Importo:</b> {totale}</li>
</ul>
<p>Se vuoi ancora partecipare, effettua una nuova prenotazione dal sito oppure scrivici per assistenza: {assistenza}</p>
<p>Riferimento: {pnr}</p>
<p style="text-align:center;padding-top:20px">{firma}</p>
</div>`,
    },
    refunded: {
      subject: "Rimborso effettuato · {pnr} · {tour}",
      text: "Ciao {nome},\n\nAbbiamo registrato il rimborso di {rimborso} per la prenotazione {pnr} ({tour}).\n\nAssistenza: {assistenza}\n{firma}",
      html: "<p>Ciao {nome},</p><p>Abbiamo registrato il rimborso di <b>{rimborso}</b> per la prenotazione <b>{pnr}</b> ({tour}).</p><p>Assistenza: {assistenza}<br>{firma}</p>",
    },
    admin: defaultAdminEmailTemplate(),
  };
}

export function renderEmailTemplate(
  template: string,
  vars: Record<string, string>,
) {
  return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (_, key: string) =>
    Object.prototype.hasOwnProperty.call(vars, key) ? vars[key] : `{${key}}`,
  );
}

function asTemplate(
  value: unknown,
  fallback: EmailKindTemplate,
): EmailKindTemplate {
  if (!value || typeof value !== "object") return { ...fallback };
  const row = value as Partial<EmailKindTemplate>;
  return {
    from: row.from || undefined,
    recipients: Array.isArray(row.recipients) ? row.recipients : undefined,
    subject:
      typeof row.subject === "string" && row.subject.trim()
        ? row.subject
        : fallback.subject,
    text:
      typeof row.text === "string" && row.text.trim()
        ? row.text
        : fallback.text,
    html:
      typeof row.html === "string" && row.html.trim()
        ? row.html
        : fallback.html,
  };
}

/** Solo i template pre-UWT/CF7: dopo la migrazione le modifiche del gestionale restano. */
function isLegacyUwtAdminTemplate(admin: {
  subject?: string;
  text?: string;
}): boolean {
  const subject = admin.subject || "";
  const text = admin.text || "";
  if (!subject.trim() || !text.trim()) return true;
  if (subject.includes("{pnr}") || subject.includes("{kind}")) return true;
  if (text.includes("Stato:") || text.includes("\nPNR:") || text.includes("PNR: {pnr}"))
    return true;
  if (!text.includes("Teléfono:") && !text.includes("Telefono:")) return true;
  if (!text.includes("Cantidad de personas:") && !text.includes("Adulti:"))
    return true;
  return false;
}

function isLegacyConfirmedTemplate(template: EmailKindTemplate): boolean {
  return (
    (template.subject.includes("{kind}") &&
      template.subject.includes("{pnr}") &&
      !template.subject.includes("{customerSubject}")) ||
    (template.text.includes("Prenotazione {pnr}:") &&
      !template.text.includes("{fecha}"))
  );
}

function isLegacyCancelledTemplate(template: EmailKindTemplate): boolean {
  return (
    template.subject.includes("{kind}") &&
    template.subject.includes("{brand}") &&
    !/cancell/i.test(template.subject)
  );
}

export function normalizeEmailTemplates(raw: unknown, configured = false): EmailTemplates {
  const defaults = defaultEmailTemplates();
  if (!raw || typeof raw !== "object") return defaults;
  const value = raw as Partial<EmailTemplates>;
  const adminRaw =
    value.admin && typeof value.admin === "object"
      ? (value.admin as { subject?: string; text?: string })
      : {};
  const admin = !adminRaw.subject?.trim() || !adminRaw.text?.trim() || (!configured && isLegacyUwtAdminTemplate(adminRaw))
    ? defaults.admin
    : {
        subject: adminRaw.subject!.trim(),
        text: adminRaw.text!.trim(),
      };
  Object.assign(admin, { from: value.admin?.from, recipients: value.admin?.recipients });
  // Migrazione one-shot dei testi vecchi; da lì in poi vale ciò che salvi nel gestionale.
  if (!configured && adminRaw.text?.includes("Telefono:") && !adminRaw.text.includes("Teléfono:")) {
    admin.text = admin.text.replaceAll("Telefono:", "Teléfono:");
  }
  if (!configured && admin.text.includes("Tour: {tour}") && !admin.text.includes("{uwtTour}")) {
    admin.text = admin.text.replaceAll("Tour: {tour}", "Tour: {uwtTour}");
  }
  const confirmed = asTemplate(value.confirmed, defaults.confirmed);
  if (!configured && isLegacyConfirmedTemplate(confirmed)) Object.assign(confirmed, defaults.confirmed);
  const cancelled = asTemplate(value.cancelled, defaults.cancelled);
  if (!configured && isLegacyCancelledTemplate(cancelled)) Object.assign(cancelled, defaults.cancelled);
  return {
    received: asTemplate(value.received, defaults.received),
    adminCancelled: asTemplate(value.adminCancelled, defaults.adminCancelled),
    inquiry: asTemplate(value.inquiry, defaults.inquiry),
    lowSeats: asTemplate(value.lowSeats, defaults.lowSeats),
    manualRefund: asTemplate(value.manualRefund, defaults.manualRefund),
    confirmed,
    modified: asTemplate(value.modified, defaults.modified),
    cancelled,
    expired: asTemplate(value.expired, defaults.expired),
    refunded: asTemplate(value.refunded, defaults.refunded),
    admin,
  };
}

export function normalizeSettings(
  settings: Partial<Omit<Settings, "emailTemplates">> & {
    emailTemplates?: unknown;
  } & Record<string, unknown>,
): Settings {
  const templates = normalizeEmailTemplates(settings.emailTemplates, settings.emailTemplatesVersion === 1);
  const clause =
    typeof settings.cancellationClause === "string" &&
    settings.cancellationClause.trim()
      ? settings.cancellationClause.trim()
      : DEFAULT_CANCELLATION_CLAUSE;
  return {
    multiTourPercent: Number(settings.multiTourPercent ?? 10),
    minimumTours: Number(settings.minimumTours ?? 2),
    paymentHoldMinutes: settings.paymentHoldMinutes ?? 120,
    cancellationHours: Number(settings.cancellationHours ?? 24),
    lateRefundPercent: Number(settings.lateRefundPercent ?? 0),
    cancellationClause: clause,
    retentionDays: Number(settings.retentionDays ?? 730),
    emailFooter:
      typeof settings.emailFooter === "string" && settings.emailFooter.trim()
        ? settings.emailFooter
        : "FreeTourPraga · Assistenza tutti i giorni 9:00–19:00",
    emailTemplates: templates,
    emailTemplatesVersion: settings.emailTemplatesVersion === 1 ? 1 : undefined,
    lastMinuteEnabled: Boolean(settings.lastMinuteEnabled),
    lastMinuteHours: Math.min(
      168,
      Math.max(1, Number(settings.lastMinuteHours ?? 12)),
    ),
    lastMinuteDiscountPercent: Math.min(
      100,
      Math.max(0, Number(settings.lastMinuteDiscountPercent ?? 0)),
    ),
    lastMinuteTourIds: Array.isArray(settings.lastMinuteTourIds)
      ? [
          ...new Set(
            settings.lastMinuteTourIds
              .map((id) => String(id ?? "").trim())
              .filter(Boolean)
              .slice(0, 200),
          ),
        ]
      : [],
  };
}

export function customerTemplateForKind(
  templates: EmailTemplates,
  kind: string,
): EmailKindTemplate {
  if (kind === "Ricevuta") return templates.received;
  if (/rimborso effettuato/i.test(kind)) return templates.refunded;
  if (/scadut|persa/i.test(kind)) return templates.expired;
  if (/cancell/i.test(kind)) return templates.cancelled;
  if (/modific|aggiorn/i.test(kind)) return templates.modified;
  return templates.confirmed;
}
