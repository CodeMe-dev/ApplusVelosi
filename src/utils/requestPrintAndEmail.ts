import type { EmployeeRequestRecord } from '../types/mobilization';

function escapeHtml(value: string): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatDateTime(iso: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const hours24 = d.getHours();
  const period = hours24 >= 12 ? 'PM' : 'AM';
  const hours12 = hours24 % 12 || 12;
  const minutes = String(d.getMinutes()).padStart(2, '0');
  return `${d.getDate()} ${months[d.getMonth()]} ${d.getFullYear()}, ${hours12}:${minutes} ${period}`;
}

function toBase64Utf8(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function wrapBase64Lines(b64: string): string {
  const lines: string[] = [];
  for (let i = 0; i < b64.length; i += 76) {
    lines.push(b64.slice(i, i + 76));
  }
  return lines.join('\r\n');
}

function encodeMimeHeader(value: string): string {
  const clean = value.replace(/[\r\n]+/g, ' ').trim();
  if (/^[\x20-\x7E]*$/.test(clean)) return clean;
  return `=?UTF-8?B?${toBase64Utf8(clean)}?=`;
}

function sanitizeFileSegment(raw: string): string {
  return (raw || 'request')
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

function getRequestDetailRows(req: EmployeeRequestRecord): Array<{ label: string; value: string }> {
  if (req.customFields && req.customFields.length > 0) {
    return req.customFields.map((cf) => ({
      label: cf.label || 'Field',
      value: cf.value || '—',
    }));
  }
  if (req.requestType === 'Vacation') {
    return [
      { label: 'Leave Type', value: req.leaveType || '—' },
      { label: 'Start Date', value: req.startDate || '—' },
      { label: 'End Date', value: req.endDate || '—' },
      { label: 'Return to Work', value: req.returnToWorkDate || '—' },
      { label: 'Total Days', value: req.totalDays ? `${req.totalDays} day(s)` : '—' },
      { label: 'Flight Ticket Required', value: req.flightTicketRequired ? 'Yes' : 'No' },
      { label: 'Destination Country', value: req.destinationCountry || '—' },
      { label: 'Reliever / Handover', value: req.relieverName || '—' },
      { label: 'Emergency Contact', value: req.emergencyContact || '—' },
    ];
  }
  if (req.requestType === 'Accommodation') {
    return [
      { label: 'Accommodation Type', value: req.accommodationType || '—' },
      { label: 'Preferred Location', value: req.preferredLocation || '—' },
      { label: 'Check-In Date', value: req.checkInDate || '—' },
      { label: 'Check-Out Date', value: req.checkOutDate || '—' },
      { label: 'Duration Notes', value: req.durationNotes || '—' },
      { label: 'Occupants', value: req.occupantsCount ? String(req.occupantsCount) : '—' },
    ];
  }
  if (req.requestType === 'Vehicle') {
    return [
      { label: 'Vehicle Type', value: req.vehicleType || '—' },
      { label: 'Required Date', value: req.startDate || '—' },
      { label: 'Return Date', value: req.endDate || '—' },
      { label: 'Pickup Location', value: req.pickupLocation || '—' },
      { label: 'Drop-Off Location', value: req.dropOffLocation || '—' },
      { label: 'Driver Requirement', value: req.driverRequired || '—' },
      { label: 'Passengers', value: req.passengersCount ? String(req.passengersCount) : '—' },
      { label: 'Driving License No.', value: req.drivingLicenseNo || '—' },
    ];
  }
  return [];
}

/**
 * Generates a clean, self-contained, A4-printable HTML sheet for an Employee Request.
 */
export function buildPrintableRequestHtml(
  req: EmployeeRequestRecord,
  organizationName: string,
  includeFloatingPrintBar = false
): string {
  const formName = req.formTitle || `${req.requestType} Request Form`;
  const detailRows = getRequestDetailRows(req);
  const comments = (req.statusComments || []).slice(-12);
  const printedAt = formatDateTime(new Date().toISOString());

  const statusColor =
    req.status === 'Completed'
      ? '#065F46'
      : req.status === 'Rejected'
      ? '#991B1B'
      : req.status === 'In Progress'
      ? '#1D4ED8'
      : req.status === 'Revise Requested'
      ? '#C2410C'
      : '#92400E';

  const statusBg =
    req.status === 'Completed'
      ? '#ECFDF5'
      : req.status === 'Rejected'
      ? '#FEF2F2'
      : req.status === 'In Progress'
      ? '#EFF6FF'
      : req.status === 'Revise Requested'
      ? '#FFF7ED'
      : '#FFFBEB';

  const detailTableHtml =
    detailRows.length > 0
      ? `<table class="kv-table">
          <tbody>
            ${detailRows
              .map(
                (row) => `<tr>
                  <th>${escapeHtml(row.label)}</th>
                  <td>${escapeHtml(row.value)}</td>
                </tr>`
              )
              .join('')}
          </tbody>
        </table>`
      : `<p class="muted">No additional form fields recorded.</p>`;

  const commentsHtml =
    comments.length > 0
      ? `<div class="section">
          <h2>Timeline &amp; Status Updates</h2>
          <table class="log-table">
            <thead>
              <tr>
                <th style="width: 120px;">Date &amp; Time</th>
                <th style="width: 140px;">Department / Author</th>
                <th style="width: 130px;">Status</th>
                <th>Comment / Action</th>
              </tr>
            </thead>
            <tbody>
              ${comments
                .map(
                  (c) => `<tr>
                    <td class="mono">${escapeHtml(formatDateTime(c.createdAt))}</td>
                    <td><strong>${escapeHtml(c.authorName)}</strong><br/><span class="muted">${escapeHtml(c.department)}</span></td>
                    <td>${escapeHtml(c.actionStatus)}</td>
                    <td>${escapeHtml(c.comment)}</td>
                  </tr>`
                )
                .join('')}
            </tbody>
          </table>
        </div>`
      : '';

  const floatingBarHtml = includeFloatingPrintBar
    ? `<div class="no-print toolbar">
        <span><strong>${escapeHtml(req.requestCode)}</strong> — ${escapeHtml(formName)}</span>
        <button type="button" onclick="window.print()">Print / Save as PDF</button>
      </div>`
    : '';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(req.requestCode)} - ${escapeHtml(formName)}</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 24px;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif;
      color: #1E1E22;
      background: #FFFFFF;
      font-size: 12px;
      line-height: 1.45;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .toolbar {
      max-width: 820px;
      margin: 0 auto 16px auto;
      padding: 10px 14px;
      background: #1E1E22;
      color: #FFFFFF;
      border-radius: 8px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
    }
    .toolbar button {
      background: #FF6900;
      color: #FFFFFF;
      border: none;
      border-radius: 6px;
      padding: 8px 14px;
      font-size: 12px;
      font-weight: 700;
      cursor: pointer;
    }
    .sheet {
      max-width: 820px;
      margin: 0 auto;
      background: #FFFFFF;
    }
    .header {
      border-bottom: 3px solid #FF6900;
      padding-bottom: 12px;
      margin-bottom: 18px;
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 16px;
    }
    .org {
      font-size: 18px;
      font-weight: 800;
      color: #1E1E22;
      margin: 0;
    }
    .subtitle {
      font-size: 11px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: #746661;
      margin: 3px 0 0 0;
    }
    .ref-box {
      text-align: right;
    }
    .ref-code {
      font-family: "Courier New", monospace;
      font-size: 14px;
      font-weight: 800;
      color: #1E1E22;
    }
    .status-badge {
      display: inline-block;
      margin-top: 5px;
      padding: 3px 9px;
      border-radius: 4px;
      font-size: 11px;
      font-weight: 700;
      color: ${statusColor};
      background: ${statusBg};
      border: 1px solid ${statusColor}33;
    }
    .section {
      margin-bottom: 16px;
      page-break-inside: avoid;
      break-inside: avoid;
    }
    h2 {
      font-size: 11px;
      font-weight: 800;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: #1E1E22;
      background: #F6F6F6;
      border-left: 3px solid #FF6900;
      padding: 6px 10px;
      margin: 0 0 8px 0;
    }
    .grid-2 {
      width: 100%;
      border-collapse: collapse;
    }
    .grid-2 td {
      width: 50%;
      padding: 6px 8px;
      border: 1px solid #E3E3E3;
      vertical-align: top;
    }
    .label {
      display: block;
      font-size: 10px;
      font-weight: 700;
      text-transform: uppercase;
      color: #746661;
      margin-bottom: 2px;
    }
    .val {
      font-size: 12px;
      font-weight: 600;
      color: #1E1E22;
      word-break: break-word;
    }
    .kv-table, .log-table {
      width: 100%;
      border-collapse: collapse;
    }
    .kv-table th, .kv-table td, .log-table th, .log-table td {
      border: 1px solid #E3E3E3;
      padding: 6px 8px;
      text-align: left;
      vertical-align: top;
    }
    .kv-table th {
      width: 34%;
      background: #FAFAFA;
      font-size: 11px;
      font-weight: 700;
      color: #323233;
    }
    .log-table th {
      background: #FAFAFA;
      font-size: 10px;
      font-weight: 700;
      text-transform: uppercase;
      color: #746661;
    }
    .mono {
      font-family: "Courier New", monospace;
      font-size: 11px;
    }
    .muted {
      color: #616164;
      font-size: 11px;
    }
    .note-box {
      border: 1px solid #E3E3E3;
      background: #FAFAFA;
      padding: 8px 10px;
      border-radius: 4px;
      margin-top: 8px;
      white-space: pre-wrap;
    }
    .signatures {
      display: flex;
      gap: 16px;
      margin-top: 24px;
      padding-top: 12px;
      border-top: 1px solid #E3E3E3;
      page-break-inside: avoid;
      break-inside: avoid;
    }
    .sig-col {
      flex: 1;
    }
    .sig-line {
      height: 28px;
      border-bottom: 1px solid #323233;
      margin-bottom: 5px;
    }
    .footer-meta {
      margin-top: 16px;
      font-size: 10px;
      color: #746661;
      display: flex;
      justify-content: space-between;
    }
    @page {
      size: A4;
      margin: 12mm;
    }
    @media print {
      body { padding: 0; }
      .no-print { display: none !important; }
    }
  </style>
</head>
<body>
  ${floatingBarHtml}
  <div class="sheet">
    <div class="header">
      <div>
        <h1 class="org">${escapeHtml(organizationName)}</h1>
        <p class="subtitle">Official Employee Request — ${escapeHtml(formName)}</p>
      </div>
      <div class="ref-box">
        <div class="ref-code">${escapeHtml(req.requestCode)}</div>
        <div class="muted">Filed: ${escapeHtml(formatDateTime(req.createdAt))}</div>
        <div class="status-badge">${escapeHtml(req.status)}</div>
      </div>
    </div>

    <div class="section">
      <h2>1. Employee Information</h2>
      <table class="grid-2">
        <tr>
          <td><span class="label">Employee Name</span><span class="val">${escapeHtml(req.employeeName)}</span></td>
          <td><span class="label">Department</span><span class="val">${escapeHtml(req.employeeDepartment)}</span></td>
        </tr>
        <tr>
          <td><span class="label">Employee Email</span><span class="val mono">${escapeHtml(req.email || '—')}</span></td>
          <td><span class="label">Badge / Employee No.</span><span class="val mono">${escapeHtml(req.badgeNo || '—')}</span></td>
        </tr>
        <tr>
          <td><span class="label">Position / Designation</span><span class="val">${escapeHtml(req.position || '—')}</span></td>
          <td><span class="label">Project / Site</span><span class="val">${escapeHtml(req.projectName || '—')}</span></td>
        </tr>
        <tr>
          <td><span class="label">Contact Number</span><span class="val">${escapeHtml(req.contactNumber || '—')}</span></td>
          <td><span class="label">Urgency / Priority</span><span class="val">${escapeHtml(req.urgency || 'Normal')}</span></td>
        </tr>
      </table>
    </div>

    <div class="section">
      <h2>2. Request Details</h2>
      ${detailTableHtml}
      ${
        req.reason
          ? `<div class="note-box"><span class="label">Reason / Employee Notes</span>${escapeHtml(req.reason)}</div>`
          : ''
      }
    </div>

    <div class="section">
      <h2>3. Processing, Approval &amp; Fulfillment Summary</h2>
      <table class="grid-2">
        <tr>
          <td><span class="label">Department Reviewer</span><span class="val">${escapeHtml(req.departmentReviewerName || req.departmentHODName || '—')}</span></td>
          <td><span class="label">Department Reviewed At</span><span class="val">${escapeHtml(formatDateTime(req.departmentReviewedAt))}</span></td>
        </tr>
        <tr>
          <td><span class="label">Handling / Concerned Dept</span><span class="val">${escapeHtml(req.concernedDepartment || req.requestedServiceDepartment || req.employeeDepartment)}</span></td>
          <td><span class="label">Processed / Assigned To</span><span class="val">${escapeHtml(req.assignedTo || '—')}</span></td>
        </tr>
        <tr>
          <td><span class="label">Fulfillment / Booking / Ref #</span><span class="val">${escapeHtml(req.accommodationAssigned || '—')}</span></td>
          <td><span class="label">Completed At</span><span class="val">${escapeHtml(formatDateTime(req.deptAcknowledgedAt || req.concernedDeptCompletedAt))}</span></td>
        </tr>
        <tr>
          <td><span class="label">Department Remarks</span><span class="val">${escapeHtml(req.departmentRemarks || '—')}</span></td>
          <td><span class="label">Processing / Closure Remarks</span><span class="val">${escapeHtml(req.concernedDeptRemarks || req.deptAcknowledgmentNotes || '—')}</span></td>
        </tr>
      </table>
      ${
        req.rejectionReason
          ? `<div class="note-box" style="border-color:#FCA5A5;background:#FEF2F2;"><span class="label" style="color:#991B1B;">Rejection Reason</span>${escapeHtml(req.rejectionReason)}</div>`
          : ''
      }
      ${
        req.revisionNotes
          ? `<div class="note-box" style="border-color:#FDBA74;background:#FFF7ED;"><span class="label" style="color:#C2410C;">Revision Notes</span>${escapeHtml(req.revisionNotes)}</div>`
          : ''
      }
    </div>

    ${commentsHtml}

    <div class="signatures">
      <div class="sig-col">
        <div class="sig-line"></div>
        <div class="label">Employee</div>
        <div class="muted">${escapeHtml(req.employeeName)}</div>
      </div>
      <div class="sig-col">
        <div class="sig-line"></div>
        <div class="label">${escapeHtml(req.employeeDepartment)} Reviewer</div>
        <div class="muted">${escapeHtml(req.departmentReviewerName || 'Pending')}</div>
      </div>
      <div class="sig-col">
        <div class="sig-line"></div>
        <div class="label">Processed / Approved By</div>
        <div class="muted">${escapeHtml(req.assignedTo || req.deptAcknowledgedBy || 'Pending')}</div>
      </div>
    </div>

    <div class="footer-meta">
      <span>${escapeHtml(organizationName)} · Employee Request Management</span>
      <span>Printed: ${escapeHtml(printedAt)}</span>
    </div>
  </div>
</body>
</html>`;
}

/**
 * Prints the formatted request using an isolated hidden iframe so modal overflow
 * and parent layout chrome never clip or blank the printed page.
 */
export function printRequestDocument(
  req: EmployeeRequestRecord,
  organizationName: string
): Promise<{ ok: boolean; inIframe: boolean }> {
  const html = buildPrintableRequestHtml(req, organizationName, false);
  const inIframe = (() => {
    try {
      return window.self !== window.top;
    } catch {
      return true;
    }
  })();

  return new Promise((resolve) => {
    const iframe = document.createElement('iframe');
    iframe.setAttribute('aria-hidden', 'true');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    iframe.style.opacity = '0';
    iframe.style.pointerEvents = 'none';

    let cleaned = false;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      if (iframe.parentNode) {
        iframe.parentNode.removeChild(iframe);
      }
    };

    const triggerPrint = () => {
      try {
        const win = iframe.contentWindow;
        if (!win) {
          cleanup();
          resolve({ ok: false, inIframe });
          return;
        }
        win.addEventListener('afterprint', cleanup, { once: true });
        win.focus();
        win.print();
        // Keep iframe alive long enough for the OS print dialog to finish
        window.setTimeout(cleanup, 60_000);
        resolve({ ok: true, inIframe });
      } catch {
        cleanup();
        resolve({ ok: false, inIframe });
      }
    };

    iframe.onload = () => {
      window.setTimeout(triggerPrint, 60);
    };

    document.body.appendChild(iframe);
    const doc = iframe.contentDocument || iframe.contentWindow?.document;
    if (doc) {
      doc.open();
      doc.write(html);
      doc.close();
    } else {
      iframe.srcdoc = html;
    }
  });
}

/**
 * Downloads a standalone printable HTML document with a built-in Print / Save as PDF button.
 */
export function downloadPrintableRequestHtml(
  req: EmployeeRequestRecord,
  organizationName: string
): string {
  const html = buildPrintableRequestHtml(req, organizationName, true);
  const fileName = `${sanitizeFileSegment(req.requestCode)}-Request-Form.html`;
  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
  return fileName;
}

/**
 * Builds an Outlook-compatible HTML email body for sharing a completed request.
 */
export function buildCompletedRequestEmailHtml(
  req: EmployeeRequestRecord,
  organizationName: string,
  plainBody: string
): string {
  const formName = req.formTitle || `${req.requestType} Request`;
  const escapedBodyHtml = escapeHtml(plainBody).replace(/\r?\n/g, '<br/>');
  return `<!DOCTYPE html>
<html>
<head><meta charset="UTF-8" /></head>
<body style="margin:0;padding:16px;font-family:Segoe UI,Arial,sans-serif;font-size:13px;color:#1E1E22;background:#FFFFFF;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:640px;border:1px solid #E3E3E3;border-radius:8px;overflow:hidden;">
    <tr>
      <td style="background:#1E1E22;padding:14px 20px;border-bottom:3px solid #FF6900;">
        <div style="font-size:11px;color:#FF6900;font-family:Consolas,monospace;font-weight:bold;">${escapeHtml(req.requestCode)} · COMPLETED</div>
        <div style="font-size:16px;color:#FFFFFF;font-weight:bold;margin-top:2px;">${escapeHtml(formName)}</div>
        <div style="font-size:11px;color:#D4D4D8;margin-top:2px;">${escapeHtml(organizationName)}</div>
      </td>
    </tr>
    <tr>
      <td style="padding:18px 20px;line-height:1.6;color:#1E1E22;">
        ${escapedBodyHtml}
      </td>
    </tr>
  </table>
</body>
</html>`;
}

/**
 * Downloads an RFC-822 .eml email draft (with X-Unsent: 1) so Classic Desktop Outlook
 * or Apple Mail opens it directly as an editable, ready-to-send email.
 */
export function downloadCompletedRequestEml(options: {
  to: string;
  subject: string;
  plainBody: string;
  htmlBody: string;
  requestCode: string;
}): string {
  const boundary = `----=_Part_ApplusReq_${Date.now().toString(36)}`;
  const emlLines = [
    `To: ${options.to.replace(/[\r\n]+/g, ' ').trim()}`,
    `Subject: ${encodeMimeHeader(options.subject)}`,
    'X-Unsent: 1',
    'MIME-Version: 1.0',
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    '',
    `--${boundary}`,
    'Content-Type: text/plain; charset="utf-8"',
    'Content-Transfer-Encoding: base64',
    '',
    wrapBase64Lines(toBase64Utf8(options.plainBody)),
    '',
    `--${boundary}`,
    'Content-Type: text/html; charset="utf-8"',
    'Content-Transfer-Encoding: base64',
    '',
    wrapBase64Lines(toBase64Utf8(options.htmlBody)),
    '',
    `--${boundary}--`,
    '',
  ].join('\r\n');

  const fileName = `${sanitizeFileSegment(options.requestCode)}-Completed-Email.eml`;
  const blob = new Blob([emlLines], { type: 'message/rfc822;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
  return fileName;
}

export function buildOutlookWebComposeUrl(to: string, subject: string, body: string): string {
  const cappedBody = body.length > 1600 ? `${body.slice(0, 1560)}\n\n[Truncated — paste full text if needed]` : body;
  const params = new URLSearchParams({
    to: to.trim(),
    subject: subject.trim(),
    body: cappedBody,
  });
  return `https://outlook.office.com/mail/deeplink/compose?${params.toString()}`;
}

export function buildGmailComposeUrl(to: string, subject: string, body: string): string {
  const cappedBody = body.length > 1600 ? `${body.slice(0, 1560)}\n\n[Truncated — paste full text if needed]` : body;
  const params = new URLSearchParams({
    view: 'cm',
    fs: '1',
    to: to.trim(),
    su: subject.trim(),
    body: cappedBody,
  });
  return `https://mail.google.com/mail/?${params.toString()}`;
}

export function buildSafeMailtoUrl(to: string, subject: string, body: string): string {
  const cappedBody = body.length > 1400 ? `${body.slice(0, 1360)}\n\n[See full details in portal]` : body;
  const normalizedBody = cappedBody.replace(/\r?\n/g, '\r\n');
  return `mailto:${encodeURIComponent(to.trim())}?subject=${encodeURIComponent(
    subject.trim()
  )}&body=${encodeURIComponent(normalizedBody)}`;
}

/**
 * Copies text to clipboard with an automatic textarea + execCommand fallback
 * so copying still works inside sandboxed iframes where navigator.clipboard is blocked.
 */
export async function copyTextReliably(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to execCommand fallback
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', 'true');
    ta.style.position = 'fixed';
    ta.style.top = '-9999px';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}
