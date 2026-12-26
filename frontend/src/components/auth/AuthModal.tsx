import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, Lock, Mail, Shield, User as UserIcon, X } from 'lucide-react';
import { UserProfile, UserRole } from '../../types';
import { getApiErrorMessage, loginUser, registerUser } from '../../services/api';

interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  onAuthSuccess: (user: UserProfile) => void;
}

export const AuthModal: React.FC<AuthModalProps> = ({ isOpen, onClose, onAuthSuccess }) => {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [role, setRole] = useState<UserRole>('driver');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<{ email?: string; password?: string }>({});
  const dialogRef = useRef<HTMLDivElement>(null);
  const emailInputRef = useRef<HTMLInputElement>(null);
  const passwordInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isOpen) return;

    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    requestAnimationFrame(() => emailInputRef.current?.focus());

    return () => {
      document.body.style.overflow = previousOverflow;
      previousFocus?.focus();
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const clearFieldError = (field: 'email' | 'password') => {
    setFieldErrors((current) => ({ ...current, [field]: undefined }));
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (loading) return;

    setErrorMsg(null);
    const nextFieldErrors: { email?: string; password?: string } = {};
    const normalizedEmail = email.trim();
    if (!normalizedEmail) {
      nextFieldErrors.email = 'Enter your email address.';
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      nextFieldErrors.email = 'Enter a valid email address.';
    }
    if (!password) {
      nextFieldErrors.password = 'Enter your password.';
    } else if (new TextEncoder().encode(password).length > 72) {
      nextFieldErrors.password = 'Password must fit within 72 UTF-8 bytes. Some characters use multiple bytes.';
    } else if (Array.from(password).length < 8) {
      nextFieldErrors.password = 'Password must be at least 8 characters.';
    }
    setFieldErrors(nextFieldErrors);
    if (Object.keys(nextFieldErrors).length > 0) {
      requestAnimationFrame(() => {
        if (nextFieldErrors.email) emailInputRef.current?.focus();
        else passwordInputRef.current?.focus();
      });
      return;
    }

    setLoading(true);
    try {
      const response = mode === 'login'
        ? await loginUser({ email: normalizedEmail, password })
        : await registerUser({
            email: normalizedEmail,
            password,
            full_name: fullName.trim() || undefined,
            role,
          });
      onAuthSuccess(response.user);
      onClose();
    } catch (error) {
      setErrorMsg(getApiErrorMessage(error));
    } finally {
      setLoading(false);
    }
  };

  const handleDialogKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      if (!loading) onClose();
      return;
    }
    if (event.key !== 'Tab' || !dialogRef.current) return;

    const focusableElements = dialogRef.current.querySelectorAll<HTMLElement>(
      'button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
    );
    if (focusableElements.length === 0) return;
    const first = focusableElements[0];
    const last = focusableElements[focusableElements.length - 1];

    if (event.shiftKey && (document.activeElement === first || !dialogRef.current.contains(document.activeElement))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (document.activeElement === last || !dialogRef.current.contains(document.activeElement))) {
      event.preventDefault();
      first.focus();
    }
  };

  const switchMode = (nextMode: 'login' | 'register') => {
    if (loading) return;
    setMode(nextMode);
    setErrorMsg(null);
    setFieldErrors({});
  };

  return (
    <div
      className="ui-modal-backdrop"
      onClick={(event) => {
        if (event.target === event.currentTarget && !loading) onClose();
      }}
    >
      <div
        ref={dialogRef}
        className="ui-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="auth-dialog-title"
        aria-describedby="auth-dialog-description"
        aria-busy={loading}
        onKeyDown={handleDialogKeyDown}
      >
        <header className="mb-5 flex items-start justify-between gap-4">
          <div>
            <div className="mb-2 flex items-center gap-2 text-blue-700">
              <Shield aria-hidden="true" className="h-5 w-5" />
              <span className="text-sm font-semibold">Road Safety System</span>
            </div>
            <h2 id="auth-dialog-title" className="text-2xl font-bold text-slate-900">
              {mode === 'login' ? 'Sign in' : 'Create an account'}
            </h2>
            <p id="auth-dialog-description" className="mt-1 text-sm text-slate-600">
              {mode === 'login'
                ? 'Sign in to access your account and reports.'
                : 'Register as a citizen driver or vehicle buyer.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={loading}
            aria-label="Close sign-in dialog"
            className="ui-button ui-button-ghost ui-button-icon shrink-0"
          >
            <X aria-hidden="true" className="h-5 w-5" />
          </button>
        </header>

        <div className="mb-5 grid grid-cols-2 rounded-xl border border-slate-200 bg-slate-50 p-1">
          <button
            type="button"
            onClick={() => switchMode('login')}
            aria-pressed={mode === 'login'}
            disabled={loading}
            className={`min-h-11 rounded-lg px-3 text-sm font-semibold transition-colors ${
              mode === 'login' ? 'bg-white text-blue-700 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Sign in
          </button>
          <button
            type="button"
            onClick={() => switchMode('register')}
            aria-pressed={mode === 'register'}
            disabled={loading}
            className={`min-h-11 rounded-lg px-3 text-sm font-semibold transition-colors ${
              mode === 'register' ? 'bg-white text-blue-700 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Register
          </button>
        </div>

        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          {errorMsg ? (
            <div role="alert" className="ui-state ui-state-error flex items-start gap-2">
              <AlertCircle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          ) : null}

          {mode === 'register' ? (
            <div>
              <label htmlFor="auth-full-name" className="ui-label">Full name <span className="font-normal text-slate-500">(optional)</span></label>
              <div className="relative">
                <UserIcon aria-hidden="true" className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  id="auth-full-name"
                  type="text"
                  autoComplete="name"
                  value={fullName}
                  onChange={(event) => setFullName(event.target.value)}
                  placeholder="Your name"
                  disabled={loading}
                  className="ui-control pl-10"
                />
              </div>
            </div>
          ) : null}

          <div>
            <label htmlFor="auth-email" className="ui-label">
              Email address <span className="text-rose-600" aria-hidden="true">*</span>
            </label>
            <div className="relative">
              <Mail aria-hidden="true" className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                ref={emailInputRef}
                id="auth-email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(event) => {
                  setEmail(event.target.value);
                  clearFieldError('email');
                }}
                placeholder="name@example.com"
                required
                disabled={loading}
                aria-invalid={Boolean(fieldErrors.email)}
                aria-describedby={fieldErrors.email ? 'auth-email-error' : undefined}
                className="ui-control pl-10"
              />
            </div>
            {fieldErrors.email ? <p id="auth-email-error" className="mt-1 text-sm text-rose-700">{fieldErrors.email}</p> : null}
          </div>

          <div>
            <label htmlFor="auth-password" className="ui-label">
              Password <span className="text-rose-600" aria-hidden="true">*</span>
              <span className="ml-1 font-normal text-slate-500">(at least 8 characters)</span>
            </label>
            <div className="relative">
              <Lock aria-hidden="true" className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                ref={passwordInputRef}
                id="auth-password"
                type="password"
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                value={password}
                onChange={(event) => {
                  setPassword(event.target.value);
                  clearFieldError('password');
                }}
                placeholder="Enter your password"
                required
                minLength={8}
                disabled={loading}
                aria-invalid={Boolean(fieldErrors.password)}
                aria-describedby={fieldErrors.password ? 'auth-password-error' : undefined}
                className="ui-control pl-10"
              />
            </div>
            {fieldErrors.password ? <p id="auth-password-error" className="mt-1 text-sm text-rose-700">{fieldErrors.password}</p> : null}
          </div>

          {mode === 'register' ? (
            <div>
              <label htmlFor="auth-role" className="ui-label">
                Account type <span className="text-rose-600" aria-hidden="true">*</span>
              </label>
              <select
                id="auth-role"
                value={role}
                onChange={(event) => setRole(event.target.value === 'buyer' ? 'buyer' : 'driver')}
                disabled={loading}
                className="ui-control"
              >
                <option value="driver">Citizen Driver</option>
                <option value="buyer">Vehicle Buyer</option>
              </select>
              <p className="mt-2 text-sm leading-5 text-slate-600">
                Authority and ambulance accounts require administrator provisioning.
              </p>
            </div>
          ) : null}

          <button type="submit" disabled={loading} className="ui-button ui-button-primary w-full">
            {loading ? (
              <>
                <span aria-hidden="true" className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" />
                <span>{mode === 'login' ? 'Signing in…' : 'Creating account…'}</span>
              </>
            ) : mode === 'login' ? 'Sign in' : 'Create account'}
          </button>
        </form>
      </div>
    </div>
  );
};
