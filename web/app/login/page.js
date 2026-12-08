'use client';
import { useState } from 'react';
import { api, setSession } from '@/lib/api';

export default function Login() {
  const [login, setLogin] = useState('');
  const [password, setPassword] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault(); setBusy(true); setErr('');
    try {
      const r = await api('/auth/login', { method: 'POST', body: { login, password, client: 'web' } });
      if (r.user.role === 'ENGINEER') { setErr('Engineers use the PTSPL Android app. Web panel is for Admin, Supervisor, Central Team and Finance.'); return; }
      setSession(r.token, r.user);
      window.location.href = '/';
    } catch (e2) { setErr(e2.message); } finally { setBusy(false); }
  };
  return (
    <div className="login">
      <form className="box" onSubmit={submit}>
        <img src="/ptspl-logo.png" alt="Premium Tech Solutions Pvt. Ltd." style={{ width: '100%', maxWidth: 300, display: 'block', margin: '0 auto 14px' }} />
        <div style={{ fontWeight: 700, fontSize: 16, color: 'var(--navy)', textAlign: 'center' }}>PWD Accessibility ERP</div>
        <div className="muted small" style={{ marginBottom: 18, textAlign: 'center' }}>Web control panel</div>
        {err && <div className="alert">{err}</div>}
        <label className="f" style={{ marginBottom: 10 }}>Employee ID / Email<input value={login} onChange={(e) => setLogin(e.target.value)} autoFocus required /></label>
        <label className="f" style={{ marginBottom: 16 }}>Password<input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required /></label>
        <button className="btn p" style={{ width: '100%', justifyContent: 'center' }} disabled={busy}>{busy ? 'Signing in…' : 'Login'}</button>
      </form>
    </div>
  );
}
