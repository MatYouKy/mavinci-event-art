import 'server-only';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createSupabaseAdminClient } from '@/lib/supabase/admin.server';
import { SITE } from '@/lib/SEO/site';

/*
 * Potwierdzenie zapytania z kreatora WWW (u352) — ze skrzynki systemowej CRM (jak link do hasła), odpowiedź trafia na adres biura.
 * Bez obietnicy terminu odpowiedzi. Widełki tylko wtedy, gdy klient je widział na stronie, z zastrzeżeniem, że to nie oferta.
 */

const LOGO_CID = 'mavinci-inquiry-logo@mavinci.pl';
const escapeHtml = (value: string) => value
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

export type InquiryConfirmation = {
  to: string;
  name: string;
  rows: Array<[string, string]>;
  range: string;
};

function html(input: InquiryConfirmation) {
  const firstName = escapeHtml(input.name.split(' ')[0] || input.name);
  const rows = input.rows.map(([label, value]) => `
                  <tr>
                    <td class="email-muted" style="padding:6px 12px 6px 0;color:#665b65;font-size:13px;line-height:19px;vertical-align:top;white-space:nowrap;">${escapeHtml(label)}</td>
                    <td class="email-strong" style="padding:6px 0;color:#211a1f;font-size:13px;line-height:19px;vertical-align:top;">${escapeHtml(value)}</td>
                  </tr>`).join('');
  const estimate = input.range ? `
                <p class="email-copy" style="margin:22px 0 0;color:#4d4249;font-size:14px;line-height:22px;">
                  Orientacyjne widełki z naszej strony: <strong class="email-strong" style="color:#211a1f;">${escapeHtml(input.range)}</strong>.
                  To wstępny szacunek na podstawie naszego cennika, nie oferta — dokładną wycenę przygotujemy po rozmowie.
                </p>` : '';
  return `<!doctype html>
<html lang="pl">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="color-scheme" content="light dark">
    <meta name="supported-color-schemes" content="light dark">
    <title>Otrzymaliśmy Twoje zapytanie</title>
    <style>
      :root { color-scheme: light dark; supported-color-schemes: light dark; }
      .email-header { background-color:#290812 !important; background-image:linear-gradient(#290812,#290812) !important; }
      @media (prefers-color-scheme: dark) {
        .email-background { background-color:#120b10 !important; }
        .email-card, .email-content { background-color:#24131c !important; }
        .email-panel { background-color:#321d28 !important; }
        .email-title, .email-strong { color:#f7f0ed !important; }
        .email-copy { color:#e2d8de !important; }
        .email-muted { color:#c6b7c0 !important; }
        .email-link { color:#e8d391 !important; }
      }
      [data-ogsc] .email-background { background-color:#120b10 !important; }
      [data-ogsc] .email-card, [data-ogsc] .email-content { background-color:#24131c !important; }
      [data-ogsc] .email-panel { background-color:#321d28 !important; }
      [data-ogsc] .email-title, [data-ogsc] .email-strong { color:#f7f0ed !important; }
      [data-ogsc] .email-copy { color:#e2d8de !important; }
      [data-ogsc] .email-muted { color:#c6b7c0 !important; }
      [data-ogsc] .email-link { color:#e8d391 !important; }
      @media screen and (max-width:480px) { .email-content { padding-left:24px !important; padding-right:24px !important; } }
    </style>
  </head>
  <body class="email-background" style="margin:0;padding:0;background-color:#f3efeb;color:#211a1f;font-family:Arial,Helvetica,sans-serif;">
    <div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">Dziękujemy — zapisaliśmy szczegóły Twojego wydarzenia.</div>
    <table class="email-background" role="presentation" width="100%" cellspacing="0" cellpadding="0" bgcolor="#f3efeb" style="width:100%;border-collapse:collapse;background-color:#f3efeb;">
      <tr>
        <td align="center" style="padding:28px 12px;">
          <table class="email-card" role="presentation" width="620" cellspacing="0" cellpadding="0" bgcolor="#ffffff" style="width:100%;max-width:620px;border-collapse:separate;background-color:#ffffff;border-radius:18px;overflow:hidden;">
            <tr>
              <td class="email-header" align="center" bgcolor="#290812" style="padding:30px 28px 26px;background-color:#290812;background-image:linear-gradient(#290812,#290812);">
                <a href="https://mavinci.pl" style="display:inline-block;text-decoration:none;">
                  <img src="cid:${LOGO_CID}" width="230" height="53" border="0" alt="MAVINCI" style="display:block;width:230px;max-width:100%;height:auto;border:0;color:#ffffff;font-size:22px;font-weight:700;">
                </a>
                <div style="margin-top:14px;color:#d3bb73;font-size:11px;line-height:16px;letter-spacing:2.4px;text-transform:uppercase;">Zapytanie o wydarzenie</div>
              </td>
            </tr>
            <tr>
              <td class="email-content" style="padding:34px 40px 30px;">
                <h1 class="email-title" style="margin:0;color:#211a1f;font-size:22px;line-height:30px;font-weight:700;">Dziękujemy, ${firstName}</h1>
                <p class="email-copy" style="margin:14px 0 0;color:#4d4249;font-size:14px;line-height:22px;">
                  Otrzymaliśmy Twoje zapytanie i zapisaliśmy szczegóły wydarzenia. Odezwiemy się, aby je omówić.
                </p>
                <table class="email-panel" role="presentation" width="100%" cellspacing="0" cellpadding="0" bgcolor="#f7f5f2" style="width:100%;margin-top:22px;border-collapse:separate;background-color:#f7f5f2;border-radius:12px;">
                  <tr><td style="padding:14px 18px;"><table role="presentation" cellspacing="0" cellpadding="0" style="border-collapse:collapse;">${rows}
                  </table></td></tr>
                </table>${estimate}
                <p class="email-copy" style="margin:22px 0 0;color:#4d4249;font-size:14px;line-height:22px;">
                  Jeśli chcesz coś dodać, odpowiedz na tę wiadomość albo zadzwoń:
                  <a class="email-link" href="${SITE.phoneHref}" style="color:#785c16;text-decoration:none;">${escapeHtml(SITE.telephone)}</a>.
                </p>
              </td>
            </tr>
            <tr>
              <td align="center" bgcolor="#290812" style="padding:22px 30px;background-color:#290812;background-image:linear-gradient(#290812,#290812);color:#e2d8de;font-size:11px;line-height:18px;">
                MAVINCI · SZTUKA TWORZENIA EVENTÓW<br>
                <a href="https://mavinci.pl" style="color:#d3bb73;text-decoration:none;">www.mavinci.pl</a>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

/** Wysyłka potwierdzenia. Błąd nie cofa zapisanego zapytania — wywołujący tylko go loguje. */
export async function sendInquiryConfirmation(input: InquiryConfirmation) {
  const admin = createSupabaseAdminClient();
  const { data: account, error } = await admin.from('employee_email_accounts').select('id')
    .eq('is_system_account', true).eq('is_active', true).limit(1).maybeSingle();
  if (error || !account) throw new Error('Brak aktywnego systemowego konta e-mail w ustawieniach CRM.');
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceRoleKey) throw new Error('Brak konfiguracji wysyłki wiadomości systemowych.');
  const logo = await readFile(join(process.cwd(), 'public', 'logo.png'));
  const response = await fetch(`${supabaseUrl}/functions/v1/send-email`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${serviceRoleKey}`, apikey: serviceRoleKey },
    signal: AbortSignal.timeout(20_000),
    body: JSON.stringify({
      to: input.to,
      subject: 'Otrzymaliśmy Twoje zapytanie — MAVINCI',
      body: html(input),
      replyTo: SITE.email,
      attachments: [{ filename: 'mavinci-logo.png', content: logo.toString('base64'), contentType: 'image/png', contentDisposition: 'inline', cid: LOGO_CID }],
      emailAccountId: account.id,
    }),
  });
  if (!response.ok) {
    const result = await response.json().catch(() => null) as { error?: string } | null;
    throw new Error(result?.error || `send-email ${response.status}`);
  }
}
