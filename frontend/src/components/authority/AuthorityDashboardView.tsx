import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  ShieldCheck,
  Users,
  AlertTriangle,
  CheckCircle2,
  RotateCcw,
  Search,
  UserCheck,
  ChevronLeft,
  ChevronRight,
  ShieldAlert,
  FileWarning,
  Lock,
  ArrowRightLeft,
} from 'lucide-react';
import { Hazard, UserProfile, UserRole } from '../../types';
import { fetchUsers, getApiErrorMessage, updateUserRole } from '../../services/api';
import { StatusBadge } from '../common/StatusBadge';
import HazardReportList from '../hazards/HazardReportList';

interface AuthorityDashboardViewProps {
  currentUser: UserProfile | null;
  hazards: Hazard[];
  loadingHazards: boolean;
  hazardsError?: string | null;
  onRefreshHazards: () => void;
  onHazardUpdated: (updated: Hazard) => void;
  onSelectHazard?: (hazard: Hazard) => void;
  onNavigateToRisk?: (lat: number, lon: number) => void;
  onNavigateToEmergency?: (lat: number, lon: number) => void;
  onOpenAuthModal: () => void;
}

export const AuthorityDashboardView: React.FC<AuthorityDashboardViewProps> = ({
  currentUser,
  hazards,
  loadingHazards,
  hazardsError = null,
  onRefreshHazards,
  onHazardUpdated,
  onSelectHazard,
  onNavigateToRisk,
  onNavigateToEmergency,
  onOpenAuthModal,
}) => {
  const isAuthority = currentUser?.role === 'authority';

  // Active view tab: 'tickets' | 'users'
  const [activeSubTab, setActiveSubTab] = useState<'tickets' | 'users'>('tickets');

  // User management state
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [totalUsers, setTotalUsers] = useState<number>(0);
  const [loadingUsers, setLoadingUsers] = useState<boolean>(false);
  const [userPage, setUserPage] = useState<number>(0);
  const [userPageSize, setUserPageSize] = useState<number>(10);
  const [userRoleFilter, setUserRoleFilter] = useState<string>('all');
  const [userSearchTerm, setUserSearchTerm] = useState<string>('');
  const [userError, setUserError] = useState<string | null>(null);

  // Role change confirmation modal state
  const [roleChangeTarget, setRoleChangeTarget] = useState<{
    user: UserProfile;
    newRole: UserRole;
  } | null>(null);
  const [updatingUserRole, setUpdatingUserRole] = useState<boolean>(false);
  const [roleChangeSuccess, setRoleChangeSuccess] = useState<string | null>(null);
  const [roleChangeError, setRoleChangeError] = useState<string | null>(null);
  const roleChangeDialogRef = useRef<HTMLDivElement>(null);
  const roleChangeCancelRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!roleChangeTarget) return;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    requestAnimationFrame(() => roleChangeCancelRef.current?.focus());
    return () => previousFocus?.focus();
  }, [roleChangeTarget]);

  const handleRoleDialogKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      if (!updatingUserRole) {
        setRoleChangeTarget(null);
        setRoleChangeError(null);
      }
      return;
    }
    if (event.key !== 'Tab' || !roleChangeDialogRef.current) return;

    const focusableElements = roleChangeDialogRef.current.querySelectorAll<HTMLElement>(
      'button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
    );
    if (focusableElements.length === 0) return;
    const first = focusableElements[0];
    const last = focusableElements[focusableElements.length - 1];
    if (event.shiftKey && (document.activeElement === first || !roleChangeDialogRef.current.contains(document.activeElement))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (document.activeElement === last || !roleChangeDialogRef.current.contains(document.activeElement))) {
      event.preventDefault();
      first.focus();
    }
  };

  const loadUsersList = useCallback(async () => {
    if (!isAuthority) return;
    setLoadingUsers(true);
    setUserError(null);
    try {
      const roleParam = userRoleFilter !== 'all' ? (userRoleFilter as UserRole) : undefined;
      const data = await fetchUsers(userPage * userPageSize, userPageSize, roleParam);
      setUsers(data.items);
      setTotalUsers(data.total);
    } catch (err) {
      setUserError(getApiErrorMessage(err));
    } finally {
      setLoadingUsers(false);
    }
  }, [isAuthority, userPage, userPageSize, userRoleFilter]);

  useEffect(() => {
    if (isAuthority && activeSubTab === 'users') {
      loadUsersList();
    }
  }, [isAuthority, activeSubTab, loadUsersList]);

  // Execute confirmed role update
  const handleConfirmRoleChange = async () => {
    if (!roleChangeTarget) return;
    setUpdatingUserRole(true);
    setRoleChangeError(null);
    setRoleChangeSuccess(null);

    try {
      const updatedUser = await updateUserRole(roleChangeTarget.user.id, roleChangeTarget.newRole);
      setRoleChangeSuccess(
        `Successfully changed role for ${updatedUser.email} to '${updatedUser.role}'.`
      );
      setRoleChangeTarget(null);
      setRoleChangeError(null);
      await loadUsersList();
      setTimeout(() => setRoleChangeSuccess(null), 4000);
    } catch (err) {
      setRoleChangeError(getApiErrorMessage(err));
    } finally {
      setUpdatingUserRole(false);
    }
  };

  // Metrics computation
  const reportedCount = hazards.filter((h) => h.status === 'reported').length;
  const verifiedCount = hazards.filter((h) => h.status === 'verified').length;
  const inProgressCount = hazards.filter((h) => h.status === 'in_progress').length;
  const resolvedCount = hazards.filter((h) => h.status === 'resolved').length;
  const dismissedCount = hazards.filter((h) => h.status === 'dismissed').length;
  const hazardMetricsAvailable = !loadingHazards && !hazardsError;

  // Filtered users for search query
  const filteredUsers = users.filter((u) => {
    if (!userSearchTerm.trim()) return true;
    const term = userSearchTerm.toLowerCase();
    return (
      u.email.toLowerCase().includes(term) ||
      (u.full_name && u.full_name.toLowerCase().includes(term))
    );
  });
  const userPageCount = Math.max(1, Math.ceil(totalUsers / userPageSize));
  const activeSectionLoading = activeSubTab === 'tickets' ? loadingHazards : loadingUsers;

  // Guard: If not logged in as authority, show auth prompt
  if (!currentUser || !isAuthority) {
    return (
      <section className="ui-card mx-auto my-8 max-w-xl space-y-5 p-6 text-center sm:p-8">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-amber-200 bg-amber-50 text-amber-700">
          <Lock className="h-6 w-6" aria-hidden="true" />
        </div>
        <div className="space-y-2">
          <h1 className="ui-page-title">Authority Console</h1>
          <h2 className="ui-card-title">Authority access required</h2>
          <p className="ui-secondary">
            Sign in with an authorized authority account to manage hazards and user roles.
          </p>
        </div>
        <div className="flex justify-center">
          <button
            type="button"
            onClick={onOpenAuthModal}
            className="ui-button ui-button-primary"
          >
            <ShieldCheck className="h-4 w-4" aria-hidden="true" />
            Sign in
          </button>
        </div>
      </section>
    );
  }

  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="ui-page-title">Authority Console</h1>
          <p className="ui-secondary mt-1">
            Monitor reported road hazards, review submissions, and manage authorized users.
          </p>
        </div>
        <button
          type="button"
          onClick={activeSubTab === 'tickets' ? onRefreshHazards : loadUsersList}
          disabled={activeSectionLoading}
          className="ui-button ui-button-outline shrink-0"
        >
          <RotateCcw className={`h-4 w-4 ${activeSectionLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
          <span>{activeSubTab === 'tickets' ? 'Refresh hazards' : 'Refresh users'}</span>
        </button>
      </header>

      <section aria-labelledby="authority-overview-heading" className="ui-page-section space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="authority-overview-heading" className="ui-section-title">Overview</h2>
          {hazardMetricsAvailable && (
            <span className="ui-secondary">Current loaded set · up to 100 records</span>
          )}
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
          {[
            { label: 'Loaded records', value: hazards.length, tone: 'text-slate-900' },
            { label: 'Reported', value: reportedCount, tone: 'text-amber-800' },
            { label: 'Verified', value: verifiedCount, tone: 'text-blue-800' },
            { label: 'In progress', value: inProgressCount, tone: 'text-indigo-800' },
            { label: 'Resolved', value: resolvedCount, tone: 'text-emerald-800' },
            { label: 'Dismissed', value: dismissedCount, tone: 'text-rose-800' },
          ].map(({ label, value, tone }) => (
            <article key={label} className="ui-card space-y-2 p-4">
              <h3 className="ui-secondary">{label}</h3>
              <p className={`font-mono text-2xl font-bold ${tone}`}>
                {hazardMetricsAvailable ? value : '—'}
              </p>
              <p className="ui-secondary">In the loaded set</p>
            </article>
          ))}
        </div>
        <p className="ui-secondary">
          Counts reflect the currently loaded hazard list only; the request is limited to 100 records and these are not city-wide totals.
        </p>
      </section>

      <nav aria-label="Authority sections" className="flex gap-2 rounded-xl border border-slate-200 bg-white p-2">
        <button
          id="hazard-management-tab"
          aria-pressed={activeSubTab === 'tickets'}
          type="button"
          onClick={() => setActiveSubTab('tickets')}
          className={`ui-button flex-1 ${
            activeSubTab === 'tickets'
              ? 'ui-button-primary'
              : 'ui-button-ghost'
          }`}
        >
          <FileWarning className="h-4 w-4" aria-hidden="true" />
          Hazard Management
        </button>

        <button
          id="user-management-tab"
          aria-pressed={activeSubTab === 'users'}
          type="button"
          onClick={() => setActiveSubTab('users')}
          className={`ui-button flex-1 ${
            activeSubTab === 'users'
              ? 'ui-button-primary'
              : 'ui-button-ghost'
          }`}
        >
          <Users className="h-4 w-4" aria-hidden="true" />
          User Management
        </button>
      </nav>

      {/* 3. Sub-Tab 1: Hazard Tickets */}
      {activeSubTab === 'tickets' && (
        <section
          id="hazard-management-panel"
          aria-labelledby="hazard-management-tab"
          className="space-y-4"
        >
          <HazardReportList
            hazards={hazards}
            loading={loadingHazards}
            error={hazardsError}
            currentUser={currentUser}
            onSelectHazard={onSelectHazard}
            onNavigateToRisk={onNavigateToRisk}
            onNavigateToEmergency={onNavigateToEmergency}
            onHazardUpdated={onHazardUpdated}
            onRefreshHazards={onRefreshHazards}
            enablePagination
          />
        </section>
      )}

      {/* 4. Sub-Tab 2: User Role Governance */}
      {activeSubTab === 'users' && (
        <section
          id="user-management-panel"
          aria-labelledby="user-management-tab"
          className="ui-card space-y-5"
        >
          <header className="flex flex-col gap-4 border-b border-slate-200 pb-4">
            <div>
              <h2 className="ui-section-title">User Management</h2>
              <p className="ui-secondary mt-1">Review registered accounts and assign roles.</p>
            </div>

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <label>
                <span className="ui-label">Filter by role</span>
                <select
                  value={userRoleFilter}
                  onChange={(event) => {
                    setUserRoleFilter(event.target.value);
                    setUserPage(0);
                  }}
                  className="ui-control"
                >
                  <option value="all">All roles</option>
                  <option value="driver">Driver</option>
                  <option value="buyer">Buyer</option>
                  <option value="ambulance">Ambulance</option>
                  <option value="authority">Authority</option>
                </select>
              </label>

              <label>
                <span className="ui-label">Search this page</span>
                <span className="relative block">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-500" aria-hidden="true" />
                  <input
                    type="search"
                    placeholder="Name or email"
                    value={userSearchTerm}
                    onChange={(event) => setUserSearchTerm(event.target.value)}
                    className="ui-control pl-10"
                  />
                </span>
              </label>

              <label>
                <span className="ui-label">Rows per page</span>
                <select
                  value={userPageSize}
                  onChange={(event) => {
                    setUserPageSize(Number(event.target.value));
                    setUserPage(0);
                  }}
                  className="ui-control"
                >
                  {[10, 20, 50].map((size) => <option key={size} value={size}>{size}</option>)}
                </select>
              </label>
            </div>
            <p className="ui-secondary">
              Role filtering is server-side; text search matches only the users on the current page.
            </p>
          </header>

          {userError && (
            <div role="alert" className="ui-state ui-state-error flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <span className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
                {userError}
              </span>
              <button type="button" onClick={loadUsersList} disabled={loadingUsers} className="ui-button ui-button-outline shrink-0">
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
                Retry users
              </button>
            </div>
          )}

          {roleChangeSuccess && (
            <div role="status" className="ui-state ui-state-success flex items-start gap-2">
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
              <span>{roleChangeSuccess}</span>
            </div>
          )}

          {loadingUsers ? (
            <div role="status" className="ui-state ui-state-loading flex items-center justify-center gap-3">
              <RotateCcw className="h-5 w-5 animate-spin text-blue-700" aria-hidden="true" />
              <span>Loading user records…</span>
            </div>
          ) : userError ? null : filteredUsers.length === 0 ? (
            <div className="ui-state ui-state-empty space-y-2 py-8">
              <UserCheck className="mx-auto h-8 w-8 text-slate-500" aria-hidden="true" />
              <p className="ui-card-title">{userSearchTerm ? 'No users match this page search.' : 'No users found for this role filter.'}</p>
              <p className="ui-secondary">Try a different search or role filter.</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="ui-table min-w-[760px]">
                <thead>
                  <tr>
                    <th scope="col">User</th>
                    <th scope="col">Role</th>
                    <th scope="col">Account status</th>
                    <th scope="col">Joined</th>
                    <th scope="col">Change role</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredUsers.map((u) => {
                    const isSelf = u.id === currentUser.id;

                    const roleBadgeColor =
                      u.role === 'authority'
                        ? 'bg-blue-50 text-blue-700 border-blue-200'
                        : u.role === 'ambulance'
                        ? 'bg-rose-50 text-rose-700 border-rose-200'
                        : u.role === 'buyer'
                        ? 'bg-purple-50 text-purple-700 border-purple-200'
                        : 'bg-slate-100 text-slate-700 border-slate-200';

                    return (
                      <tr key={u.id} className="hover:bg-slate-50/70 transition-colors">
                        <td>
                          <div className="font-semibold text-slate-900">{u.email}</div>
                          {u.full_name && (
                            <div className="ui-secondary mt-0.5">{u.full_name}</div>
                          )}
                          {isSelf && (
                            <div className="mt-1"><StatusBadge status="Current account" variant="info" /></div>
                          )}
                        </td>

                        <td>
                          <span className={`inline-flex min-h-8 items-center rounded-full border px-3 py-1 text-sm font-semibold ${roleBadgeColor}`}>
                            {u.role}
                          </span>
                        </td>

                        <td>
                          <StatusBadge
                            status={u.is_active ? 'Active' : 'Disabled'}
                            variant={u.is_active ? 'success' : 'neutral'}
                          />
                        </td>

                        <td className="whitespace-nowrap text-slate-600">
                          {new Date(u.created_at).toLocaleDateString()}
                        </td>

                        <td>
                          <select
                            value={u.role}
                            disabled={isSelf}
                            onChange={(event) => {
                              setRoleChangeError(null);
                              setRoleChangeTarget({
                                user: u,
                                newRole: event.target.value as UserRole,
                              });
                            }}
                            className="ui-control min-w-[10rem]"
                            title={isSelf ? 'Authorities cannot change their own role' : 'Choose a new role'}
                            aria-label={`Change role for ${u.email}`}
                          >
                            <option value="driver">Driver</option>
                            <option value="buyer">Buyer</option>
                            <option value="ambulance">Ambulance</option>
                            <option value="authority">Authority</option>
                          </select>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {!loadingUsers && !userError && totalUsers > 0 && (
            <div className="flex flex-col gap-3 border-t border-slate-200 pt-4 sm:flex-row sm:items-center sm:justify-between">
              <p className="ui-secondary">
                {filteredUsers.length} match{filteredUsers.length === 1 ? '' : 'es'} on this page · {totalUsers} users for the selected role
              </p>
              <nav aria-label="User pages" className="flex items-center gap-2">
              <button
                type="button"
                disabled={userPage === 0 || loadingUsers}
                onClick={() => setUserPage((p) => Math.max(0, p - 1))}
                className="ui-button ui-button-outline"
              >
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                Previous
              </button>
              <span className="ui-secondary whitespace-nowrap">Page {userPage + 1} of {userPageCount}</span>
              <button
                type="button"
                disabled={userPage + 1 >= userPageCount || loadingUsers}
                onClick={() => setUserPage((p) => p + 1)}
                className="ui-button ui-button-outline"
              >
                Next
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </button>
              </nav>
            </div>
          )}
        </section>
      )}

      {/* Role Change Confirmation Modal */}
      {roleChangeTarget && (
        <div
          className="ui-modal-backdrop"
          onClick={(event) => {
            if (event.target === event.currentTarget && !updatingUserRole) {
              setRoleChangeTarget(null);
              setRoleChangeError(null);
            }
          }}
        >
          <div
            ref={roleChangeDialogRef}
            className="ui-modal space-y-5"
            role="dialog"
            aria-modal="true"
            aria-labelledby="role-change-title"
            aria-describedby="role-change-description"
            aria-busy={updatingUserRole}
            onKeyDown={handleRoleDialogKeyDown}
          >
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-blue-200 bg-blue-50">
                <ArrowRightLeft className="h-5 w-5 text-blue-600" aria-hidden="true" />
              </div>
              <div>
                <h2 id="role-change-title" className="ui-card-title">Confirm role change</h2>
                <p id="role-change-description" className="ui-secondary">Review the new access level before applying.</p>
              </div>
            </div>

            <div className="ui-state space-y-3">
              <p>
                Change role for <strong className="text-slate-900">{roleChangeTarget.user.email}</strong>?
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-full border border-slate-300 bg-slate-100 px-3 py-1 text-sm font-semibold text-slate-700">
                  {roleChangeTarget.user.role}
                </span>
                <ArrowRightLeft className="h-4 w-4 text-slate-500" aria-hidden="true" />
                <span className="rounded-full border border-blue-200 bg-blue-50 px-3 py-1 text-sm font-semibold text-blue-800">
                  {roleChangeTarget.newRole}
                </span>
              </div>
              {roleChangeTarget.newRole === 'authority' && (
                <div className="ui-state flex items-start gap-2 border-amber-200 bg-amber-50 text-amber-900">
                  <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" aria-hidden="true" />
                  <span>
                    The Authority role grants administrative oversight, hazard resolution, and user role management.
                  </span>
                </div>
              )}
            </div>

            {roleChangeError && (
              <div role="alert" className="ui-state ui-state-error">
                {roleChangeError}
              </div>
            )}

            <div className="flex flex-col-reverse justify-end gap-3 sm:flex-row">
              <button
                ref={roleChangeCancelRef}
                type="button"
                disabled={updatingUserRole}
                onClick={() => {
                  setRoleChangeTarget(null);
                  setRoleChangeError(null);
                }}
                className="ui-button ui-button-outline"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={updatingUserRole}
                onClick={handleConfirmRoleChange}
                className="ui-button ui-button-primary"
              >
                {updatingUserRole ? (
                  <>
                    <RotateCcw className="h-4 w-4 animate-spin" aria-hidden="true" />
                    <span>Applying change…</span>
                  </>
                ) : (
                  <span>Apply role change</span>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default AuthorityDashboardView;
