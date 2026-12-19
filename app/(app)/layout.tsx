import { TimerHost } from '@/components/TimerHost';

/** Pages behind the password. The hour timer lives here so it survives page changes. */
export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      {children}
      {/* The build that rendered this page: it reloads itself once the server runs a newer one. */}
      <TimerHost build={process.env.APP_BUILD} />
    </>
  );
}
