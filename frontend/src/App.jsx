import { useCallback, useEffect, useState } from 'react';
import { Link, NavLink, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { ChevronRight, LayoutDashboard, Menu, Moon, PhoneCall, ShieldAlert, Sun } from 'lucide-react';
import { SCHEMES, useTheme } from './hooks/useTheme';
import Dashboard from './pages/Dashboard';
import Calls from './pages/Calls';
import CallDetail from './pages/CallDetail';

const TITLES = [
  [/^\/calls\/\d+/, 'Call details', 'Recording, transcript and risk analysis'],
  [/^\/calls/, 'Calls', 'Every recorded call with its analysis'],
  [/^\//, 'Dashboard', 'Communication risk overview'],
];

function Layout() {
  const { theme, toggle, scheme, setScheme } = useTheme();
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);
  const [tick, setTick] = useState(0);

  const refresh = useCallback(() => setTick((t) => t + 1), []);

  useEffect(() => { setOpen(false); }, [pathname]);

  useEffect(() => { // keep the data fresh without a button
    const id = setInterval(() => setTick((t) => t + 1), 10000);
    return () => clearInterval(id);
  }, []);

  const [, title, sub] = TITLES.find(([re]) => re.test(pathname));

  return (
    <div className="shell">
      <div className={`backdrop ${open ? 'open' : ''}`} onClick={() => setOpen(false)} />
      <aside className={`sidebar ${open ? 'open' : ''}`}>
        <div className="sidebar-brand">
          <div className="logo"><ShieldAlert size={19} /></div>
          <div><strong>CallVault</strong><span>Call analysis</span></div>
        </div>
        <nav className="nav" aria-label="Main">
          <div className="nav-label">Menu</div>
          <NavLink to="/" end><LayoutDashboard size={17} /> Dashboard</NavLink>
          <NavLink to="/calls"><PhoneCall size={17} /> Calls</NavLink>
        </nav>
        <div className="sidebar-foot">
          <div>
            <div className="nav-label" style={{ padding: '0 0 8px' }}>Appearance</div>
            <div className="swatches" role="group" aria-label="Colour scheme">
              {SCHEMES.map((s) => (
                <button
                  key={s.id || 'azure'}
                  type="button"
                  className="swatch"
                  title={s.label}
                  aria-label={`${s.label} scheme`}
                  aria-pressed={scheme === s.id}
                  onClick={() => setScheme(s.id)}
                  style={{ background: { '': '#2f7fe8', navy: '#3b5bc4', petrol: '#1a7f93', iris: '#7c3aed', ink: '#52525b' }[s.id] }}
                />
              ))}
              <button type="button" className="btn btn-sm btn-icon" style={{ marginLeft: 'auto' }} onClick={toggle} aria-label="Toggle dark mode">
                {theme === 'dark' ? <Sun size={14} /> : <Moon size={14} />}
              </button>
            </div>
          </div>
        </div>
      </aside>

      <div className="main">
        <header className="topbar slim">
          <button type="button" className="btn btn-icon menu-btn" onClick={() => setOpen(true)} aria-label="Open menu"><Menu size={17} /></button>
          <nav className="crumbs" aria-label="Breadcrumb">
            <Link to="/">Home</Link><ChevronRight size={13} />
            {pathname.startsWith('/calls/') && <><Link to="/calls">Calls</Link><ChevronRight size={13} /></>}
            <b>{title}</b>
            <span className="sr-only">{sub}</span>
          </nav>
        </header>
        <main className={`content ${pathname === '/' ? 'tight' : ''}`}>
          <Outlet context={{ tick, refresh }} />
        </main>
      </div>

    </div>
  );
}

export default function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Dashboard />} />
        <Route path="calls" element={<Calls />} />
        <Route path="calls/:id" element={<CallDetail />} />
        <Route path="*" element={<Dashboard />} />
      </Route>
    </Routes>
  );
}
