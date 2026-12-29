import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation, Link } from 'react-router-dom';
import { Bell, LogOut, Menu, X } from 'lucide-react';
import { useAuth } from '../lib/auth.jsx';
import { api } from '../lib/api.js';
import { NAV, MOBILE } from '../nav.js';
import { ROLE_LABEL } from '../lib/format.js';

export default function Layout() {
  const { user, logout, settings } = useAuth();
  const [open, setOpen] = useState(false);
  const [unread, setUnread] = useState(0);
  const loc = useLocation();

  useEffect(() => setOpen(false), [loc.pathname]);
  useEffect(() => {
    let alive = true;
    const poll = () => api('/notifications/unread-count').then((r) => alive && setUnread(r.unread)).catch(() => {});
    poll();
    const t = setInterval(poll, 30000);
    window.addEventListener('campusops:notifications', poll);
    return () => { alive = false; clearInterval(t); window.removeEventListener('campusops:notifications', poll); };
  }, [loc.pathname]);

  const items = NAV.filter((n) => n.roles.includes(user.role) && !n.mobileOnly);
  const mobileKeys = MOBILE[user.role] || MOBILE.faculty;
  const mobile = mobileKeys.map((k) => NAV.find((n) => n.to === k)).filter(Boolean);

  const link = (n, cls) => (
    <NavLink key={n.to} to={n.to} end={n.end} className={({ isActive }) => `${cls} ${isActive ? 'bg-white/15 text-white' : 'text-white/75 hover:bg-white/10 hover:text-white'}`}>
      <n.icon className="h-[18px] w-[18px] shrink-0" aria-hidden /> <span>{n.label}</span>
    </NavLink>
  );

  const sidebar = (
    <nav aria-label="Main" className="flex h-full flex-col bg-primary p-3 text-sm">
      <Link to="/" className="mb-5 flex items-center gap-2 px-2 pt-2 text-white">
        <span className="grid h-8 w-8 place-items-center rounded bg-accent font-semibold">C</span>
        <div><div className="text-base font-semibold leading-tight">CampusOps</div><div className="text-[11px] text-white/65">SDNBVC Chromepet</div></div>
      </Link>
      <div className="flex-1 space-y-1 overflow-y-auto">{items.map((n) => link(n, 'flex min-h-[44px] items-center gap-3 rounded px-3 font-medium transition-colors'))}</div>
      <div className="mt-3 border-t border-white/15 pt-3 text-white">
        <div className="px-2 text-sm font-medium">{user.name}</div>
        <div className="px-2 text-xs text-white/70">{ROLE_LABEL[user.role]}</div>
        <button onClick={logout} className="mt-2 flex min-h-[44px] w-full items-center gap-3 rounded px-3 text-white/80 hover:bg-white/10"><LogOut className="h-[18px] w-[18px]" aria-hidden /> Sign out</button>
      </div>
    </nav>
  );

  return (
    <div className="min-h-screen md:pl-60">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded focus:bg-white focus:px-3 focus:py-2">Skip to content</a>
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 md:block">{sidebar}</aside>
      {open && (
        <div className="fixed inset-0 z-40 md:hidden">
          <div className="absolute inset-0 bg-slate-900/50" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-64">{sidebar}</aside>
        </div>
      )}
      <header className="sticky top-0 z-20 flex h-14 items-center justify-between border-b border-line bg-white/95 px-4 backdrop-blur" style={{ paddingTop: 'env(safe-area-inset-top)' }}>
        <button className="btn-ghost btn-sm md:hidden" onClick={() => setOpen((o) => !o)} aria-label={open ? 'Close menu' : 'Open menu'}>{open ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}</button>
        <div className="hidden text-sm text-ink-soft md:block">{settings?.campusName}</div>
        <div className="font-semibold text-primary md:hidden">CampusOps</div>
        <Link to="/notifications" className="btn-ghost btn-sm relative" aria-label={`Notifications${unread ? `, ${unread} unread` : ''}`}>
          <Bell className="h-5 w-5" aria-hidden />
          {unread > 0 && <span className="absolute right-1 top-1 grid h-4 min-w-4 place-items-center rounded-full bg-bad px-1 text-[10px] font-semibold text-white">{unread > 9 ? '9+' : unread}</span>}
        </Link>
      </header>
      <main id="main" className="mx-auto max-w-6xl px-4 py-5 pb-28 sm:px-6 md:pb-10"><Outlet /></main>
      <nav aria-label="Quick" className="fixed inset-x-0 bottom-0 z-30 flex border-t border-line bg-white md:hidden" style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}>
        {mobile.map((n) => (
          <NavLink key={n.to} to={n.to} end={n.end} className={({ isActive }) => `flex min-h-[56px] flex-1 flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${isActive ? 'text-accent-dark' : 'text-ink-soft'}`}>
            <n.icon className="h-5 w-5" aria-hidden /> {n.label}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
