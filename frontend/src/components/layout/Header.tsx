import React from 'react';
import { Menu, LogIn, LogOut } from 'lucide-react';
import { HealthResponse, UserProfile } from '../../types';

interface HeaderProps {
  onToggleMobileMenu: () => void;
  health: HealthResponse | null;
  activeTabTitle?: string;
  currentUser?: UserProfile | null;
  onOpenAuthModal?: () => void;
  onLogout?: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  onToggleMobileMenu,
  health,
  activeTabTitle = 'Dashboard',
  currentUser = null,
  onOpenAuthModal,
  onLogout,
}) => {
  const healthRequestFailed = Boolean(health?.request_error);
  const backendUnavailable =
    !healthRequestFailed && health?.status.toLowerCase() === 'offline';
  const databaseStatusLabel = healthRequestFailed
    ? 'Status check failed'
    : backendUnavailable
    ? 'Backend unavailable'
    : health?.database.connected
    ? 'Database connected'
    : health?.database.error
    ? 'Database error'
    : health
    ? 'Backend available · database disconnected'
    : 'Checking status';

  return (
    <header className="ui-app-header sticky top-0 z-30 shadow-sm">
      {/* Left: Mobile Sidebar Trigger & Current View Title */}
      <div className="flex items-center gap-3.5">
        <button
          type="button"
          onClick={onToggleMobileMenu}
          className="ui-button ui-button-ghost ui-button-icon lg:hidden cursor-pointer"
          aria-label="Open navigation sidebar"
        >
          <Menu className="w-5 h-5" />
        </button>

        <div className="hidden sm:flex flex-col">
          <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Road Safety Portal
          </span>
          <h1 className="text-lg font-bold text-slate-900 tracking-tight">
            {activeTabTitle}
          </h1>
        </div>
      </div>

      {/* Right Controls: Honest System Status, Role Perspective & User Auth */}
      <div className="flex items-center gap-3 sm:gap-4">
        {/* Real Backend / Database Connectivity Status */}
        <div
          className="ui-status-badge ui-status-neutral font-mono"
          role="status"
          aria-label={databaseStatusLabel}
        >
          <span
            className={`w-2 h-2 rounded-full ${
              health?.request_error
                ? 'bg-rose-500'
                : health?.status.toLowerCase() === 'offline'
                ? 'bg-rose-500'
                : health?.database.connected
                ? 'bg-emerald-500'
                : health?.database.error
                ? 'bg-rose-500'
                : health
                ? 'bg-amber-500'
                : 'bg-rose-500'
            }`}
          />
          <span className="hidden md:inline font-sans font-medium text-slate-700">
            {databaseStatusLabel}
          </span>
          <span className="md:hidden font-sans font-medium text-slate-700">
            {healthRequestFailed
              ? 'Check failed'
              : backendUnavailable
              ? 'Offline'
              : health?.database.connected
              ? 'DB Online'
              : health?.database.error
              ? 'DB Error'
              : health
              ? 'DB Pending'
              : 'Checking'}
          </span>
        </div>

        {/* User Account / Auth Status */}
        {currentUser ? (
          <div className="flex items-center gap-2 pl-2 border-l border-slate-200">
            <div className="hidden sm:flex flex-col text-right">
              <span className="text-xs font-bold text-slate-800 leading-tight truncate max-w-[120px]">
                {currentUser.full_name || currentUser.email.split('@')[0]}
              </span>
              <span className="text-[10px] text-blue-600 font-semibold uppercase tracking-wider">
                {currentUser.role}
              </span>
            </div>
            <button
              type="button"
              onClick={onLogout}
              className="ui-button ui-button-ghost ui-button-icon text-slate-500 hover:text-rose-600 hover:bg-rose-50 border-transparent hover:border-rose-100 cursor-pointer"
              aria-label="Sign out"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={onOpenAuthModal}
            className="ui-button ui-button-primary cursor-pointer shrink-0"
          >
            <LogIn className="w-3.5 h-3.5" />
            <span>Sign In</span>
          </button>
        )}
      </div>
    </header>
  );
};

export default Header;
