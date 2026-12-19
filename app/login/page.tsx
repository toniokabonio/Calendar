export const metadata = { title: 'Sign in · Studio Planner' };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  return (
    <main className="login">
      <form method="post" action="/api/login" className="login-card">
        <div className="brand-mark" aria-hidden />
        <h1>Studio Planner</h1>
        <label htmlFor="password">Password</label>
        <input id="password" name="password" type="password" autoFocus autoComplete="current-password" required />
        {error && <p className="login-error">That password didn't match.</p>}
        <button type="submit">Sign in</button>
      </form>
    </main>
  );
}
