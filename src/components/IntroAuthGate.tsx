import React, { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { AlertCircle, ArrowRight, CheckCircle2, Loader2, LogIn, ShieldCheck } from 'lucide-react';
import type { EtOAuthUser } from '../types/models';
import { ALLOWED_SONGBOOK_EMAILS } from '../firebase/firebaseClients';
import { APP_NAME, APP_SUBTITLE } from '../data/seedData';

interface IntroAuthGateProps {
  user: EtOAuthUser | null;
  isAuthorized: boolean;
  isAuthenticating: boolean;
  authError: string | null;
  onSignIn: () => void;
  onUnlockComplete: () => void;
}

export const IntroAuthGate: React.FC<IntroAuthGateProps> = ({
  user,
  isAuthorized,
  isAuthenticating,
  authError,
  onSignIn,
  onUnlockComplete,
}) => {
  const [exiting, setExiting] = useState(false);

  useEffect(() => {
    if (!isAuthorized || isAuthenticating) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;

    const holdMs = prefersReduced ? 220 : 1250;
    const exitMs = prefersReduced ? 80 : 320;

    const timer = window.setTimeout(() => {
      setExiting(true);
      window.setTimeout(onUnlockComplete, exitMs);
    }, holdMs);

    return () => window.clearTimeout(timer);
  }, [isAuthorized, isAuthenticating, onUnlockComplete]);

  const handleSkipNow = () => {
    if (!isAuthorized || isAuthenticating) return;
    setExiting(true);
    window.setTimeout(onUnlockComplete, 180);
  };

  return (
    <motion.div
      initial={{ opacity: 1 }}
      animate={{ opacity: exiting ? 0 : 1 }}
      transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
      className="fixed inset-0 z-50 bg-[#0b0e14] text-slate-100 flex flex-col items-center justify-center px-6 py-8 select-none overflow-hidden"
    >
      {/* Subtle architectural radial backdrop */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top,rgba(37,99,235,0.12),transparent_58%)]"
      />

      <div className="relative z-10 w-full max-w-md flex flex-col items-center text-center">
        {/* Typographic Hero Intro (text-only per design request) */}
        <motion.div
          initial={{ opacity: 0, y: 18, letterSpacing: '0.32em' }}
          animate={{ opacity: 1, y: 0, letterSpacing: '0.18em' }}
          transition={{ duration: 0.65, ease: [0.16, 1, 0.3, 1] }}
          className="font-display text-6xl sm:text-7xl font-extrabold text-white tracking-[0.18em] pl-[0.18em]"
          style={{ fontFamily: "'Outfit', 'Plus Jakarta Sans', sans-serif" }}
        >
          {APP_NAME}
        </motion.div>

        <motion.div
          initial={{ scaleX: 0, opacity: 0 }}
          animate={{ scaleX: 1, opacity: 1 }}
          transition={{ delay: 0.2, duration: 0.55, ease: [0.16, 1, 0.3, 1] }}
          className="w-24 h-px bg-gradient-to-r from-transparent via-blue-400/75 to-transparent my-4 origin-center"
        />

        <motion.p
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.3, duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
          className="text-sm sm:text-base font-medium tracking-[0.22em] text-slate-300 uppercase pl-[0.22em]"
        >
          {APP_SUBTITLE}
        </motion.p>

        {/* Auth Status / ET OAuth Gate */}
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.45, duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
          className="mt-10 w-full"
        >
          {isAuthenticating ? (
            <div className="rounded-xl bg-[#141922] border border-[#252c38] px-5 py-6 flex flex-col items-center gap-3">
              <Loader2 className="w-5 h-5 text-blue-400 animate-spin" />
              <div className="text-xs font-medium text-slate-200">
                Verifying ET OAuth session...
              </div>
            </div>
          ) : isAuthorized && user ? (
            <div className="rounded-xl bg-[#141922] border border-[#252c38] px-5 py-4 flex items-center justify-between gap-3 text-left">
              <div className="flex items-center gap-3 min-w-0">
                {user.photoURL ? (
                  <img
                    src={user.photoURL}
                    alt={user.displayName}
                    referrerPolicy="no-referrer"
                    className="w-9 h-9 rounded-full object-cover border border-[#2c3442] shrink-0"
                  />
                ) : (
                  <div className="w-9 h-9 rounded-full bg-blue-600/20 border border-blue-500/40 flex items-center justify-center text-xs font-bold text-blue-300 shrink-0">
                    {user.displayName.charAt(0).toUpperCase()}
                  </div>
                )}
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-white truncate">
                    <span className="truncate">Welcome back, {user.displayName}</span>
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  </div>
                  <div className="text-[11px] text-slate-400 truncate">{user.email}</div>
                </div>
              </div>
              <button
                type="button"
                onClick={handleSkipNow}
                className="px-3 py-1.5 rounded-lg bg-[#202734] hover:bg-[#293242] border border-[#323b4c] text-xs font-semibold text-slate-100 flex items-center gap-1 shrink-0 transition-colors"
              >
                <span>Enter</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : (
            <div className="rounded-xl bg-[#141922] border border-[#252c38] p-5 space-y-4 text-left shadow-2xl">
              <div className="flex items-start gap-2.5">
                <ShieldCheck className="w-4 h-4 text-blue-400 shrink-0 mt-0.5" />
                <div>
                  <h2 className="text-sm font-semibold text-white">Sign in to continue</h2>
                  <p className="text-xs text-slate-400 mt-0.5 leading-relaxed">
                    Authenticate once with ET OAuth to open BILY. Your session stays remembered on this device.
                  </p>
                </div>
              </div>

              <div className="rounded-lg bg-[#0d1118] border border-[#202632] px-3 py-2 text-[11px] text-slate-400">
                <span className="text-slate-300 font-medium">Authorized accounts: </span>
                <span className="font-mono-tabular">{ALLOWED_SONGBOOK_EMAILS.join(' · ')}</span>
              </div>

              {authError && (
                <div className="rounded-lg bg-red-950/40 border border-red-900/60 px-3 py-2.5 flex items-start gap-2 text-xs text-red-300">
                  <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                  <span>{authError}</span>
                </div>
              )}

              <button
                type="button"
                onClick={onSignIn}
                className="w-full py-2.5 px-4 rounded-lg bg-blue-600 hover:bg-blue-500 text-xs font-semibold text-white flex items-center justify-center gap-2 transition-colors shadow-lg shadow-blue-950/40 cursor-pointer"
              >
                <LogIn className="w-4 h-4" />
                <span>Sign in with ET OAuth</span>
              </button>
            </div>
          )}
        </motion.div>
      </div>
    </motion.div>
  );
};
