/** @type {import('next').NextConfig} */
const nextConfig = {
  serverExternalPackages: ['node-ical'],
  experimental: {
    // Going back to a tab you just looked at is instant (any change still updates it).
    staleTimes: { dynamic: 60 },
  },
};
export default nextConfig;
