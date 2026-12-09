import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import {
  BookOpen,
  Heart,
  Home,
  LayoutDashboard,
  LogOut,
  MessageSquare,
  ShoppingBag,
  ShoppingCart,
  User,
  Wallet,
  X,
} from 'lucide-react';
import { Navbar } from './Navbar';
import { Footer } from './Footer';
import { ChatbotWidget } from '../chatbot/ChatbotWidget';
import { useAuth } from '../auth/AuthProvider';
import { getUserAvatar } from '../../lib/avatar';

const storeLinks = [
  { to: '/', label: 'Home', icon: Home, end: true },
  { to: '/shop', label: 'Shop', icon: BookOpen, end: false },
  { to: '/feed', label: 'Community Feed', icon: MessageSquare, end: false },
];

const accountSidebarLinks = [
  { to: '/profile', label: 'Profile Info', icon: User },
  { to: '/wallet', label: 'Wallet & Top-Up', icon: Wallet },
  { to: '/orders', label: 'My Orders', icon: ShoppingBag },
  { to: '/wishlist', label: 'Wishlist', icon: Heart },
  { to: '/cart', label: 'Shopping Cart', icon: ShoppingCart },
];

export function MainLayout() {
  const location = useLocation();
  const { isAdmin, isAuthenticated, logout, user } = useAuth();
  const isAdminRoute = location.pathname.startsWith('/admin');
  const [sidebarOpen, setSidebarOpen] = useState(false);

  useEffect(() => {
    setSidebarOpen(false);
  }, [location.pathname]);

  const navLinkClass = ({ isActive }: { isActive: boolean }) =>
    `flex min-h-[44px] items-center gap-3 rounded-lg px-3.5 text-sm font-bold transition-colors ${
      isActive
        ? 'bg-[#e63946] text-white shadow-[0_10px_24px_rgba(230,57,70,0.22)]'
        : 'text-zinc-300 hover:bg-white/[0.06] hover:text-white'
    }`;

  return (
    <div className="flex min-h-screen flex-col overflow-x-hidden bg-[#121212] font-sans text-white">
      <Navbar
        sidebarOpen={sidebarOpen}
        onToggleSidebar={!isAdminRoute ? () => setSidebarOpen((open) => !open) : undefined}
      />

      {!isAdminRoute && (
        <AnimatePresence>
          {sidebarOpen && (
            <>
              <motion.button
                type="button"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={() => setSidebarOpen(false)}
                className="fixed inset-0 z-[55] bg-black/65 backdrop-blur-sm"
                aria-label="Close sidebar overlay"
              />
              <motion.aside
                initial={{ x: -300 }}
                animate={{ x: 0 }}
                exit={{ x: -300 }}
                transition={{ type: 'spring', stiffness: 280, damping: 30 }}
                className="fixed inset-y-0 left-0 z-[60] flex w-[284px] max-w-[calc(100vw-32px)] flex-col border-r border-[#2e333d] bg-[#111216] shadow-2xl"
              >
                <div className="flex h-16 items-center justify-between border-b border-[#2e333d] px-4 lg:h-[72px]">
                  <Link to="/" className="flex items-center gap-2.5">
                    <img src="/img/logo_4k_icon.svg" alt="" className="h-8 w-8 object-contain" />
                    <span className="text-lg font-black tracking-wide text-white">AkibaCore</span>
                  </Link>
                  <button
                    type="button"
                    onClick={() => setSidebarOpen(false)}
                    className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-[#2e333d] text-zinc-300 transition-colors hover:border-[#e63946] hover:text-white"
                    aria-label="Close sidebar"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <nav className="flex-1 space-y-6 overflow-y-auto px-3.5 py-5">
                  <div>
                    <div className="mb-2 px-3 text-[11px] font-black uppercase tracking-[0.18em] text-[#5e6677]">
                      Explore
                    </div>
                    <div className="space-y-1">
                      {storeLinks.map(({ to, label, icon: Icon, end }) => (
                        <NavLink key={to} to={to} end={end} className={navLinkClass}>
                          <Icon className="h-4 w-4 shrink-0" />
                          <span>{label}</span>
                        </NavLink>
                      ))}
                    </div>
                  </div>

                  {isAuthenticated && (
                    <div>
                      <div className="mb-2 px-3 text-[11px] font-black uppercase tracking-[0.18em] text-[#5e6677]">
                        Account
                      </div>
                      <div className="space-y-1">
                        {accountSidebarLinks.map(({ to, label, icon: Icon }) => (
                          <NavLink key={to} to={to} className={navLinkClass}>
                            <Icon className="h-4 w-4 shrink-0" />
                            <span>{label}</span>
                          </NavLink>
                        ))}
                      </div>
                    </div>
                  )}

                  {isAdmin && (
                    <div>
                      <div className="mb-2 px-3 text-[11px] font-black uppercase tracking-[0.18em] text-[#5e6677]">
                        Administration
                      </div>
                      <NavLink to="/admin" className={navLinkClass}>
                        <LayoutDashboard className="h-4 w-4 shrink-0" />
                        <span>Admin Panel</span>
                      </NavLink>
                    </div>
                  )}
                </nav>

                <div className="border-t border-[#2e333d] p-3.5">
                  {isAuthenticated ? (
                    <div className="flex min-w-0 items-center gap-3 rounded-lg bg-[#1a1b22] p-2.5">
                      <img
                        src={getUserAvatar(user)}
                        alt=""
                        className="h-10 w-10 shrink-0 rounded-full object-cover ring-2 ring-[#2e333d]"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-bold text-white">{user?.username || 'Member'}</div>
                        <div className="truncate text-xs text-[#5e6677]">{user?.email || ''}</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void logout()}
                        className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-zinc-400 transition-colors hover:bg-red-500/10 hover:text-red-300"
                        aria-label="Logout"
                        title="Logout"
                      >
                        <LogOut className="h-4 w-4" />
                      </button>
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 gap-2">
                      <Link
                        to="/login"
                        className="flex min-h-[44px] items-center justify-center rounded-lg border border-[#2e333d] bg-[#1a1b22] text-sm font-bold text-white transition-colors hover:border-[#e63946]"
                      >
                        Login
                      </Link>
                      <Link
                        to="/register"
                        className="flex min-h-[44px] items-center justify-center rounded-lg bg-[#e63946] text-sm font-bold text-white transition-colors hover:bg-[#ff315a]"
                      >
                        Register
                      </Link>
                    </div>
                  )}
                </div>
              </motion.aside>
            </>
          )}
        </AnimatePresence>
      )}

      <main className="flex-1 w-full pt-[94px] sm:pt-[98px] lg:pt-[106px]">
        <Outlet />
      </main>
      <Footer />
      {!isAdminRoute && <ChatbotWidget />}
    </div>
  );
}
