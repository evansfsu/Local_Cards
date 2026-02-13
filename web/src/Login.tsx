import { useState } from 'react';
import { api } from './api';
import { useAuth } from './Layout';

export default function Login() {
  const { loginSuccess } = useAuth();
  const [username, setUsername] = useState('');
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await api.login(username.trim(), pin);
      await loginSuccess(res.user);
      // Layout effect will redirect when user is set (avoids staying on login page)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login failed');
    }
    setLoading(false);
  };

  return (
    <div className="min-h-[calc(100vh-4rem)] flex items-center justify-center px-4">
      <div className="w-full max-w-sm">
        {/* Logo */}
        <div className="text-center mb-8">
          <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-accent-cyan to-accent-green mx-auto mb-4 flex items-center justify-center shadow-glow">
            <span className="text-casino-bg font-extrabold text-xl">LC</span>
          </div>
          <h1 className="text-2xl font-bold text-text-primary">Welcome back</h1>
          <p className="text-text-secondary text-sm mt-1">Sign in to LocalCasino</p>
        </div>

        <div className="card p-6 border-accent-cyan/10">
          <form onSubmit={submit} className="space-y-4">
            <div>
              <label className="label">Username</label>
              <input
                className="input w-full"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="Enter username"
                autoComplete="username"
                autoFocus
              />
            </div>
            <div>
              <label className="label">PIN / Password</label>
              <input
                className="input w-full"
                type="password"
                value={pin}
                onChange={(e) => setPin(e.target.value)}
                placeholder="Enter PIN"
                autoComplete="current-password"
              />
            </div>

            {error && (
              <div className="bg-accent-red/10 border border-accent-red/20 rounded-lg p-3 text-accent-red text-sm">
                {error}
              </div>
            )}

            <button type="submit" disabled={loading || !username || !pin} className="btn-primary w-full">
              {loading ? 'Signing in...' : 'Sign in'}
            </button>
          </form>
        </div>

        <div className="mt-4 text-center">
          <p className="text-text-muted text-xs">
            Demo accounts: <span className="text-text-secondary">player</span> / <span className="text-accent-cyan">1234</span>
            {' '}&mdash;{' '}
            <span className="text-text-secondary">admin</span> / <span className="text-accent-cyan">admin</span>
          </p>
        </div>
      </div>
    </div>
  );
}
