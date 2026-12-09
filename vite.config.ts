import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

/**
 * 现代 Android WebView / iOS Safari / 鸿蒙 ArkWeb 均原生支持 woff2，
 * 剔除 katex.min.css 里冗余的 .woff / .ttf 字体回退，节省 ~2MB OTA 热更新体积。
 */
function katexWoff2Only(): Plugin {
  return {
    name: 'katex-woff2-only',
    enforce: 'pre',
    transform(code, id) {
      if (!id.replace(/\\/g, '/').endsWith('/katex/dist/katex.min.css')) return null;
      const cleaned = code
        .replace(/,url\(fonts\/[^)]+\.woff\) format\("woff"\)/g, '')
        .replace(/,url\(fonts\/[^)]+\.ttf\) format\("truetype"\)/g, '');
      return { code: cleaned, map: null };
    },
  };
}

export default defineConfig({
  plugins: [katexWoff2Only(), react(), tailwindcss()],
  base: './',
  build: {
    outDir: 'dist',
    sourcemap: false,
  },
});
