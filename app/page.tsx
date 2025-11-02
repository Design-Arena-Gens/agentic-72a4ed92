"use client";
import { useMemo, useState } from 'react';
import { parseSheetToJson, normalizeAttendance, normalizeTests, normalizeFees } from '../lib/parse';
import { buildDigest, defaultRiskConfig, mergeStudents } from '../lib/risk';
import { Digest, MentorMap, RiskConfig } from '../lib/types';
import cn from 'classnames';

export default function Page() {
  const [attendanceFile, setAttendanceFile] = useState<File | null>(null);
  const [testsFile, setTestsFile] = useState<File | null>(null);
  const [feesFile, setFeesFile] = useState<File | null>(null);
  const [config, setConfig] = useState<RiskConfig>(() => {
    if (typeof window === 'undefined') return defaultRiskConfig();
    try { const saved = window.localStorage.getItem('riskConfig');
      return saved ? { ...defaultRiskConfig(), ...JSON.parse(saved) } : defaultRiskConfig(); } catch { return defaultRiskConfig(); }
  });
  const [mentorMap, setMentorMap] = useState<MentorMap>(() => {
    if (typeof window === 'undefined') return {};
    try { const saved = window.localStorage.getItem('mentorMap');
      return saved ? JSON.parse(saved) : {}; } catch { return {}; }
  });
  const [digest, setDigest] = useState<Digest | null>(null);
  const [busy, setBusy] = useState(false);

  const totals = digest?.totals;

  async function handleProcess() {
    if (!attendanceFile && !testsFile && !feesFile) return;
    setBusy(true);
    try {
      const [aRows, tRows, fRows] = await Promise.all([
        attendanceFile ? parseSheetToJson(attendanceFile) : Promise.resolve([]),
        testsFile ? parseSheetToJson(testsFile) : Promise.resolve([]),
        feesFile ? parseSheetToJson(feesFile) : Promise.resolve([]),
      ]);
      const attendance = normalizeAttendance(aRows as any);
      const tests = normalizeTests(tRows as any);
      const fees = normalizeFees(fRows as any);
      const students = mergeStudents(attendance, tests, fees, config);
      const d = buildDigest(students);
      setDigest(d);
      try { localStorage.setItem('lastDigest', JSON.stringify(d)); } catch {}
    } finally {
      setBusy(false);
    }
  }

  function persistConfig(cfg: RiskConfig) {
    setConfig(cfg); try { localStorage.setItem('riskConfig', JSON.stringify(cfg)); } catch {}
  }

  function exportCSV() {
    if (!digest) return;
    const rows = [
      ['Student ID','Student Name','Overall','Flags','Attendance %','Fees Overdue Days','Latest Score'],
      ...digest.students.map(s => [
        s.studentId,
        s.studentName || '',
        s.overall,
        s.flags.map(f=>f.label).join('; '),
        s.attendance?.attendancePct ?? '',
        s.fees?.daysOverdue ?? '',
        s.tests.sort((a,b)=> (b.testDate||'').localeCompare(a.testDate||'') )[0]?.score ?? ''
      ])
    ];
    const content = rows.map(r => r.map(x => String(x).replaceAll('"','""')).map(x=>`"${x}"`).join(',')).join('\n');
    const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = 'risk_report.csv'; a.click(); URL.revokeObjectURL(url);
  }

  function importMentors(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]; if (!file) return;
    const reader = new FileReader(); reader.onload = () => {
      try {
        const text = String(reader.result);
        const lines = text.split(/\r?\n/).filter(Boolean);
        const header = lines.shift()?.split(',').map(x=>x.trim().toLowerCase()) || [];
        const idIdx = header.findIndex(h=> ['student id','studentid','id'].includes(h));
        const emailIdx = header.findIndex(h=> ['mentor email','email'].includes(h));
        const nameIdx = header.findIndex(h=> ['mentor name','name'].includes(h));
        const map: MentorMap = {};
        for (const line of lines) {
          const cols = line.split(',');
          const sid = cols[idIdx]?.trim(); if (!sid) continue;
          map[sid] = { mentorEmail: cols[emailIdx]?.trim(), mentorName: cols[nameIdx]?.trim() };
        }
        setMentorMap(map); try { localStorage.setItem('mentorMap', JSON.stringify(map)); } catch {}
      } catch {}
    }; reader.readAsText(file);
  }

  function riskPill(sev: 'green'|'amber'|'red') {
    return <span className={cn('pill', { good: sev==='green', warn: sev==='amber', bad: sev==='red' })}><span className="dot" />{sev}</span>;
  }

  return (
    <main className="grid" style={{marginTop: 16}}>
      <section className="card" style={{display:'grid', gap: 12}}>
        <div className="kpis">
          <div className="kpi"><div className="value">{totals?.total ?? 0}</div><div className="label">Students</div></div>
          <div className="kpi"><div className="value" style={{color:'var(--good)'}}>{totals?.green ?? 0}</div><div className="label">Green</div></div>
          <div className="kpi"><div className="value" style={{color:'var(--warn)'}}>{totals?.amber ?? 0}</div><div className="label">Amber</div></div>
          <div className="kpi"><div className="value" style={{color:'var(--bad)'}}>{totals?.red ?? 0}</div><div className="label">Red</div></div>
        </div>
        <div className="inputs">
          <div className="input"><label>Attendance sheet (.xlsx/.csv)</label><input type="file" accept=".xlsx,.csv" onChange={(e)=> setAttendanceFile(e.target.files?.[0]||null)} /></div>
          <div className="input"><label>Tests sheet (.xlsx/.csv)</label><input type="file" accept=".xlsx,.csv" onChange={(e)=> setTestsFile(e.target.files?.[0]||null)} /></div>
          <div className="input"><label>Fees sheet (.xlsx/.csv)</label><input type="file" accept=".xlsx,.csv" onChange={(e)=> setFeesFile(e.target.files?.[0]||null)} /></div>
          <div className="input"><label>Mentor mapping CSV (Student ID, Mentor Email, Mentor Name)</label><input type="file" accept=".csv" onChange={importMentors} /></div>
        </div>
        <div style={{display:'flex', gap: 8}}>
          <button className="btn primary" onClick={handleProcess} disabled={busy}>{busy?'Processing?':'Generate risk report'}</button>
          <button className="btn" onClick={exportCSV} disabled={!digest}>Export CSV</button>
        </div>
      </section>

      <section className="card" style={{display:'grid', gap: 12}}>
        <h3 style={{margin:0}}>Configuration</h3>
        <div className="inputs">
          <div className="input"><label>Attendance low threshold (%)</label><input type="number" value={config.attendanceLowThreshold} onChange={(e)=> persistConfig({...config, attendanceLowThreshold: Number(e.target.value)})} /></div>
          <div className="input"><label>Score drop threshold (%)</label><input type="number" value={config.scoreDropThreshold} onChange={(e)=> persistConfig({...config, scoreDropThreshold: Number(e.target.value)})} /></div>
          <div className="input"><label>Recent window (days)</label><input type="number" value={config.recentWindowDays} onChange={(e)=> persistConfig({...config, recentWindowDays: Number(e.target.value)})} /></div>
          <div className="input"><label>Attempts remaining low (?)</label><input type="number" value={config.attemptsRemainingLow} onChange={(e)=> persistConfig({...config, attemptsRemainingLow: Number(e.target.value)})} /></div>
          <div className="input"><label>Fee overdue days (?)</label><input type="number" value={config.feeDaysOverdue} onChange={(e)=> persistConfig({...config, feeDaysOverdue: Number(e.target.value)})} /></div>
        </div>
        <div className="badge">Tip: thresholds save to your browser. Export CSV to share.</div>
      </section>

      <section className="card" style={{gridColumn:'1 / -1'}}>
        <div style={{display:'flex', alignItems:'center', justifyContent:'space-between'}}>
          <h3 style={{margin:0}}>Students</h3>
          <div style={{display:'flex', gap:8}}>
            <span className="pill"><span className="dot" style={{background:'var(--good)'}} />Green</span>
            <span className="pill"><span className="dot" style={{background:'var(--warn)'}} />Amber</span>
            <span className="pill"><span className="dot" style={{background:'var(--bad)'}} />Red</span>
          </div>
        </div>
        <div style={{overflowX:'auto'}}>
          <table className="table">
            <thead>
              <tr>
                <th>Student</th>
                <th>Overall</th>
                <th>Flags</th>
                <th>Attendance</th>
                <th>Fees</th>
                <th>Latest Score</th>
              </tr>
            </thead>
            <tbody>
              {digest?.students.map((s)=> {
                const latest = [...s.tests].sort((a,b)=> (b.testDate||'').localeCompare(a.testDate||''))[0];
                return (
                  <tr key={s.studentId}>
                    <td><div style={{display:'grid'}}><strong>{s.studentName || s.studentId}</strong><span className="badge">{s.studentId}</span></div></td>
                    <td>{riskPill(s.overall)}</td>
                    <td>{s.flags.length? s.flags.map(f=> <span key={f.key} className={cn('pill', {good:f.severity==='green', warn:f.severity==='amber', bad:f.severity==='red'})}><span className="dot" />{f.label}</span>): <span className="badge">No risks</span>}</td>
                    <td>{s.attendance ? `${s.attendance.attendancePct}%` : <span className="badge">?</span>}</td>
                    <td>{s.fees?.daysOverdue ? `${s.fees.daysOverdue} days` : <span className="badge">?</span>}</td>
                    <td>{latest?.score ?? <span className="badge">?</span>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}
