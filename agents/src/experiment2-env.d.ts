// The export code (experiment2/scripts) imports types from the site, which reach browser and
// React files. Nothing from them runs here, but the typecheck reads them, hence "jsx" and "DOM" in
// tsconfig.json and this global, which experiment2's Vite build defines.
declare const __APP_VERSION__: string
