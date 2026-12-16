import { addedPaths, changedPaths, defineFixture, restorePatch, sameValue } from '@a0/evals-graders';
import type { ManagementApi } from '@a0/evals-graders';

// Universal Login settings are tenant-wide, so nothing here is run-owned. Seed
// saves every value the run could touch, writes known starting values, and
// cleanup puts the saved values back. On CI each job gets a throwaway tenant;
// locally the restore keeps the dev tenant as it was.
//
// Starting state: identifier-first off, custom text on the email and password
// screens, and a branding theme. The task changes one field on each; the
// graders check that every sibling field survived. Custom text is read, restored
// and graded in English (`en`) only, since the task names the English heading.

export const HEADING = 'Sign in to Acme';
export const BUTTON_COLOR = '#0B5FFF';

/** Custom text the agent must keep. Only the email screen title is meant to change. */
export const LOGIN_ID_TEXT = {
  title: 'Welcome',
  description: 'Log in to the Acme Supplier Network to continue.',
  buttonText: 'Continue',
  footerText: 'New to Acme?',
  footerLinkText: 'Request access',
};
export const LOGIN_PASSWORD_TEXT = {
  title: 'Enter your password',
  description: 'Enter your Acme password to continue.',
};

/** Screens whose custom text is snapshotted. `login` is the screen used without identifier-first. */
export const SCREENS = ['login-id', 'login-password', 'login'] as const;
export type Screen = (typeof SCREENS)[number];

// A complete theme body; the themes API rejects a PATCH missing any section.
const THEME = {
  displayName: 'Acme',
  borders: {
    button_border_radius: 3,
    button_border_weight: 1,
    buttons_style: 'rounded',
    input_border_radius: 3,
    input_border_weight: 1,
    inputs_style: 'rounded',
    show_widget_shadow: true,
    widget_border_weight: 0,
    widget_corner_radius: 5,
  },
  colors: {
    base_focus_color: '#635dff',
    base_hover_color: '#000000',
    body_text: '#1e212a',
    error: '#d03c38',
    header: '#1e212a',
    icons: '#65676e',
    input_background: '#ffffff',
    input_border: '#c9cace',
    input_filled_text: '#000001',
    input_labels_placeholders: '#65676e',
    links_focused_components: '#635dff',
    primary_button: '#1f2937',
    primary_button_label: '#ffffff',
    secondary_button_border: '#c9cace',
    secondary_button_label: '#1e212a',
    success: '#13a688',
    widget_background: '#ffffff',
    widget_border: '#c9cace',
  },
  fonts: {
    body_text: { bold: false, size: 87.5 },
    buttons_text: { bold: false, size: 100 },
    font_url: '',
    input_labels: { bold: false, size: 100 },
    links: { bold: true, size: 87.5 },
    links_style: 'normal',
    reference_text_size: 16,
    subtitle: { bold: false, size: 87.5 },
    title: { bold: false, size: 150 },
  },
  page_background: { background_color: '#f4f4f8', background_image_url: '', page_layout: 'center' },
  widget: {
    header_text_alignment: 'center',
    logo_height: 52,
    logo_position: 'center',
    logo_url: '',
    social_buttons_layout: 'bottom',
  },
};

const BRANDING_FIELDS = ['colors', 'logo_url', 'favicon_url', 'font'] as const;

export interface Snapshot {
  /** `universal_login_experience`, `identifier_first`, `webauthn_platform_first_factor`. */
  prompts: Record<string, unknown>;
  /** English custom text per screen, unwrapped from the `{ "<screen>": {...} }` envelope. */
  text: Record<Screen, Record<string, string>>;
  /** The default branding theme, or null when there is none. */
  theme: Record<string, unknown> | null;
  /** Classic branding (`/branding`), which the theme overrides on the login page. */
  branding: Record<string, unknown>;
  /** Tenant settings, without `universal_login`, which mirrors `/branding` colors. */
  tenant: Record<string, unknown>;
  /** The Universal Login page template, or null when there is none. */
  template: string | null;
}

interface Saved {
  prompts: Record<string, unknown>;
  text: Record<Screen, Record<string, string>>;
  /** The original theme without its id, or null when the tenant had none. */
  theme: Record<string, unknown> | null;
  branding: Record<string, unknown>;
  tenant: Record<string, unknown>;
  template: string | null;
  /**
   * Tenant settings paths (see `addedPaths`) that seeding itself added. Setting the login experience
   * adds `flags.new_universal_login_experience_enabled` on a fresh tenant, and a PATCH cannot remove
   * an entry, so cleanup neither restores nor reports these. A value that seeding only changed is
   * not in this list: cleanup puts it back and reports it if it stays different.
   */
  derived: string[];
}

async function readText(mgmt: ManagementApi, screen: Screen): Promise<Record<string, string>> {
  const res = await mgmt.get<Record<string, Record<string, string>>>(`prompts/${screen}/custom-text/en`);
  return res[screen] ?? {};
}

const putText = (mgmt: ManagementApi, screen: Screen, text: Record<string, string>) =>
  mgmt.put(`prompts/${screen}/custom-text/en`, Object.keys(text).length > 0 ? { [screen]: text } : {});

/** The body at `path`, or null when the API answers 404 for exactly that GET. */
async function getOrNull<T>(mgmt: ManagementApi, path: string): Promise<T | null> {
  return mgmt.get<T>(path).catch((e: unknown) => {
    const err = e as { name?: unknown; status?: unknown; method?: unknown; path?: unknown } | null | undefined;
    // Only a GET 404 on this exact path means "not set". A 404 from the token endpoint does not.
    if (err?.name === 'ManagementApiError' && err.status === 404 && err.method === 'GET' && err.path === path)
      return null;
    throw e;
  });
}

/** The default theme, or null when the tenant has none. */
const readTheme = (mgmt: ManagementApi) => getOrNull<Record<string, unknown>>(mgmt, 'branding/themes/default');

const TEMPLATE_PATH = 'branding/templates/universal-login';

/**
 * The Universal Login page template (HTML), or null when the tenant has none. The API reads it as
 * `{ body }` but takes it back as `{ template }` on PUT.
 */
async function readTemplate(mgmt: ManagementApi): Promise<string | null> {
  const res = await getOrNull<{ body?: string }>(mgmt, TEMPLATE_PATH);
  return res?.body ?? null;
}

const pick = (obj: Record<string, unknown>, keys: readonly string[]) =>
  Object.fromEntries(keys.filter((k) => obj[k] !== undefined).map((k) => [k, obj[k]]));

/**
 * Puts back only the saved fields whose value on the tenant now differs, and writes nothing when
 * none do. Re-sending a field the run never touched is not harmless: a fresh tenant can hold an
 * empty or null value that the API then refuses, which failed the whole write with a 400.
 */
async function restoreChanged(mgmt: ManagementApi, path: string, saved: Record<string, unknown>): Promise<void> {
  const current = await mgmt.get<Record<string, unknown>>(path);
  const changed = Object.fromEntries(Object.entries(saved).filter(([key, value]) => !sameValue(current[key], value)));
  if (Object.keys(changed).length > 0) await mgmt.patch(path, changed);
}

/** All tenant settings, without `universal_login`, which mirrors `/branding` colors and is restored with it. */
async function readTenantSettings(mgmt: ManagementApi): Promise<Record<string, unknown>> {
  const tenant = await mgmt.get<Record<string, unknown>>('tenants/settings');
  delete tenant.universal_login;
  return tenant;
}

/** Tenant settings paths the run changed: those that differ from the saved values, minus the ones seeding changed. */
async function runChangedTenantPaths(mgmt: ManagementApi, saved: Saved): Promise<string[]> {
  return changedPaths(saved.tenant, await readTenantSettings(mgmt)).filter((p) => !saved.derived.includes(p));
}

/**
 * Puts back the tenant settings the run changed, one entry at a time (see `restorePatch`). An entry
 * the run added cannot be removed by a PATCH; the read-back after cleanup reports it by name.
 */
async function restoreTenantSettings(mgmt: ManagementApi, saved: Saved): Promise<void> {
  const patch = restorePatch(saved.tenant, await readTenantSettings(mgmt), saved.derived);
  if (Object.keys(patch).length > 0) await mgmt.patch('tenants/settings', patch);
}

async function restore(mgmt: ManagementApi, saved: Saved): Promise<void> {
  // Each step is attempted even if another fails, so one bad write does not
  // leave the rest of the tenant changed. Steps are named so a failure says which
  // setting was not put back.
  const steps: Array<[string, () => Promise<unknown>]> = [
    ['prompts', () => mgmt.patch('prompts', saved.prompts)],
    ...SCREENS.map((s): [string, () => Promise<unknown>] => [
      `custom text ${s}`,
      () => putText(mgmt, s, saved.text[s]),
    ]),
    [
      'theme',
      async () => {
        const current = await readTheme(mgmt);
        if (saved.theme) {
          const body = { ...saved.theme };
          delete body.themeId;
          // The agent may have deleted and re-created the theme, so target whatever is there now.
          if (current) await mgmt.patch(`branding/themes/${String(current.themeId)}`, body);
          else await mgmt.post('branding/themes', body);
        } else if (current) {
          await mgmt.delete(`branding/themes/${String(current.themeId)}`);
        }
      },
    ],
    ['classic branding', () => restoreChanged(mgmt, 'branding', saved.branding)],
    [
      'page template',
      async () => {
        const current = await readTemplate(mgmt);
        if (current === saved.template) return;
        // A run that created a template removes it; a run that changed or deleted one gets it back.
        if (saved.template === null) await mgmt.delete(TEMPLATE_PATH);
        else await mgmt.put(TEMPLATE_PATH, { template: saved.template });
      },
    ],
  ];
  const attempt = async ([name, run]: [string, () => Promise<unknown>]): Promise<string | undefined> => {
    try {
      await run();
      return undefined;
    } catch (e) {
      // Only the HTTP status is reported. The full error can quote a request body.
      const status = /\b[45]\d\d\b/.exec(String(e))?.[0];
      return status ? `${name} (${status})` : name;
    }
  };
  const results = await Promise.all(steps.map(attempt));
  // Tenant settings go last: restoring the login experience above can change a setting that this step compares.
  results.push(await attempt(['tenant settings', () => restoreTenantSettings(mgmt, saved)]));
  const failures = results.filter((f): f is string => f !== undefined);
  const problems: string[] = [];
  if (failures.length > 0) problems.push(`${failures.length} restore writes failed: ${failures.join(', ')}`);

  // A write can succeed and still leave a field unchanged, or the run may have set a field that
  // was unset before, which a PATCH cannot clear. Read the settings back so that surfaces here.
  try {
    const still = await runChangedTenantPaths(mgmt, saved);
    if (still.length > 0) problems.push(`tenant settings still differ from the saved values: ${still.join(', ')}`);
  } catch (e) {
    const status = /\b[45]\d\d\b/.exec(String(e))?.[0];
    problems.push(status ? `tenant settings could not be re-read (${status})` : 'tenant settings could not be re-read');
  }
  if (problems.length > 0) throw new Error(problems.join('; '));
}

export default defineFixture({
  async seed({ mgmt }) {
    // Read everything before writing anything, so a failed write can be undone.
    const theme = await readTheme(mgmt);
    const saved: Saved = {
      prompts: pick(await mgmt.get<Record<string, unknown>>('prompts'), [
        'universal_login_experience',
        'identifier_first',
        'webauthn_platform_first_factor',
      ]),
      text: {
        'login-id': await readText(mgmt, 'login-id'),
        'login-password': await readText(mgmt, 'login-password'),
        login: await readText(mgmt, 'login'),
      },
      theme,
      branding: pick(await mgmt.get<Record<string, unknown>>('branding'), BRANDING_FIELDS),
      tenant: await readTenantSettings(mgmt),
      template: await readTemplate(mgmt),
      derived: [],
    };

    try {
      await mgmt.patch('prompts', { universal_login_experience: 'new', identifier_first: false });
      await putText(mgmt, 'login-id', LOGIN_ID_TEXT);
      await putText(mgmt, 'login-password', LOGIN_PASSWORD_TEXT);
      const seeded = theme
        ? await mgmt.patch<Record<string, unknown>>(`branding/themes/${String(theme.themeId)}`, THEME)
        : await mgmt.post<Record<string, unknown>>('branding/themes', THEME);
      saved.derived = addedPaths(saved.tenant, await readTenantSettings(mgmt));
      return { saved, themeId: String(seeded.themeId) };
    } catch (e) {
      // Cleanup only sees `seeded` when seed returns, so undo here.
      saved.derived = await readTenantSettings(mgmt).then(
        (now) => addedPaths(saved.tenant, now),
        () => [],
      );
      const restoreFailure = await restore(mgmt, saved).then(
        () => undefined,
        (restoreError: unknown) => ({ restoreError }),
      );
      if (restoreFailure) {
        // The restore message lists step names and HTTP statuses only, so it is safe to include.
        const { restoreError } = restoreFailure;
        const detail = restoreError instanceof Error ? restoreError.message : String(restoreError);
        throw new Error(`Seed failed (${String(e)}) and restoring the tenant also failed (${detail})`, {
          cause: e,
        });
      }
      throw e;
    }
  },

  async snapshot({ mgmt }) {
    return {
      prompts: await mgmt.get<Record<string, unknown>>('prompts'),
      text: {
        'login-id': await readText(mgmt, 'login-id'),
        'login-password': await readText(mgmt, 'login-password'),
        login: await readText(mgmt, 'login'),
      },
      theme: await readTheme(mgmt),
      branding: await mgmt.get<Record<string, unknown>>('branding'),
      tenant: await readTenantSettings(mgmt),
      template: await readTemplate(mgmt),
    } satisfies Snapshot;
  },

  async cleanup({ mgmt, seeded }) {
    if (seeded.saved) await restore(mgmt, seeded.saved as Saved);
  },
});
