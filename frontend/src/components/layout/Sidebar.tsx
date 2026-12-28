import React from 'react';
import {
  Home,
  AlertTriangle,
  Camera,
  Car,
  Map,
  Route,
  Activity,
  Settings,
  ShieldCheck,
  X,
} from 'lucide-react';

interface SidebarProps {
  activeTab: string;
  onTabChange: (tab: string) => void;
  mobileOpen?: boolean;
  onCloseMobile?: () => void;
  onOpenSettings?: () => void;
  isAuthority?: boolean;
}

export const Sidebar: React.FC<SidebarProps> = ({
  activeTab,
  onTabChange,
  mobileOpen = false,
  onCloseMobile,
  onOpenSettings,
  isAuthority = false,
}) => {
  React.useEffect(() => {
    if (!mobileOpen) return;
    const close = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseMobile?.();
    };
    document.addEventListener('keydown', close);
    return () => document.removeEventListener('keydown', close);
  }, [mobileOpen, onCloseMobile]);

  const navItems = [
    { id: 'home', label: 'Home', icon: Home },
    { id: 'routes', label: 'Plan a route', icon: Route },
    { id: 'hazards', label: 'Hazard reports', icon: AlertTriangle },
    { id: 'map', label: 'Hazard map', icon: Map },
    { id: 'damage', label: 'Road photo', icon: Camera },
    { id: 'vehicle', label: 'Vehicle check', icon: Car },
    { id: 'risk', label: 'Crash history', icon: Activity },
    ...(isAuthority ? [{ id: 'authority', label: 'Authority', icon: ShieldCheck }] : []),
  ];

  return (
    <>
      {/* Mobile Backdrop */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-900/30 backdrop-blur-xs lg:hidden"
          onClick={onCloseMobile}
        />
      )}

      {/* Vertical Sidebar */}
      <aside
        className={`road-nav fixed inset-y-0 left-0 z-50 w-[244px] text-white flex flex-col justify-between transition-transform duration-200 ease-in-out lg:sticky lg:top-0 lg:h-screen lg:shrink-0 lg:translate-x-0 ${
          mobileOpen ? 'translate-x-0 shadow-2xl' : 'invisible lg:visible -translate-x-full lg:translate-x-0'
        }`}
      >
        <div className="flex flex-col h-full">
          {/* Brand Header */}
          <div className="h-24 flex items-center justify-between px-5 border-b border-white/20">
            <div className="flex items-center gap-3">
              <svg aria-hidden="true" width="62" height="58" viewBox="0 0 70 62">
                <path fill="#ffbc70" d="M30 2Q86 16 45 29Q3 44 67 60H5Q-4 36 36 25Q76 15 30 2"/>
                <path d="M37 5Q79 17 41 27Q0 42 30 59" stroke="#103740" strokeWidth="2" strokeDasharray="6 4" fill="none"/>
              </svg>
              <span className="font-bold tracking-tight text-2xl">Roadwise</span>
            </div>
            {/* Mobile Close Button */}
            {onCloseMobile && (
              <button
                type="button"
                onClick={onCloseMobile}
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-600 hover:bg-slate-100 lg:hidden cursor-pointer"
                aria-label="Close sidebar"
              >
                <X className="w-5 h-5" />
              </button>
            )}
          </div>

          {/* Navigation Links */}
          <nav aria-label="Main Navigation" className="flex-1 px-3.5 py-4 space-y-1.5 overflow-y-auto">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id} aria-current={isActive ? 'page' : undefined}
                  type="button"
                  onClick={() => {
                    onTabChange(item.id);
                    if (onCloseMobile) onCloseMobile();
                  }}
                  className={`ui-nav-item cursor-pointer group ${isActive ? 'is-active' : ''}`}
                >
                  <Icon
                    className={`w-5 h-5 shrink-0 transition-colors ${
                      isActive ? 'text-blue-600' : 'text-slate-400 group-hover:text-slate-600'
                    }`}
                  />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>

          {/* Bottom Settings Button */}
          <div className="p-3.5 border-t border-white/20">
            <button
              type="button"
              onClick={() => {
                if (onOpenSettings) onOpenSettings();
                if (onCloseMobile) onCloseMobile();
              }}
              className={`ui-nav-item cursor-pointer group ${activeTab === 'settings' ? 'is-active' : ''}`}
            >
              <Settings
                className={`w-5 h-5 shrink-0 transition-colors ${
                  activeTab === 'settings' ? 'text-blue-600' : 'text-slate-400 group-hover:text-slate-600'
                }`}
              />
              <span>Settings</span>
            </button>
          </div>
        </div>
      </aside>
    </>
  );
};

export default Sidebar;
