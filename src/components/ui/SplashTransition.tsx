'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { CraftedCredit } from './CraftedCredit';
import styles from './SplashTransition.module.css';

interface SplashTransitionProps {
  appName?: string;
  subtitle?: string;
  initials?: string;
  creditName?: string;
}

function isPopupWindow(): boolean {
  if (typeof window === 'undefined') return false;
  return new URLSearchParams(window.location.search).get('popup') === 'true';
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function isFastTransitionEnabled(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem('poinkita_fast_transition') === 'true';
  } catch {
    return false;
  }
}

export const SplashTransition: React.FC<SplashTransitionProps> = ({
  appName = 'Poinkita',
  subtitle = 'Sistem Poin & Presensi Wajah',
  initials = 'P',
  creditName = 'NIAL',
}) => {
  const pathname = usePathname();

  // Start visible on initial render (mode-reload) so there is zero flash before hydration
  const [visible, setVisible] = useState(true);
  const [mode, setMode] = useState<'reload' | 'route'>('reload');
  const [exiting, setExiting] = useState(false);
  const [runKey, setRunKey] = useState(0);

  const prevPathnameRef = useRef<string>(pathname);
  const timersRef = useRef<number[]>([]);

  const clearTimers = useCallback(() => {
    timersRef.current.forEach((id) => window.clearTimeout(id));
    timersRef.current = [];
  }, []);

  const scheduleTimer = useCallback((fn: () => void, delayMs: number) => {
    const id = window.setTimeout(fn, delayMs);
    timersRef.current.push(id);
    return id;
  }, []);

  const handleDismiss = useCallback(() => {
    clearTimers();
    setExiting(true);
    const fadeOutMs = prefersReducedMotion() ? 90 : 160;
    scheduleTimer(() => {
      setVisible(false);
    }, fadeOutMs);
  }, [clearTimers, scheduleTimer]);

  // Initial mount / reload splash (mode-reload)
  useEffect(() => {
    clearTimers();

    if (isPopupWindow()) {
      scheduleTimer(() => {
        setVisible(false);
      }, 0);
      return clearTimers;
    }

    const reduced = prefersReducedMotion();
    const holdMs = reduced ? 140 : 950;
    const fadeMs = reduced ? 140 : 320;

    scheduleTimer(() => {
      setExiting(true);
    }, holdMs);

    scheduleTimer(() => {
      setVisible(false);
    }, holdMs + fadeMs);

    return clearTimers;
  }, [clearTimers, scheduleTimer]);

  // Client-side route transition splash (mode-route)
  useEffect(() => {
    if (prevPathnameRef.current === pathname) return;
    prevPathnameRef.current = pathname;

    clearTimers();

    if (isPopupWindow() || isFastTransitionEnabled()) {
      scheduleTimer(() => {
        setVisible(false);
      }, 0);
      return clearTimers;
    }

    const reduced = prefersReducedMotion();
    const holdMs = reduced ? 140 : 380;
    const fadeMs = reduced ? 140 : 240;

    scheduleTimer(() => {
      setMode('route');
      setExiting(false);
      setRunKey((k) => k + 1);
      setVisible(true);
    }, 0);

    scheduleTimer(() => {
      setExiting(true);
    }, holdMs);

    scheduleTimer(() => {
      setVisible(false);
    }, holdMs + fadeMs);

    return clearTimers;
  }, [pathname, clearTimers, scheduleTimer]);

  useEffect(() => {
    if (!visible) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        handleDismiss();
      } else if (e.key === 'Tab') {
        const skipEl = document.getElementById('poinkita-splash-skip');
        if (skipEl) {
          e.preventDefault();
          skipEl.focus();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [visible, handleDismiss]);

  if (!visible) return null;

  const isRoute = mode === 'route';

  return (
    <div
      onClick={handleDismiss}
      className={[
        styles.overlay,
        isRoute ? styles.overlayRoute : styles.overlayReload,
        exiting ? styles.overlayExiting : '',
        'no-print',
      ]
        .filter(Boolean)
        .join(' ')}
    >
      <div role="status" aria-live="polite" className={styles.srOnly}>
        Memuat {appName}
      </div>

      <div className={[styles.ambientGlow, isRoute ? styles.routeGlow : ''].filter(Boolean).join(' ')} />

      <div className={[styles.content, isRoute ? styles.contentRoute : ''].filter(Boolean).join(' ')}>
        <div className={styles.emblemStage}>
          <span className={styles.haloRing} aria-hidden="true" />
          <span className={styles.haloRingSecondary} aria-hidden="true" />
          <div className={styles.emblem}>
            <span className={styles.emblemInitial}>{initials}</span>
          </div>
        </div>

        <div className={styles.titleGroup}>
          <span className={styles.appName}>{appName}</span>
          {!isRoute && <span className={styles.subtitle}>{subtitle}</span>}
        </div>

        <div className={styles.progressTrack} aria-hidden="true">
          <div
            key={runKey}
            className={[
              styles.progressFill,
              isRoute ? styles.progressFillRoute : styles.progressFillReload,
            ].join(' ')}
          />
        </div>

        <div className={styles.creditWrap}>
          <CraftedCredit name={creditName} compact={isRoute} />
        </div>

        <button
          id="poinkita-splash-skip"
          type="button"
          className={isRoute ? styles.srOnly : styles.hintBtn}
          onClick={(e) => {
            e.stopPropagation();
            handleDismiss();
          }}
        >
          Ketuk di mana saja untuk melewati
        </button>
      </div>
    </div>
  );
};
