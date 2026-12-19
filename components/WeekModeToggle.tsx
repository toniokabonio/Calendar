'use client';

/** Mon–Sun or "From yesterday": remembered in a cookie, then the week reloads. */
export function WeekModeToggle({ rolling }: { rolling: boolean }) {
  const pick = (mode: 'calendar' | 'rolling') => (e: React.MouseEvent) => {
    e.preventDefault();
    document.cookie = `sp_weekmode=${mode}; path=/; max-age=${60 * 60 * 24 * 400}; samesite=lax`;
    window.location.assign('/week');
  };
  return (
    <div className="seg week-mode" role="group" aria-label="Week layout">
      <a href="/week" onClick={pick('calendar')} className={rolling ? '' : 'on'} title="Monday to Sunday">
        Mon–Sun
      </a>
      <a href="/week" onClick={pick('rolling')} className={rolling ? 'on' : ''} title="Yesterday first, then today and the next five days">
        From yesterday
      </a>
    </div>
  );
}
