import { Outlet, Link, useNavigate, useLocation } from 'react-router-dom';
import { useEffect, useState, createContext, useContext, useCallback } from 'react';
import { api, type User } from './api';

// ─── Auth context so children can read user + balance ──────────────
type AuthCtx = {
  user: User | null;
  balance: number;
  reload: () => void;
};
const AuthContext = createContext<AuthCtx>({ user: null, balance: 0, reload: () => {} });
export const useAuth = () => useContext(AuthContext);

// ─── Icons (inline SVGs) ──────────────────────────────────────────
const DiceIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" className="w-5 h-5" strokeWidth={1.5}>
    <rect x="3" y="3" width="18" height="18" rx="3" /><circle cx="8" cy="8" r="1" fill="currentColor" /><circle cx="16" cy="8" r="1" fill="currentColor" /><circle cx="12" cy="12" r="1" fill="currentColor" /><circle cx="8" cy="16" r="1" fill="currentColor" /><circle cx="16" cy="16" r="1" fill="currentColor" />
  </svg>
);
const BombIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" className="w-5 h-5" strokeWidth={1.5}>
    <circle cx="12" cy="14" r="7" /><path d="M12 7V3M15 5l2-2" strokeLinecap="round" />
  </svg>
);
const ShieldIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" className="w-5 h-5" strokeWidth={1.5}>
    <path d="M12 2l7 4v6c0 5-7 9-7 9s-7-4-7-9V6l7-4z" />
  </svg>
);
const UsersIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" className="w-5 h-5" strokeWidth={1.5}>
    <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M23 21v-2a4 4 0 0 0-3-3.87" /><path d="M16 3.13a4 4 0 0 1 0 7.75" />
  </svg>
);
const WalletIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" className="w-4 h-4" strokeWidth={1.5}>
    <rect x="2" y="6" width="20" height="14" rx="2" /><path d="M2 10h20M16 14h.01" strokeLinecap="round" />
  </svg>
);
const RouletteIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" className="w-5 h-5" strokeWidth={1.5}>
    <circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="4" /><path d="M12 3v4M12 17v4M3 12h4M17 12h4" strokeLinecap="round" />
  </svg>
);
const CardsIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" className="w-5 h-5" strokeWidth={1.5}>
    <rect x="4" y="2" width="12" height="18" rx="2" /><rect x="8" y="4" width="12" height="18" rx="2" />
  </svg>
);

export default function Layout() {
  const [user, setUser] = useState<User | null>(null);
  const [balance, setBalance] = useState(0);
  const [loading, setLoading] = useState(true);
  const [mobileOpen, setMobileOpen] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();

  const reload = useCallback(() => {
    api.me().then((r) => {
      setUser(r.user);
      return api.playerState().then((s) => setBalance(s.balance)).catch(() => {});
    }).catch(() => setUser(null)).finally(() => setLoading(false));
  }, []);

  useEffect(() => { reload(); }, [reload, location.pathname]);

  const logout = () => {
    api.logout().then(() => { setUser(null); navigate('/login'); }).catch(() => {});
  };

  const nav = [
    { to: '/player', label: 'Games', icon: <DiceIcon />, roles: null },
    { to: '/admin', label: 'Admin', icon: <UsersIcon />, roles: ['ADMIN', 'CASHIER'] },
    { to: '/audit', label: 'Provably Fair', icon: <ShieldIcon />, roles: null },
  ];

  const isActive = (p: string) => location.pathname === p || (p === '/player' && location.pathname === '/');

  return (
    <AuthContext.Provider value={{ user, balance, reload }}>
      <div className="min-h-screen flex">
        {/* ── Sidebar ─────────────────────────────────── */}
        <aside className={`fixed inset-y-0 left-0 z-30 w-56 bg-casino-panel border-r border-casino-border flex flex-col
          transition-transform duration-200 lg:translate-x-0 ${mobileOpen ? 'translate-x-0' : '-translate-x-full'}`}>
          {/* Logo */}
          <div className="h-16 flex items-center gap-2.5 px-5 border-b border-casino-border">
            <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-accent-cyan to-accent-green flex items-center justify-center text-casino-bg font-extrabold text-sm">
              LC
            </div>
            <span className="font-bold text-lg tracking-tight text-text-primary">LocalCasino</span>
          </div>

          {/* Nav */}
          <nav className="flex-1 py-4 px-3 space-y-1">
            {nav.map((item) => {
              if (item.roles && (!user || !item.roles.includes(user.role))) return null;
              const active = isActive(item.to);
              return (
                <Link key={item.to} to={item.to}
                  onClick={() => setMobileOpen(false)}
                  className={`flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-all duration-150
                    ${active
                      ? 'bg-accent-cyan/10 text-accent-cyan shadow-glow'
                      : 'text-text-secondary hover:bg-casino-hover hover:text-text-primary'}`}>
                  {item.icon}
                  {item.label}
                </Link>
              );
            })}
          </nav>

          {/* Games section */}
          <div className="px-3 pb-2">
            <p className="px-3 text-[10px] font-semibold uppercase tracking-widest text-text-muted mb-2">Originals</p>
            <Link to="/player?game=dice" onClick={() => setMobileOpen(false)}
              className="flex items-center gap-3 px-3 py-2 rounded-lg text-sm text-text-secondary hover:bg-casino-hover hover:text-text-primary transition">
              <DiceIcon /> Dice
            </Link>
            <Link to="/player?game=mines" onClick={() => setMobileOpen(false)}
              className="flex items-center gap-3 px-3 py-2 rounded-lg text-sm text-text-secondary hover:bg-casino-hover hover:text-text-primary transition">
              <BombIcon /> Mines
            </Link>
            <Link to="/player?game=roulette" onClick={() => setMobileOpen(false)}
              className="flex items-center gap-3 px-3 py-2 rounded-lg text-sm text-text-secondary hover:bg-casino-hover hover:text-text-primary transition">
              <RouletteIcon /> Roulette
            </Link>
            <Link to="/player?game=blackjack" onClick={() => setMobileOpen(false)}
              className="flex items-center gap-3 px-3 py-2 rounded-lg text-sm text-text-secondary hover:bg-casino-hover hover:text-text-primary transition">
              <CardsIcon /> Blackjack
            </Link>
          </div>

          {/* User */}
          {user && (
            <div className="border-t border-casino-border p-4">
              <div className="flex items-center gap-2 mb-2">
                <div className="w-8 h-8 rounded-full bg-accent-cyan/20 flex items-center justify-center text-accent-cyan font-bold text-xs uppercase">
                  {user.username[0]}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-text-primary truncate">{user.username}</p>
                  <p className="text-[10px] text-text-muted uppercase">{user.role}</p>
                </div>
              </div>
              <button onClick={logout} className="w-full text-xs text-text-muted hover:text-accent-red transition py-1">
                Sign out
              </button>
            </div>
          )}
        </aside>

        {/* ── Mobile overlay ──────────────────────────── */}
        {mobileOpen && <div className="fixed inset-0 bg-black/60 z-20 lg:hidden" onClick={() => setMobileOpen(false)} />}

        {/* ── Main content ────────────────────────────── */}
        <div className="flex-1 lg:ml-56 flex flex-col min-h-screen">
          {/* Top bar */}
          <header className="h-16 border-b border-casino-border bg-casino-panel/80 backdrop-blur-sm flex items-center px-4 lg:px-6 gap-4 sticky top-0 z-10">
            <button onClick={() => setMobileOpen(true)} className="lg:hidden text-text-secondary hover:text-text-primary p-1">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" className="w-6 h-6" strokeWidth={1.5}><path d="M3 6h18M3 12h18M3 18h18" strokeLinecap="round" /></svg>
            </button>
            <div className="flex-1" />
            {user && (
              <div className="flex items-center gap-4">
                <div className="flex items-center gap-2 bg-casino-card border border-casino-border rounded-lg px-3 py-1.5">
                  <WalletIcon />
                  <span className="text-sm font-bold text-accent-green">${(balance / 100).toFixed(2)}</span>
                </div>
              </div>
            )}
            {!user && !loading && (
              <Link to="/login" className="btn-primary text-sm">Sign in</Link>
            )}
          </header>

          <main className="flex-1 p-4 lg:p-6 animate-fade-in">
            <Outlet />
          </main>
        </div>
      </div>
    </AuthContext.Provider>
  );
}
