import { VitePWA } from "vite-plugin-pwa";
export default {
  // The custom domain serves the site from the origin root.
  base: "/",
  plugins: [
    VitePWA({
      registerType: "autoUpdate",
      injectRegister: false,
      manifest: {
        name: "HexWay",
        short_name: "HexWay",
        theme_color: "#109965",
        background_color: "#edf6ec",
        display: "standalone",
        icons: [{ src: "/mark.svg", sizes: "any", type: "image/svg+xml" }],
      },
      workbox: {
        globPatterns: ["**/*.{js,css,html,svg,woff2}"],
        cleanupOutdatedCaches: true,
        skipWaiting: true,
        clientsClaim: true,
      },
    }),
  ],
};
