import vinext from "vinext";
import { defineConfig } from "vite";

// Only group shared browser modules. Do not move private screens into
// the sign-in entry or change vinext's framework, SSR or RSC chunks.
const sharedClientGroups = [
  // Rolldown assigns common dependencies to the first high-priority match.
  // Reserve React and the preload helper before any feature can absorb them.
  ['framework', /[\\/]node_modules[\\/](?:react|react-dom|scheduler)[\\/]/],
  ['tm-preload', /vite[\\/]preload-helper/],
  ['tm-icons', /[\\/]lucide-react[\\/]dist[\\/]esm[\\/](?:icons[\\/](?:arrow-right|book-open|building-2|calendar-clock|calendar-days|check|chevron-down|chevron-right|clipboard-check|clock-3|external-link|file-text|log-out|rotate-ccw-clock|search|sliders-horizontal|users-round|users|wallet-cards|x)|createLucideIcon|Icon)\.m?js$/],
  ['tm-core', /[\\/]lib[\\/](?:i18n|brand|diagnostics-client|action-feedback|private-read-lifecycle|private-read-flight|ticklearn-navigation)\.ts$/],
  // Keep the toast, select and diagnostics entry points in the RSC manifest.
  ['tm-controls', /[\\/]components[\\/](?:ui[\\/]button|appearance-toggle)\.tsx$/],
  ['tm-fields', /[\\/](?:components[\\/](?:field-feedback|ticklearn-navigation)|lib[\\/](?:group-client|ticklearn-browser-session))\.tsx?$/],
  ['tm-form', /[\\/](?:components[\\/](?:ui[\\/]dialog|password-input|legal-links)|lib[\\/](?:student-contact|workspace-page-data|use-dialog-state))\.tsx?$/],
  ['tm-login', /[\\/](?:app[\\/](?:login-form|password-recovery)|lib[\\/]client-auth-read)\.tsx?$/],
  // Quiz and scheduling share navigation, feedback and date preferences.
  // Resolve them before the staff shell to avoid importing it on TickLearn.
  ['tm-learning', /[\\/](?:components[\\/](?:horizontal-menu|list-feedback|page-state)|lib[\\/](?:page-history|use-display-preferences|display-preferences|quiz-practice-client))\.tsx?$/],
  ['tm-shell', /[\\/](?:app[\\/](?:notifications|student-contact-onboarding|conflict-preview|task-inbox|online-lesson-link)|components[\\/](?:service-brand-icon|month-input)|lib[\\/](?:use-workspace-data|classroom-tasks-i18n|class-session-display|course-calendar-range|student-calendar|filter-preferences|parents-i18n|finance-round2-i18n))\.tsx?$/],
  ['tm-family', /[\\/]lib[\\/](?:parent30-i18n|parent31-i18n|parent-workspace-i18n)\.ts$/],
] as const;

// Independent hosting uses Tickminder's verified Google/password sessions.
// Do not load Sites local authentication, its manifest, or local .env secrets.
export default defineConfig(async () => {
  process.env.CLOUDFLARE_CF_FETCH_ENABLED ??= "false";
  process.env.WRANGLER_SEND_METRICS ??= "false";
  process.env.WRANGLER_WRITE_LOGS ??= "false";
  process.env.CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV = "false";
  process.env.CLOUDFLARE_INCLUDE_PROCESS_ENV = "false";
  process.env.WRANGLER_LOG_PATH ??= ".wrangler/logs";
  process.env.WRANGLER_REGISTRY_PATH ??= ".wrangler/dev-registry";
  process.env.MINIFLARE_REGISTRY_PATH ??= ".wrangler/registry";
  const { cloudflare } = await import("@cloudflare/vite-plugin");
  return {
    envDir: false as const,
    environments: {
      client: {
        build: {
          rolldownOptions: {
            output: {
              codeSplitting: {
                groups: sharedClientGroups.map(([name, test], index) => ({
                  name, test, minSize: 0, priority: 40 - index,
                })),
              },
            },
          },
        },
      },
    },
    plugins: [
      vinext(),
      cloudflare({
        configPath: "wrangler.recovery.json",
        viteEnvironment: { name: "rsc", childEnvironments: ["ssr"] },
        inspectorPort: false,
      }),
    ],
  };
});
