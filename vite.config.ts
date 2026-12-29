/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath, URL } from 'node:url';

export default defineConfig({
  // '/' for the institution's server (default). GitHub Pages builds set VITE_BASE=/khgis-enterprise/
  base: process.env.VITE_BASE ?? '/',

  plugins: [react()],

  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },

  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.{ts,tsx}'],
    css: false,
  },

  server: {
    host: true,
    port: 5173,
    open: true,
    proxy: { '/api': process.env.OURES_API ?? 'http://127.0.0.1:5080' },
  },

  preview: {
    host: true,
    port: 4173,
  },

  optimizeDeps: {
    include: [
      '@turf/turf',
      '@tmcw/togeojson',
      'wellknown',
      'leaflet',
      'react-leaflet',
      'lucide-react',
    ],
  },

  assetsInclude: [
    '**/*.geojson',
    '**/*.json',
    '**/*.kml',
    '**/*.kmz',
    '**/*.gpx',
    '**/*.wkt',
    '**/*.png',
    '**/*.jpg',
    '**/*.jpeg',
    '**/*.svg',
    '**/*.webp',
  ],

  build: {
    target: 'esnext',
    manifest: true,
    sourcemap: false,
    minify: 'esbuild',

    chunkSizeWarningLimit: 1500,

    rollupOptions: {
      output: {
        manualChunks: {
          react: [
            'react',
            'react-dom',
            'react-router-dom',
          ],

          mantine: [
            '@mantine/core',
            '@mantine/hooks',
            '@mantine/dates',
            '@mantine/notifications',
          ],

          leaflet: [
            'leaflet',
            'react-leaflet',
          ],

          gis: [
            '@turf/turf',
            '@tmcw/togeojson',
            'wellknown',
          ],

          charts: [
            'recharts',
            'apexcharts',
            'react-apexcharts',
          ],
        },
      },
    },
  },
});