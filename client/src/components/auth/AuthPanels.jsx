import React, { useState } from 'react';
import { KeyRound, ShieldCheck, UserPlus } from 'lucide-react';
import { apiFetch, setStoredToken } from '../../lib/api';

export function AuthPanels({ initialMode = 'login', onAuthenticated }) {
  const [mode, setMode] = useState(initialMode); // 'login' | 'register'
  const [name, setName] = useState('');
  const [mobile, setMobile] = useState('');
  const [passcode, setPasscode] = useState('');
  const [needsPasscode, setNeedsPasscode] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function handleRegister(e) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await apiFetch('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({ name, mobile })
      });
      setStoredToken(res.token, res.refreshToken || '');
      onAuthenticated?.(res.user);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function handleLogin(e) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await apiFetch('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ mobile, passcode })
      });
      setStoredToken(res.token, res.refreshToken || '');
      onAuthenticated?.(res.user);
    } catch (err) {
      if (err.data?.requiresPasscode) {
        setNeedsPasscode(true);
      }
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="inline-flex p-1 rounded-2xl bg-[#F2ECE2] border border-[#E6DFD3]">
        <button
          type="button"
          onClick={() => {
            setMode('login');
            setError('');
          }}
          className={`px-4 py-2 rounded-xl text-sm font-bold cursor-pointer ${
            mode === 'login' ? 'bg-[#0F3D2E] text-white' : 'text-[#4E5D56]'
          }`}
        >
          Sign In
        </button>
        <button
          type="button"
          onClick={() => {
            setMode('register');
            setError('');
          }}
          className={`px-4 py-2 rounded-xl text-sm font-bold cursor-pointer ${
            mode === 'register' ? 'bg-[#0F3D2E] text-white' : 'text-[#4E5D56]'
          }`}
        >
          Register (New User)
        </button>
      </div>

      {mode === 'register' ? (
        <form onSubmit={handleRegister} className="card-warm p-5 space-y-4">
          <div className="flex items-center gap-2 text-[#0F3D2E]">
            <UserPlus className="w-5 h-5" />
            <h3 className="font-display text-lg font-bold">Simple Registration</h3>
          </div>
          <p className="text-xs text-[#4E5D56]">
            Enter your name and mobile number to post in the community feed or request a pickup.
            Coordinator privileges are assigned only by the Admin.
          </p>

          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-[#4E5D56] mb-1">
              Full Name
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Enter your full name"
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#E6DFD3] bg-[#FAF7F2] text-sm focus:outline-none focus:border-[#0F3D2E]"
              required
            />
          </div>

          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-[#4E5D56] mb-1">
              Mobile Number
            </label>
            <input
              type="tel"
              value={mobile}
              onChange={(e) => setMobile(e.target.value)}
              placeholder="10-digit mobile number"
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#E6DFD3] bg-[#FAF7F2] text-sm focus:outline-none focus:border-[#0F3D2E]"
              required
            />
          </div>

          {error && <p className="text-xs text-[#B8322E] font-semibold">{error}</p>}

          <button
            type="submit"
            disabled={loading}
            className="w-full py-3 rounded-xl bg-[#0F3D2E] hover:bg-[#175742] text-white font-bold text-sm cursor-pointer disabled:opacity-50"
          >
            {loading ? 'Creating Account...' : 'Complete Registration'}
          </button>
        </form>
      ) : (
        <form onSubmit={handleLogin} className="card-warm p-5 space-y-4">
          <div className="flex items-center gap-2 text-[#0F3D2E]">
            <KeyRound className="w-5 h-5" />
            <h3 className="font-display text-lg font-bold">Sign In</h3>
          </div>
          <p className="text-xs text-[#4E5D56]">
            Regular members sign in with mobile number. Authorized Coordinators &amp; Admin also enter their passcode.
          </p>

          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-[#4E5D56] mb-1">
              Mobile Number
            </label>
            <input
              type="tel"
              value={mobile}
              onChange={(e) => setMobile(e.target.value)}
              placeholder="Enter registered mobile number"
              className="w-full px-3.5 py-2.5 rounded-xl border border-[#E6DFD3] bg-[#FAF7F2] text-sm focus:outline-none focus:border-[#0F3D2E]"
              required
            />
          </div>

          <label className="flex items-center gap-2 text-xs font-semibold text-[#18211D] cursor-pointer">
            <input
              type="checkbox"
              checked={needsPasscode}
              onChange={(e) => setNeedsPasscode(e.target.checked)}
              className="accent-[#0F3D2E]"
            />
            <span className="inline-flex items-center gap-1">
              <ShieldCheck className="w-3.5 h-3.5 text-[#0F3D2E]" />
              Signing in as Coordinator or Admin
            </span>
          </label>

          {(needsPasscode || passcode) && (
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-[#4E5D56] mb-1">
                Coordinator / Admin Passcode
              </label>
              <input
                type="password"
                value={passcode}
                onChange={(e) => setPasscode(e.target.value)}
                placeholder="Enter authorized passcode"
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#E6DFD3] bg-[#FAF7F2] text-sm focus:outline-none focus:border-[#0F3D2E]"
              />
            </div>
          )}

          {error && <p className="text-xs text-[#B8322E] font-semibold">{error}</p>}

          <button
            type="submit"
            disabled={loading}
            className="w-full py-3 rounded-xl bg-[#0F3D2E] hover:bg-[#175742] text-white font-bold text-sm cursor-pointer disabled:opacity-50"
          >
            {loading ? 'Signing In...' : 'Sign In'}
          </button>
        </form>
      )}
    </div>
  );
}
