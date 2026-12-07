import { site } from "../site";
import { renderEmailTemplate } from "./email-templates";

export function escapeEmailHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export function renderCustomerEmailBody(template: string, vars: Record<string, string>) {
  const values = Object.fromEntries(
    Object.entries({ ...vars, affiliate: "", afiliado: "", firma: "" })
      .map(([key, value]) => [key, escapeEmailHtml(value)]),
  );
  // Saved templates may include their own footer or a complete HTML document.
  const body = /<body\b[^>]*>([\s\S]*?)<\/body>/i.exec(template)?.[1] ?? template;
  return renderEmailTemplate(
    body
      .replace(/<p\b[^>]*>\s*\{firma\}(?:\s*<br\s*\/?\s*>\s*<a\b[^>]*>\{brand\}<\/a>)?\s*<\/p>/gi, "")
      .replace(/<br\s*\/?\s*>\s*\{firma\}/gi, ""),
    values,
  );
}

export function customerEmailLayout(
  body: string,
  vars: Record<string, string>,
  contactEmail: string,
) {
  const brand = escapeEmailHtml(vars.brand);
  const title = escapeEmailHtml(`Prenotazione ${vars.kind.toLocaleLowerCase("it")}`);
  const signature = escapeEmailHtml(vars.firma).replace(/\r?\n/g, "<br>");
  const email = escapeEmailHtml(contactEmail);
  const phone = escapeEmailHtml(vars.telefonoContatto);
  const url = escapeEmailHtml(site.url);
  return `<!doctype html>
<html lang="it">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${title}</title>
</head>
<body style="margin:0;background:#f3f5f8;color:#182a42;font-family:Arial,sans-serif">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f3f5f8">
  <tr><td align="center" style="padding:20px 10px">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:620px;background:#ffffff">
      <tr><td style="padding:18px 24px;background:#071a35;color:#ffffff">
        <a href="${url}" style="color:#ffffff;text-decoration:none;font-size:21px;font-weight:bold">
          <img src="${url}/images/email-logo.png" alt="" width="34" height="34" style="vertical-align:middle;margin-right:8px">${brand}
        </a>
      </td></tr>
      <tr><td>
        <img src="${url}/images/email-prague.jpg" width="620" alt="Panorama di Praga" style="display:block;width:100%;max-width:620px;height:auto">
      </td></tr>
      <tr><td style="padding:24px 24px 0">
        <h1 style="margin:0 0 8px;font-size:24px;line-height:1.25;color:#071a35">${title}</h1>
        <p style="margin:0;color:#43556e;font-size:14px">Riferimento ${escapeEmailHtml(vars.pnr)}</p>
      </td></tr>
      <tr><td style="padding:8px 24px 24px;font-size:16px;line-height:1.55">
        ${body}
      </td></tr>
      <tr><td style="padding:20px 24px;border-top:1px solid #dfe5ec;background:#f7f9fc;font-size:14px;line-height:1.55">
        <strong>${signature}</strong><br>
        <a href="mailto:${email}" style="color:#194a77">${email}</a>${phone ? ` · ${phone}` : ""}
      </td></tr>
    </table>
  </td></tr>
</table>
</body>
</html>`;
}
