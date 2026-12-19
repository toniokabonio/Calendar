/** @type {import('next').NextConfig} */
const nextConfig = {
  // The Mac version is a self-contained server (see scripts/build-mac.sh).
  ...(process.env.STANDALONE ? { output: 'standalone' } : {}),
  serverExternalPackages: ['node-ical'],
  experimental: {
    // Going back to a tab you just looked at is instant (any change still updates it).
    staleTimes: { dynamic: 60 },
  },
};
export default nextConfig;
