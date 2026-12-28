// Sends notification e-mails through Amazon SES. `from` must be on an identity SES has verified;
// The "Open in the SMPW app" button points to `siteUrl`/open?to=<route> (a link is the app's route, e.g. 'my-shifts'):
// the phone opens that address in the app when it is installed (see links/README.md). With `install` (the
// welcome e-mail) the button is "Get the SMPW app" and points to `siteUrl`/get, which leads to the app stores.
import { SESv2Client, SendEmailCommand } from '@aws-sdk/client-sesv2';

const escape = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export function renderMail({ subject, text, link = '', install = false }, siteUrl) {
  const url = `${siteUrl.replace(/\/+$/, '')}${install ? '/get' : `/open?to=${encodeURIComponent(link)}`}`;
  const button = install ? 'Get the SMPW app' : 'Open in the SMPW app';
  const footer = 'You get these e-mails as an SMPW volunteer. To stop them, turn off "E-mail me notifications" in My Profile.';
  return {
    subject,
    text: `${text}\n\n${button}: ${url}\n\n${footer}\n`,
    html: `<!DOCTYPE html><html><body style="margin:0;padding:24px;background:#f4f5f7;font-family:Arial,Helvetica,sans-serif;color:#1f2933">
<div style="max-width:520px;margin:0 auto;background:#ffffff;border-radius:8px;padding:24px">
<p style="margin:0 0 4px;font-size:13px;color:#6b7280">SMPW Angeles City</p>
<h1 style="margin:0 0 16px;font-size:18px">${escape(subject)}</h1>
<p style="margin:0 0 24px;font-size:15px;line-height:1.5">${escape(text).replace(/\n/g, '<br>')}</p>
<a href="${escape(url)}" style="display:inline-block;background:#1d4ed8;color:#ffffff;text-decoration:none;padding:10px 18px;border-radius:6px;font-size:15px">${button}</a>
<p style="margin:24px 0 0;font-size:12px;color:#6b7280">${escape(footer)}</p>
</div></body></html>`,
  };
}

export function createSes({ from, siteUrl, client = new SESv2Client({}) }) {
  return async function mail({ to, subject, text, link, install }) {
    const m = renderMail({ subject, text, link, install }, siteUrl);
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
