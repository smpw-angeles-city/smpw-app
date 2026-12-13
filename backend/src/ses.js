// Sends notification e-mails through Amazon SES. `from` must be on an identity SES has verified;
// The "Open in the SMPW app" button points to `siteUrl`/open?to=<route> (a link is the app's route, e.g. 'my-shifts'):
// the phone opens that address in the app when it is installed (see links/README.md).
import { SESv2Client, SendEmailCommand } from '@aws-sdk/client-sesv2';

const escape = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export function renderMail({ subject, text, link = '' }, siteUrl) {
  const url = `${siteUrl.replace(/\/+$/, '')}/open?to=${encodeURIComponent(link)}`;
  const footer = 'You get these e-mails as an SMPW volunteer. To stop them, turn off "E-mail me notifications" in My Profile.';
  return {
    subject,
    text: `${text}\n\nOpen in the SMPW app: ${url}\n\n${footer}\n`,
    html: `<!DOCTYPE html><html><body style="margin:0;padding:24px;background:#f4f5f7;font-family:Arial,Helvetica,sans-serif;color:#1f2933">
<div style="max-width:520px;margin:0 auto;background:#ffffff;border-radius:8px;padding:24px">
<p style="margin:0 0 4px;font-size:13px;color:#6b7280">SMPW Angeles City</p>
<h1 style="margin:0 0 16px;font-size:18px">${escape(subject)}</h1>
<p style="margin:0 0 24px;font-size:15px;line-height:1.5">${escape(text)}</p>
<a href="${escape(url)}" style="display:inline-block;background:#1d4ed8;color:#ffffff;text-decoration:none;padding:10px 18px;border-radius:6px;font-size:15px">Open in the SMPW app</a>
<p style="margin:24px 0 0;font-size:12px;color:#6b7280">${escape(footer)}</p>
</div></body></html>`,
  };
}

export function createSes({ from, siteUrl, client = new SESv2Client({}) }) {
  return async function mail({ to, subject, text, link }) {
    const m = renderMail({ subject, text, link }, siteUrl);
    await client.send(new SendEmailCommand({
      FromEmailAddress: from,
      Destination: { ToAddresses: [to] },
      Content: {
        Simple: {
          Subject: { Data: m.subject, Charset: 'UTF-8' },
          Body: { Text: { Data: m.text, Charset: 'UTF-8' }, Html: { Data: m.html, Charset: 'UTF-8' } },
        },
      },
    }));
  };
}
