import React, { useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  Activity,
  Bell,
  Download,
  Gamepad2,
  HelpCircle,
  Home,
  LogOut,
  Menu,
  Moon,
  Palette,
  Send,
  Settings,
  ShieldCheck,
  Sliders,
  Sun,
  UserCog,
  X,
} from 'lucide-react';
import { BrandLogo } from './BrandLogo.tsx';
import { useAuth } from '../context/AuthContext.tsx';
import { useTransferManager } from '../context/TransferManagerContext.tsx';
import { formatBytes } from '../services/chunking.ts';

const NAV_ITEMS = [
  { to: '/dashboard', label: 'Home', icon: Home },
  { to: '/send', label: 'Send File', icon: Send },
  { to: '/receive', label: 'Receive File', icon: Download },
  { to: '/transfers', label: 'Active Transfers', icon: Activity },
  { to: '/games', label: 'Games', icon: Gamepad2 },
  { to: '/settings/account', label: 'Account Settings', icon: UserCog },
  { to: '/settings/gaming', label: 'Gaming Settings', icon: Sliders },
  { to: '/settings/privacy', label: 'Privacy & Security', icon: ShieldCheck },
  { to: '/settings/notifications', label: 'Notifications', icon: Bell },
  { to: '/settings/appearance', label: 'Appearance', icon: Palette },
  { to: '/help', label: 'Help & Support', icon: HelpCircle },
];

const MOBILE_TABS = [
  { to: '/dashboard', label: 'Home', icon: Home },
  { to: '/send', label: 'Send', icon: Send },
  { to: '/receive', label: 'Receive', icon: Download },
  { to: '/transfers', label: 'Transfers', icon: Activity },
  { to: '/games', label: 'Games', icon: Gamepad2 },
];

export const AppShell: React.FC = () => {
  const { user, settings, logout, updateSettings } = useAuth();
  const {
    socketConnected,
    peerSession,
    transfers,
    incomingOffers,
    activeGameRoom,
    gameInvitations,
    acceptIncomingTransfer,
    rejectIncomingTransfer,
    respondToGameInvite,
  } = useTransferManager();

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();

  const activeTransfers = transfers.filter((t) =>
    ['transferring', 'paused', 'awaiting_acceptance'].includes(t.status)
  );
  const primaryTransfer = activeTransfers[0];
  const transferPct =
    primaryTransfer && primaryTransfer.fileSize > 0
      ? Math.min(100, Math.round((primaryTransfer.bytesTransferred / primaryTransfer.fileSize) * 100))
      : 0;

  const currentNav = NAV_ITEMS.find((item) => location.pathname.startsWith(item.to));
  const pageTitle = currentNav?.label ?? 'Dashboard';

  const handleToggleTheme = () => {
    const nextTheme = settings.themeMode === 'dark' ? 'light' : 'dark';
    void updateSettings({ themeMode: nextTheme });
  };

  const handleLogout = async () => {
    await logout();
    navigate('/auth');
  };

  return (
    <div className="min-h-screen flex bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:shrink-0 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <div className="h-16 px-5 flex items-center border-b border-slate-200 dark:border-slate-800">
          <BrandLogo />
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1" aria-label="Primary Sidebar">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const showCount = item.to === '/transfers' && activeTransfers.length > 0;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) =>
                  `flex items-center justify-between px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                    isActive
                      ? 'bg-blue-600/10 text-blue-700 dark:bg-blue-500/15 dark:text-cyan-300'
                      : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-slate-100'
                  }`
                }
              >
                <span className="flex items-center gap-3 min-w-0">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </span>
                {showCount && (
                  <span className="font-mono text-xs tabular-nums text-blue-600 dark:text-cyan-400">
                    {activeTransfers.length}
                  </span>
                )}
              </NavLink>
            );
          })}
        </nav>

        <div className="p-3 border-t border-slate-200 dark:border-slate-800">
          <button
            type="button"
            onClick={handleLogout}
            className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium text-slate-600 dark:text-slate-400 hover:bg-red-50 dark:hover:bg-red-950/30 hover:text-red-600 dark:hover:text-red-400 transition-colors"
          >
            <LogOut className="w-4 h-4 shrink-0" />
            <span>Logout</span>
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/60"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-10 w-72 max-w-[82vw] bg-white dark:bg-slate-900 h-full flex flex-col border-r border-slate-200 dark:border-slate-800">
            <div className="h-16 px-4 flex items-center justify-between border-b border-slate-200 dark:border-slate-800">
              <BrandLogo />
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                aria-label="Close menu"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    onClick={() => setMobileMenuOpen(false)}
                    className={({ isActive }) =>
                      `flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                        isActive
                          ? 'bg-blue-600/10 text-blue-700 dark:bg-blue-500/15 dark:text-cyan-300'
                          : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`
                    }
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </NavLink>
                );
              })}
            </nav>
            <div className="p-3 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={handleLogout}
                className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30"
              >
                <LogOut className="w-4 h-4" />
                <span>Logout</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar (3-zone clean contract) */}
        <header className="h-16 px-4 sm:px-6 flex items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 -ml-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              aria-label="Open navigation menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <h1 className="font-display font-semibold text-base sm:text-lg text-slate-900 dark:text-white truncate">
              {pageTitle}
            </h1>
          </div>

          {/* Persistent Dual Transfer + Game Status Summary */}
          {settings.showDualStatus && (primaryTransfer || activeGameRoom || peerSession) && (
            <div className="hidden md:flex items-center gap-3 text-xs text-slate-600 dark:text-slate-300 truncate">
              {primaryTransfer && (
                <button
                  type="button"
                  onClick={() => navigate('/transfers')}
                  className="hover:text-blue-600 dark:hover:text-cyan-400 font-medium tabular-nums whitespace-nowrap"
                >
                  Transfer: {transferPct}%
                </button>
              )}
              {primaryTransfer && activeGameRoom && <span aria-hidden="true">·</span>}
              {activeGameRoom && (
                <button
                  type="button"
                  onClick={() => navigate('/games')}
                  className="hover:text-indigo-600 dark:hover:text-indigo-400 font-medium whitespace-nowrap"
                >
                  Game: {activeGameRoom.gameType.replace(/_/g, ' ')} ({activeGameRoom.status})
                </button>
              )}
              {(primaryTransfer || activeGameRoom) && <span aria-hidden="true">·</span>}
              <span className="whitespace-nowrap">
                {peerSession?.peerConnected
                  ? `Peer: ${peerSession.peerUser?.fullName ?? 'Connected'}`
                  : socketConnected
                    ? 'Signaling Ready'
                    : 'Reconnecting'}
              </span>
            </div>
          )}

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={handleToggleTheme}
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              aria-label="Toggle color theme"
            >
              {settings.themeMode === 'dark' ? (
                <Sun className="w-4 h-4" />
              ) : (
                <Moon className="w-4 h-4" />
              )}
            </button>
            <button
              type="button"
              onClick={() => navigate('/settings/account')}
              className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
            >
              <img
                src="/src/assets/images/avatar_default_player_1797401812507.jpg"
                alt={user?.fullName ?? 'User avatar'}
                referrerPolicy="no-referrer"
                className="w-6 h-6 rounded-md object-cover bg-slate-200 dark:bg-slate-700"
              />
              <span className="hidden sm:inline text-sm font-medium text-slate-800 dark:text-slate-100 max-w-[120px] truncate">
                {user?.fullName}
              </span>
            </button>
          </div>
        </header>

        {/* Global Incoming File Offers & Game Invitations (Visible on Any Page) */}
        {(incomingOffers.length > 0 || gameInvitations.length > 0) && (
          <div className="px-4 sm:px-6 pt-3 space-y-2">
            {incomingOffers.map((offer) => (
              <div
                key={offer.transferUuid}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-blue-200 dark:border-blue-900/60"
              >
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                    Incoming file from {offer.senderName}: {offer.fileName}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                    {formatBytes(offer.fileSize)} · {offer.totalChunks} chunks · Room {offer.sharingCode}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => rejectIncomingTransfer(offer.transferUuid)}
                    className="px-3 py-1.5 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    Decline
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await acceptIncomingTransfer(offer.transferUuid);
                      navigate('/transfers');
                    }}
                    className="px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-blue-600 text-white hover:bg-blue-700"
                  >
                    Accept File
                  </button>
                </div>
              </div>
            ))}

            {gameInvitations.map((inv) => (
              <div
                key={inv.id}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-900/60"
              >
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                    {inv.fromUserName} invited you to play {inv.gameType.replace(/_/g, ' ')}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Room {inv.roomCode} · Plays alongside active file transfers
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => respondToGameInvite(inv.id, false, inv.roomCode)}
                    className="px-3 py-1.5 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    Ignore
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await respondToGameInvite(inv.id, true, inv.roomCode);
                      navigate('/games');
                    }}
                    className="px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-indigo-600 text-white hover:bg-indigo-700"
                  >
                    Join Game
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Viewport Content */}
        <main className="flex-1 p-4 sm:p-6 pb-24 lg:pb-8 max-w-7xl w-full mx-auto">
          <Outlet />
        </main>
      </div>

      {/* Mobile Bottom Navigation (Compact, <= 15% viewport height) */}
      <nav
        aria-label="Mobile Bottom Navigation"
        className="lg:hidden fixed bottom-0 inset-x-0 z-40 h-16 bg-white/95 dark:bg-slate-900/95 backdrop-blur border-t border-slate-200 dark:border-slate-800 grid grid-cols-5"
      >
        {MOBILE_TABS.map((tab) => {
          const Icon = tab.icon;
          return (
            <NavLink
              key={tab.to}
              to={tab.to}
              className={({ isActive }) =>
                `flex flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors ${
                  isActive
                    ? 'text-blue-600 dark:text-cyan-400'
                    : 'text-slate-500 dark:text-slate-400'
                }`
              }
            >
              <Icon className="w-4 h-4" />
              <span className="truncate">{tab.label}</span>
            </NavLink>
          );
        })}
      </nav>
    </div>
  );
};
