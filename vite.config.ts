import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";

const root = fileURLToPath(new URL(".", import.meta.url));

const shortRoutes: Record<string, string> = {
  "/01": "/parts/liquid-glass/",
  "/02": "/parts/liquid-glass-water/",
  "/03": "/parts/frosted-folder/",
  "/04": "/parts/liquid-glass-wave/",
  "/05": "/parts/zero-g-blob/",
  "/06": "/parts/bubble-edge/",
};

function shortNumberRoutes(): Plugin {
  const redirect = (
    req: { url?: string },
    res: { statusCode: number; setHeader: (name: string, value: string) => void; end: () => void },
    next: () => void,
  ): void => {
    const raw = req.url ?? "";
    const q = raw.indexOf("?");
    const path = (q === -1 ? raw : raw.slice(0, q)).replace(/\/+$/, "") || "/";
    const dest = shortRoutes[path];
    if (!dest) {
      next();
      return;
    }
    const search = q === -1 ? "" : raw.slice(q);
    res.statusCode = 302;
    res.setHeader("Location", dest + search);
    res.end();
  };

  return {
    name: "short-number-routes",
    configureServer(server) {
      server.middlewares.use(redirect);
    },
    configurePreviewServer(server) {
      server.middlewares.use(redirect);
    },
  };
}

export default defineConfig({
  base: "/",
  appType: "mpa",
  plugins: [shortNumberRoutes()],
  build: {
    target: "es2022",
    assetsInlineLimit: 0,
    rollupOptions: {
      input: {
        main: `${root}index.html`,
        liquidGlass: `${root}parts/liquid-glass/index.html`,
        liquidGlassWater: `${root}parts/liquid-glass-water/index.html`,
        frostedFolder: `${root}parts/frosted-folder/index.html`,
        liquidGlassWave: `${root}parts/liquid-glass-wave/index.html`,
        zeroGBlob: `${root}parts/zero-g-blob/index.html`,
        bubbleEdge: `${root}parts/bubble-edge/index.html`,
      },
    },
  },
});
