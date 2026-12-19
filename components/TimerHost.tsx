'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { planLogAction } from '@/app/actions';

/**
 * The hour timer. It shows in the app's top-right corner and, on request, in a
 * small always-on-top window (picture in picture) that you can park in the
 * top-right corner of your screen. It survives page changes and reloads.
 *
 * The server holds the running timer so the Mac menu bar can show it (and stop
 * it); this browser keeps a copy for instant display and checks in regularly.
 */

interface Timer {
  label: string;
  startedAt: number;
  endsAt: number;
  /** Hourly builder blocks the hour was for, to log when it's done */
  planIds: string[];
  ended?: boolean;
}

const KEY = 'sp_timer';

type Saved = Omit<Timer, 'ended'>;
const saveRemote = (t: Saved | null) =>
  fetch('/api/timer', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ timer: t }) });
type Remote = { timer: Saved | null; refresh?: boolean; build?: string };
const loadRemote = async (): Promise<Remote | undefined> => {
  const res = await fetch('/api/timer', { cache: 'no-store' });
  if (!res.ok) return undefined;
  return (await res.json()) as Remote;
};

/**
 * After an update the server runs a newer build than the one that drew this
 * page. Reload to get it, but not while you're typing or have a box open (the
 * next check, or coming back to the page, tries again). Only once per new
 * build, so a page can never keep reloading.
 */
const reloadIfUpdated = (mine?: string, server?: string) => {
  if (!mine || !server || server === mine) return false;
  const el = document.activeElement as HTMLElement | null;
  const typing = !!el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName));
  const boxOpen = !!document.querySelector('dialog[open], [role="dialog"]');
  if (document.visibilityState === 'visible' && (typing || boxOpen)) return false;
  try {
    if (sessionStorage.getItem('sp_reloaded_for') === server) return false;
    sessionStorage.setItem('sp_reloaded_for', server);
  } catch {
    return false;
  }
  window.location.reload();
  return true;
};

const HOUR_MS = 60 * 60 * 1000;

const fmt = (ms: number) => {
  const s = Math.ceil(ms / 1000);
  const m = Math.floor(s / 60);
  return `${String(m).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
};

function load(): Timer | null {
  try {
    const t = JSON.parse(localStorage.getItem(KEY) || 'null') as Timer | null;
    return t && typeof t.endsAt === 'number' ? t : null;
  } catch {
    return null;
  }
}
function save(t: Timer | null) {
  if (t) localStorage.setItem(KEY, JSON.stringify(t));
  else localStorage.removeItem(KEY);
}

// The floating window's look (it's a separate document, so it carries its own styles).
const PIP_CSS = `
  html,body{margin:0;height:100%;background:#1f2430;color:#fff;font-family:-apple-system,BlinkMacSystemFont,'SF Pro Text',sans-serif;-webkit-font-smoothing:antialiased}
  .w{display:flex;flex-direction:column;justify-content:center;gap:4px;height:100%;padding:10px 14px;box-sizing:border-box}
  .t{font-size:34px;font-weight:700;letter-spacing:-.02em;font-variant-numeric:tabular-nums;line-height:1}
  .l{font-size:12px;opacity:.75;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .bar{height:4px;border-radius:2px;background:rgba(255,255,255,.15);overflow:hidden;margin-top:4px}
  .bar i{display:block;height:100%;background:#e5484d}
  .row{display:flex;gap:6px;margin-top:6px}
  button{font:600 11px -apple-system,sans-serif;border:0;border-radius:6px;padding:4px 9px;background:rgba(255,255,255,.14);color:#fff;cursor:pointer}
  button:hover{background:rgba(255,255,255,.24)}
  .done .t{color:#ff8a8e}
`;

export function TimerHost({ build }: { build?: string }) {
  const router = useRouter();
  const [timer, setTimer] = useState<Timer | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [floating, setFloating] = useState(false);
  const [logState, setLogState] = useState<'idle' | 'saving' | 'done'>('idle');
  const timerRef = useRef<Timer | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const pipRef = useRef<Window | null>(null);
  const audioRef = useRef<AudioContext | null>(null);
  const baseTitle = useRef<string>('');

  const closeFloatRef = useRef<() => void>(() => {});
  /** Counts local changes, so a server answer that predates one is ignored. */
  const rev = useRef(0);
  const saving = useRef<Promise<unknown>>(Promise.resolve());

  /** Show a timer here (and in other tabs) without telling the server. */
  const apply = useCallback((t: Timer | null) => {
    if (!t && timerRef.current) closeFloatRef.current();
    timerRef.current = t;
    setTimer(t);
    save(t);
  }, []);

  /** A change made here: show it at once, then save it for the menu bar. */
  const update = useCallback(
    (t: Timer | null) => {
      rev.current++;
      apply(t);
      const body = t && { label: t.label, startedAt: t.startedAt, endsAt: t.endsAt, planIds: t.planIds };
      saving.current = saving.current.then(() => saveRemote(body)).catch(() => {});
    },
    [apply],
  );

  /** Ask the server for the timer (it may have been stopped from the menu bar). */
  const pull = useCallback(async () => {
    await saving.current;
    const at = rev.current;
    const remote = await loadRemote().catch(() => undefined);
    if (reloadIfUpdated(build, remote?.build)) return;
    if (remote?.refresh) router.refresh();
    if (remote === undefined || at !== rev.current) return;
    const s = remote.timer;
    const cur = timerRef.current;
    if (!s) {
      if (cur) apply(null);
      return;
    }
    const same = !!cur && cur.startedAt === s.startedAt && cur.endsAt === s.endsAt && cur.label === s.label;
    if (same) return;
    const sameHour = !!cur && cur.startedAt === s.startedAt && cur.endsAt === s.endsAt;
    apply({ ...s, ended: sameHour ? cur!.ended : s.endsAt <= Date.now() });
  }, [apply, router, build]);

  // Pick up a running timer after a reload, and from other tabs.
  useEffect(() => {
    timerRef.current = load();
    setTimer(timerRef.current);
    const onStorage = (e: StorageEvent) => e.key === KEY && ((timerRef.current = load()), setTimer(timerRef.current));
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  // Check in with the server: now, when you come back to the page, and every
  // 15 seconds while a timer runs (30 when none does, a minute in the background).
  useEffect(() => {
    let stopped = false;
    let handle: ReturnType<typeof setTimeout>;
    const loop = async () => {
      await pull();
      if (stopped) return;
      const visible = document.visibilityState === 'visible';
      handle = setTimeout(loop, !visible ? 60_000 : timerRef.current ? 15_000 : 30_000);
    };
    loop();
    const onBack = () => document.visibilityState === 'visible' && pull();
    window.addEventListener('focus', onBack);
    document.addEventListener('visibilitychange', onBack);
    return () => {
      stopped = true;
      clearTimeout(handle);
      window.removeEventListener('focus', onBack);
      document.removeEventListener('visibilitychange', onBack);
    };
  }, [pull]);

  // A worker keeps ticking even when this tab is in the background
  // (the browser slows ordinary timers in hidden tabs to once a minute).
  useEffect(() => {
    const src = 'setInterval(() => postMessage(0), 500)';
    const url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
    const worker = new Worker(url);
    worker.onmessage = () => setNow(Date.now());
    return () => {
      worker.terminate();
      URL.revokeObjectURL(url);
    };
  }, []);

  // The canvas → video pair used for the floating window where the browser
  // doesn't support an HTML one (Safari). Prepared up front so it opens instantly.
  useEffect(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 480;
    canvas.height = 180;
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.className = 'timer-video';
    const stream = (canvas as HTMLCanvasElement & { captureStream(fps?: number): MediaStream }).captureStream?.(4);
    if (stream) video.srcObject = stream;
    document.body.appendChild(video);
    canvasRef.current = canvas;
    videoRef.current = video;
    const onLeave = () => setFloating(!!pipRef.current);
    video.addEventListener('leavepictureinpicture', onLeave);
    drawCanvas(canvas, null, Date.now());
    video.play().catch(() => {});
    return () => {
      video.removeEventListener('leavepictureinpicture', onLeave);
      video.remove();
    };
  }, []);

  const remaining = timer ? Math.max(0, timer.endsAt - now) : 0;
  const isDone = !!timer && remaining === 0;

  // Every tick: the tab title, the floating window and the end-of-hour alert.
  useEffect(() => {
    if (!timer) {
      if (baseTitle.current) document.title = baseTitle.current;
      baseTitle.current = '';
      return;
    }
    if (!document.title.startsWith('⏱') && !document.title.startsWith('✓')) baseTitle.current = document.title;
    document.title = isDone ? `✓ Hour's up · ${timer.label}` : `⏱ ${fmt(remaining)} · ${timer.label}`;
    if (canvasRef.current) drawCanvas(canvasRef.current, timer, now);
    if (pipRef.current) renderPip(pipRef.current, timer, now);
    if (isDone && !timer.ended) {
      apply({ ...timer, ended: true });
      chime(audioRef.current);
      if ('Notification' in window && Notification.permission === 'granted') {
        new Notification("Hour's up", { body: timer.label, icon: '/icon.svg' });
      }
    }
  }, [now, timer, remaining, isDone, apply]);

  const closeFloat = useCallback(() => {
    pipRef.current?.close();
    pipRef.current = null;
    if (document.pictureInPictureElement) document.exitPictureInPicture().catch(() => {});
    setFloating(false);
  }, []);
  closeFloatRef.current = closeFloat;

  const stop = useCallback(() => {
    update(null);
    setLogState('idle');
    closeFloat();
  }, [update, closeFloat]);

  const addFive = useCallback(() => {
    const t = timerRef.current;
    if (!t) return;
    const base = Math.max(Date.now(), t.endsAt);
    update({ ...t, endsAt: base + 5 * 60 * 1000, ended: false });
  }, [update]);

  const openFloat = useCallback(async () => {
    const t = timerRef.current;
    try {
      if ('documentPictureInPicture' in window) {
        // Chrome, Edge, Arc: a small always-on-top window with buttons.
        const w = pipRef.current ?? (await window.documentPictureInPicture.requestWindow({ width: 260, height: 124 }));
        if (!pipRef.current) {
          const style = w.document.createElement('style');
          style.textContent = PIP_CSS;
          w.document.head.appendChild(style);
          w.document.title = 'Timer';
          w.document.body.innerHTML =
            '<div class="w"><div class="t"></div><div class="l"></div><div class="bar"><i></i></div><div class="row"><button data-a="five">+5 min</button><button data-a="stop">Stop</button></div></div>';
          w.document.body.addEventListener('click', (e) => {
            const a = (e.target as HTMLElement).closest('button')?.dataset.a;
            if (a === 'five') addFive();
            if (a === 'stop') stop();
          });
          w.addEventListener('pagehide', () => {
            pipRef.current = null;
            setFloating(false);
          });
          pipRef.current = w;
        }
        if (t) renderPip(w, t, Date.now());
        setFloating(true);
        return;
      }
      // Safari: the timer drawn into a video, shown picture-in-picture.
      const video = videoRef.current;
      if (video && document.pictureInPictureEnabled) {
        if (canvasRef.current) drawCanvas(canvasRef.current, t, Date.now());
        await video.play().catch(() => {});
        await video.requestPictureInPicture();
        setFloating(true);
      }
    } catch {
      setFloating(false);
    }
  }, [addFive, stop]);

  const start = useCallback(
    (label: string, planIds: string[]) => {
      const at = Date.now();
      update({ label, planIds, startedAt: at, endsAt: at + HOUR_MS });
      setLogState('idle');
      // Sound and notifications need a click to be allowed; this is that click.
      try {
        audioRef.current ??= new AudioContext();
        audioRef.current.resume().catch(() => {});
      } catch {
        /* no sound */
      }
      if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission().catch(() => {});
      openFloat();
    },
    [update, openFloat],
  );

  // "Start timer" buttons in the Hourly builder.
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const b = (e.target as Element).closest('[data-timer-start]') as HTMLElement | null;
      if (!b) return;
      e.preventDefault();
      e.stopPropagation();
      start(b.dataset.timerLabel || 'Focus hour', (b.dataset.timerPlans || '').split(',').filter(Boolean));
    };
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, [start]);

  const logHour = async () => {
    if (!timer) return;
    setLogState('saving');
    for (const id of timer.planIds) await planLogAction(id, true);
    setLogState('done');
  };

  if (!timer) return null;
  const pct = Math.min(100, ((now - timer.startedAt) / (timer.endsAt - timer.startedAt)) * 100);
  return (
    <div className={`timer-pill ${isDone ? 'done' : ''}`} role="timer" aria-live="off">
      <div className="timer-main">
        <span className="timer-time">{isDone ? "Hour's up" : fmt(remaining)}</span>
        <span className="timer-label" title={timer.label}>{timer.label}</span>
      </div>
      <span className="timer-bar"><i style={{ width: `${pct}%` }} /></span>
      <div className="timer-actions">
        {isDone && timer.planIds.length > 0 && (
          <button className="timer-log" onClick={logHour} disabled={logState !== 'idle'}>
            {logState === 'done' ? '✓ Logged' : logState === 'saving' ? 'Logging…' : '✓ Log worked hour'}
          </button>
        )}
        {!floating && (
          <button onClick={openFloat} title="Open the timer in a small window that floats over everything">
            ⧉ Float
          </button>
        )}
        <button onClick={addFive}>+5</button>
        <button onClick={stop}>{isDone ? 'Dismiss' : 'Stop'}</button>
      </div>
    </div>
  );
}

function renderPip(w: Window, t: Timer, now: number) {
  const d = w.document;
  const left = Math.max(0, t.endsAt - now);
  const tEl = d.querySelector('.t');
  if (!tEl) return;
  tEl.textContent = left === 0 ? "Hour's up" : fmt(left);
  d.querySelector('.l')!.textContent = t.label;
  (d.querySelector('.bar i') as HTMLElement).style.width = `${Math.min(100, ((now - t.startedAt) / (t.endsAt - t.startedAt)) * 100)}%`;
  d.body.classList.toggle('done', left === 0);
  w.document.title = left === 0 ? "Hour's up" : fmt(left);
}

function drawCanvas(c: HTMLCanvasElement, t: Timer | null, now: number) {
  const g = c.getContext('2d');
  if (!g) return;
  g.fillStyle = '#1f2430';
  g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = '#ffffff';
  g.textBaseline = 'alphabetic';
  if (!t) {
    g.font = '600 28px -apple-system, sans-serif';
    g.fillText('No timer running', 28, 100);
    return;
  }
  const left = Math.max(0, t.endsAt - now);
  g.fillStyle = left === 0 ? '#ff8a8e' : '#ffffff';
  g.font = '700 84px -apple-system, BlinkMacSystemFont, sans-serif';
  g.fillText(left === 0 ? "Time's up" : fmt(left), 28, 100);
  g.fillStyle = 'rgba(255,255,255,.75)';
  g.font = '500 24px -apple-system, sans-serif';
  const label = t.label.length > 34 ? `${t.label.slice(0, 33)}…` : t.label;
  g.fillText(label, 30, 140);
  g.fillStyle = 'rgba(255,255,255,.15)';
  g.fillRect(30, 158, c.width - 60, 6);
  g.fillStyle = '#e5484d';
  g.fillRect(30, 158, (c.width - 60) * Math.min(1, (now - t.startedAt) / (t.endsAt - t.startedAt)), 6);
}

function chime(ctx: AudioContext | null) {
  if (!ctx) return;
  [0, 0.35, 0.7].forEach((delay) => {
    const o = ctx.createOscillator();
    const gain = ctx.createGain();
    o.frequency.value = 880;
    gain.gain.setValueAtTime(0.0001, ctx.currentTime + delay);
    gain.gain.exponentialRampToValueAtTime(0.25, ctx.currentTime + delay + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + delay + 0.3);
    o.connect(gain).connect(ctx.destination);
    o.start(ctx.currentTime + delay);
    o.stop(ctx.currentTime + delay + 0.32);
  });
}
