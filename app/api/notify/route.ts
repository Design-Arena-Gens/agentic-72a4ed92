import { NextRequest, NextResponse } from 'next/server';
import { defaultRiskConfig, mergeStudents, buildDigest } from '../../../lib/risk';
import type { AttendanceRow, FeeRow, TestRow } from '../../../lib/types';

async function fetchCSV(url?: string) {
  if (!url) return [] as any[];
  const res = await fetch(url, { next: { revalidate: 0 } });
  if (!res.ok) throw new Error(`Failed to fetch ${url}: ${res.status}`);
  const text = await res.text();
  const lines = text.split(/\r?\n/).filter(Boolean);
  const headers = lines.shift()?.split(',') || [];
  return lines.map((line) => {
    const cols = line.split(',');
    const row: Record<string, string> = {};
    headers.forEach((h, i) => (row[h.trim()] = (cols[i] || '').trim()));
    return row;
  });
}

function toNumber(x: any) { const n = Number(x); return Number.isFinite(n) ? n : undefined; }
function toString(x: any) { return x === undefined || x === null ? undefined : String(x).trim(); }

function normalizeAttendance(rows: Record<string, unknown>[]): AttendanceRow[] {
  return rows.map((r) => ({
    studentId: toString((r as any)['Student ID']) || toString((r as any)['studentId']) || toString((r as any)['ID']) || '',
    studentName: toString((r as any)['Student Name']) || toString((r as any)['name']),
    attendancePct: toNumber((r as any)['Attendance %']) ?? toNumber((r as any)['attendance']) ?? 0,
  })).filter((r) => r.studentId);
}

function normalizeTests(rows: Record<string, unknown>[]): TestRow[] {
  return rows.map((r) => ({
    studentId: toString((r as any)['Student ID']) || toString((r as any)['studentId']) || toString((r as any)['ID']) || '',
    studentName: toString((r as any)['Student Name']) || toString((r as any)['name']),
    subject: toString((r as any)['Subject']) || toString((r as any)['subject']),
    testDate: toString((r as any)['Test Date']) || toString((r as any)['testDate']),
    score: toNumber((r as any)['Score']) ?? toNumber((r as any)['score']) ?? 0,
    attemptsUsed: toNumber((r as any)['Attempts Used']) ?? toNumber((r as any)['attemptsUsed']),
    attemptsAllowed: toNumber((r as any)['Attempts Allowed']) ?? toNumber((r as any)['attemptsAllowed']),
  })).filter((r) => r.studentId);
}

function normalizeFees(rows: Record<string, unknown>[]): FeeRow[] {
  return rows.map((r) => ({
    studentId: toString((r as any)['Student ID']) || toString((r as any)['studentId']) || toString((r as any)['ID']) || '',
    studentName: toString((r as any)['Student Name']) || toString((r as any)['name']),
    amountDue: toNumber((r as any)['Amount Due']) ?? toNumber((r as any)['amountDue']),
    dueDate: toString((r as any)['Due Date']) || toString((r as any)['dueDate']),
    lastPaymentDate: toString((r as any)['Last Payment']) || toString((r as any)['lastPaymentDate']),
    daysOverdue: toNumber((r as any)['Days Overdue']) ?? toNumber((r as any)['daysOverdue']),
  })).filter((r) => r.studentId);
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const dryRun = searchParams.get('dryRun') === '1' || searchParams.get('dry') === '1';
  const ATTENDANCE_URL = process.env.ATTENDANCE_URL;
  const TESTS_URL = process.env.TESTS_URL;
  const FEES_URL = process.env.FEES_URL;
  try {
    const [a, t, f] = await Promise.all([
      fetchCSV(ATTENDANCE_URL),
      fetchCSV(TESTS_URL),
      fetchCSV(FEES_URL),
    ]);
    const attendance = normalizeAttendance(a);
    const tests = normalizeTests(t);
    const fees = normalizeFees(f);
    const cfg = defaultRiskConfig();
    const students = mergeStudents(attendance, tests, fees, cfg);
    const digest = buildDigest(students);

    if (dryRun) {
      return NextResponse.json({ ok: true, dryRun: true, digest });
    }

    const RESEND_API_KEY = process.env.RESEND_API_KEY;
    const to = process.env.NOTIFY_TO; // fallback recipient

    if (!RESEND_API_KEY || !to) {
      return NextResponse.json({ ok: true, emailed: false, reason: 'Missing RESEND_API_KEY or NOTIFY_TO', digest });
    }

    const { Resend } = await import('resend');
    const resend = new Resend(RESEND_API_KEY);
    const subject = `Weekly Risk Digest: ${digest.totals.red} red, ${digest.totals.amber} amber`;
    const html = renderEmail(digest);
    await resend.emails.send({ from: 'noreply@earlyrisk.education', to, subject, html });

    return NextResponse.json({ ok: true, emailed: true, digest });
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: e?.message || 'Unknown error' }, { status: 500 });
  }
}

function renderEmail(digest: ReturnType<typeof buildDigest>) {
  const rows = digest.students
    .filter((s) => s.overall !== 'green')
    .map((s) => `<tr><td>${s.studentName || s.studentId}</td><td>${s.overall}</td><td>${s.flags.map((f) => f.label).join(', ')}</td></tr>`) 
    .join('');
  return `<!doctype html><html><body>
    <h2>Early Risk Digest</h2>
    <p>Totals: Red ${digest.totals.red}, Amber ${digest.totals.amber}, Green ${digest.totals.green}</p>
    <table border="1" cellpadding="6" cellspacing="0">
      <tr><th>Student</th><th>Overall</th><th>Flags</th></tr>
      ${rows || '<tr><td colspan="3">No risks this period.</td></tr>'}
    </table>
  </body></html>`;
}
