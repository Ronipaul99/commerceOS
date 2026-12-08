const assets = "https://dev.amibey.com/email";
const supportEmail = "support@amibey.com";

function wordmark(compact = false) {
  const markWidth = compact ? 28 : 55;
  const markHeight = compact ? 22 : 43;
  const nameSize = compact ? 19 : 34;
  const productSize = compact ? 12 : 19;

  return `
    <table role="presentation" cellspacing="0" cellpadding="0" align="center" style="margin:0 auto">
      <tr>
        <td valign="middle" style="padding-right:9px">
          <img src="${assets}/amibey-mark.png" width="${markWidth}" height="${markHeight}" alt=""
            style="display:block;border:0">
        </td>
        <td align="left" valign="middle" style="color:#0b1330;font-family:Arial,sans-serif;font-weight:700">
          <div style="font-size:${nameSize}px;line-height:1.05;letter-spacing:-.5px">Amibey</div>
          <div style="font-size:${productSize}px;line-height:1.2">BusinessOS</div>
        </td>
      </tr>
    </table>`;
}

export function stagingVerificationEmail(code: string) {
  if (!/^[0-9]{6}$/.test(code)) throw new Error("Invalid email verification code");

  const digits = [...code].map(digit => `
    <td class="digit" width="16%" height="56" align="center" valign="middle" bgcolor="#ffffff"
      style="border:1px solid #cbd5ee;border-radius:10px;color:#0b1330;font-size:32px;line-height:1;font-weight:700;font-variant-numeric:tabular-nums">${digit}</td>`).join("");

  return {
    bodyText: `Amibey BusinessOS staging

Verify your email address

Your verification code is ${code}.

Enter it on the BusinessOS screen where you requested it. The code expires in 5 minutes.

Keep this code private. If you did not request it, you can safely ignore this email.

Need help? Contact ${supportEmail}.`,
    bodyHtml: `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>Verify your email address | Amibey BusinessOS</title>
  <style>
    @media (max-width: 420px) {
      .email-title { font-size:27px !important; }
      .digit { height:42px !important; font-size:24px !important; }
      .footer-cell { display:block !important; border:0 !important; padding:6px 0 !important; }
    }
  </style>
</head>
<body style="margin:0;padding:0;background-color:#ffffff;color:#0b1330;font-family:Arial,sans-serif">
  <div aria-hidden="true" style="display:none;max-height:0;overflow:hidden;mso-hide:all">
    Use the one-time code inside to verify your email address. The code expires in 5 minutes.
  </div>
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" bgcolor="#ffffff">
    <tr><td align="center" style="padding:0 12px">
      <!--[if mso]><table role="presentation" width="580" align="center" cellspacing="0" cellpadding="0"><tr><td><![endif]-->
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:580px;background-color:#ffffff">
        <tr>
          <td align="center" style="padding:22px 12px 20px;border-bottom:1px solid #d9e1ef">
            ${wordmark()}
          </td>
        </tr>
        <tr>
          <td align="center" style="padding:18px 10px 20px;font-family:Arial,sans-serif">
            <img src="${assets}/verification-envelope.png" width="246" height="141" alt=""
              style="display:block;border:0;width:100%;max-width:246px;height:auto;margin:0 auto 12px">
            <h1 class="email-title" style="margin:0 0 10px;color:#0b1330;font-size:33px;line-height:1.15;letter-spacing:-.65px">
              Verify Your Email Address
            </h1>
            <p style="margin:0;color:#273249;font-size:16px;line-height:24px">
              Use the one-time code below to verify your email address and continue in <strong>Amibey BusinessOS</strong>.
            </p>
          </td>
        </tr>
        <tr>
          <td style="padding:0 6px 16px">
            <table role="presentation" width="100%" cellspacing="0" cellpadding="0" bgcolor="#eff3ff" style="border-radius:18px">
              <tr><td align="center" style="padding:16px 12px 14px;font-family:Arial,sans-serif">
                <h2 style="margin:0 0 8px;color:#3b4966;font-size:16px;line-height:22px">Your Verification Code</h2>
                <table role="presentation" width="100%" cellspacing="5" cellpadding="0" align="center"
                  style="max-width:380px;table-layout:fixed;margin:0 auto;font-family:Arial,sans-serif">
                  <tr>${digits}</tr>
                </table>
                <p style="margin:8px 0 0;color:#273249;font-size:14px;line-height:22px">
                  <span aria-hidden="true" style="color:#135cb5;font-size:20px;vertical-align:-1px">&#9719;</span>
                  &nbsp;This code is valid for <strong style="color:#0b1330">5 minutes</strong>.
                </p>
              </td></tr>
            </table>
          </td>
        </tr>
        <tr>
          <td style="padding:0 6px 20px">
            <table role="presentation" width="100%" cellspacing="0" cellpadding="0" bgcolor="#eff8f3" style="border-radius:14px">
              <tr>
                <td width="30" align="center" valign="middle" style="padding:12px 11px">
                  <span aria-hidden="true" style="display:block;width:24px;height:24px;border:2px solid #137a50;border-radius:5px 5px 11px 11px;color:#137a50;font:bold 16px/24px Arial,sans-serif">&#10003;</span>
                </td>
                <td valign="middle" style="padding:12px 12px 12px 0;color:#233246;font:13px/19px Arial,sans-serif">
                  <strong style="display:block;color:#0b1330;font-size:14px">For your security</strong>
                  Keep this code private. If you did not request it, you can safely ignore this email.
                </td>
              </tr>
            </table>
          </td>
        </tr>
        <tr>
          <td style="padding:14px 4px 18px;border-top:1px solid #d9e1ef">
            <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
              <tr>
                <td class="footer-cell" align="center" valign="middle" style="padding:0 12px;border-right:1px solid #d9e1ef">
                  ${wordmark(true)}
                </td>
                <td class="footer-cell" align="center" valign="middle" style="padding:0 8px;color:#273249;font:13px/19px Arial,sans-serif">
                  Need help? Contact us at
                  <a href="mailto:${supportEmail}" style="color:#1040d6;font-weight:700">${supportEmail}</a>
                </td>
              </tr>
            </table>
          </td>
        </tr>
      </table>
      <!--[if mso]></td></tr></table><![endif]-->
    </td></tr>
  </table>
</body>
</html>`,
  };
}
