import React from 'react';
import {
  Shield,
  Home,
  AlertTriangle,
  Camera,
  Car,
  Map,
  Activity,
  Ambulance,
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
  const navItems = [
    { id: 'home', label: 'Home Dashboard', icon: Home },
    ...(isAuthority
      ? [{ id: 'authority', label: 'Authority Console', icon: ShieldCheck }]
      : []),
    { id: 'hazards', label: 'Hazard Reports', icon: AlertTriangle },
    { id: 'damage', label: 'Damage Detection', icon: Camera },
    { id: 'vehicle', label: 'Vehicle Safety', icon: Car },
    { id: 'map', label: 'Map & Analytics', icon: Map },
    { id: 'risk', label: 'Accident Risk', icon: Activity },
    { id: 'emergency', label: 'Emergency Support', icon: Ambulance },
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
        className={`fixed inset-y-0 left-0 z-50 w-[260px] bg-white border-r border-slate-200/90 flex flex-col justify-between transition-transform duration-200 ease-in-out lg:sticky lg:top-0 lg:h-screen lg:shrink-0 lg:translate-x-0 ${
          mobileOpen ? 'translate-x-0 shadow-2xl' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        <div className="flex flex-col h-full">
          {/* Brand Header */}
          <div className="h-20 flex items-center justify-between px-5 border-b border-slate-100">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-brand-600 flex items-center justify-center shadow-xs shrink-0">
                <Shield className="w-5 h-5 text-white" />
              </div>
              <div className="flex flex-col">
                <span className="font-bold text-slate-900 text-base tracking-tight leading-tight">
                  AI Road Vehicle
                </span>
                <span className="text-xs font-semibold text-blue-600 tracking-normal">
                  Safety System
                </span>
              </div>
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
                  key={item.id}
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
          <div className="p-3.5 border-t border-slate-100">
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
              <span>System Settings</span>
            </button>
          </div>
        </div>
      </aside>
    </>
  );
};

export default Sidebar;
