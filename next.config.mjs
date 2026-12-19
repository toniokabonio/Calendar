/** @type {import('next').NextConfig} */
const nextConfig = {
  // The Mac version is a self-contained server (see scripts/build-mac.sh).
  ...(process.env.STANDALONE ? { output: 'standalone' } : {}),
  serverExternalPackages: ['node-ical'],
  // Which build this is. Open pages compare it with the server's (via /api/timer)
  // and reload themselves after an update.
  env: { APP_BUILD: process.env.APP_BUILD || String(Date.now()) },
  experimental: {
    // Going back to a tab you just looked at is instant (any change still updates it).
    staleTimes: { dynamic: 60 },
  },
};
export default nextConfig;
