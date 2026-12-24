import { BookOpen, Building2, ChartScatter, CloudSun, FileText, LayoutDashboard, Leaf, Map as MapIcon, Menu, X } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { provider } from '../data/provider';
import { day } from '../lib/format';
import { useDataset } from '../state/dataset';

const NAV = [
  [['/', 'Overview', LayoutDashboard], ['/map', 'Heat map', MapIcon]],
  [['/seasonal', 'Seasonal analysis', CloudSun], ['/growth', 'Urban growth', Building2], ['/vegetation', 'Vegetation watch', Leaf], ['/analytics', 'Climate analytics', ChartScatter]],
  [['/reports', 'Reports', FileText], ['/methods', 'Data and methods', BookOpen]],
] as const;

export function Layout({ children }: { children: ReactNode }) {
  const { catalog } = useDataset();
  const { pathname, search } = useLocation();
  const [open, setOpen] = useState(false);
  useEffect(() => { setOpen(false); }, [pathname]);
  // Carry the chosen period between pages, but nothing page-specific.
  const old = new URLSearchParams(search);
  const keep = new URLSearchParams();
  for (const k of ['year', 'season']) if (old.get(k)) keep.set(k, old.get(k)!);
  const query = keep.size ? `?${keep}` : '';
  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[248px_minmax(0,1fr)]">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:bg-white focus:p-3">Skip to content</a>
      <aside className="z-30 bg-navy text-white lg:sticky lg:top-0 lg:flex lg:h-screen lg:flex-col max-lg:sticky max-lg:top-0">
        <div className="flex items-center justify-between px-5 py-3 lg:pt-7 lg:pb-6">
          <div className="flex items-center gap-3">
            <img src="/favicon.svg" alt="" className="size-10" />
            <div><p className="font-display text-xl leading-tight font-bold tracking-tight">Heat Watch</p><p className="text-sm text-white/70">Sunyani, Ghana</p></div>
          </div>
          <button className="rounded p-2 lg:hidden" aria-expanded={open} aria-controls="nav" aria-label={open ? 'Close menu' : 'Open menu'} onClick={() => setOpen(!open)}>{open ? <X /> : <Menu />}</button>
        </div>
        <nav id="nav" aria-label="Main" className={`${open ? '' : 'hidden'} divide-y divide-white/12 px-3 pb-3 lg:block`}>
          {NAV.map((group) => (
            <div key={group[0][0]} className="space-y-0.5 py-3 first:pt-0">
              {group.map(([to, label, Icon]) => (
                <NavLink key={to} to={to + query} end={to === '/'} className={({ isActive }) => `flex min-h-11 items-center gap-3 rounded-lg px-3 text-[15px] transition-colors ${isActive ? 'bg-white font-semibold text-navy [&>svg]:text-heat' : 'font-medium text-white/80 hover:bg-white/8 hover:text-white'}`}>
                  <Icon size={18} aria-hidden />{label}
                </NavLink>
              ))}
            </div>
          ))}
        </nav>
        <p className="mt-auto hidden px-6 py-6 text-[13px] leading-relaxed text-white/65 lg:block">
          Landsat 8 and 9, Collection 2<br />Processed {day(catalog.processed)}<br />{provider.name}
        </p>
      </aside>
      <div className="min-w-0">
        {catalog.kind === 'demonstration' && (
          <p role="note" className="border-b-2 border-[#b45309] bg-[repeating-linear-gradient(135deg,#fdf0d5_0_12px,#fae3b4_12px_24px)] px-4 py-2 text-sm font-semibold">
            Demonstration data. These values are not satellite observations and must not be cited.
          </p>
        )}
        <main id="main" tabIndex={-1} className={pathname === '/map' ? '' : 'mx-auto max-w-[1480px] px-4 py-6 lg:px-9 lg:py-9'}>{children}</main>
      </div>
    </div>
  );
}
