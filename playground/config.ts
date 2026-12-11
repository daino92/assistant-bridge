/** Every setting the playground can change, with the defaults of AssistantChat. */
export interface PlaygroundConfig {
  layout: 'floating' | 'inline';
  position: 'bottom-right' | 'bottom-left';
  launcher: boolean;
  defaultOpen: boolean;
  inlineWidth: number;
  inlineHeight: number;
  colorScheme: 'light' | 'dark' | 'auto';
  accent: string;
  radius: number;
  fontSize: number;
  panelWidth: number;
  panelHeight: number;
  offset: number;
  surface: string;
  bubbleUser: string;
  success: string;
  allowReset: boolean;
  allowStop: boolean;
  maxInputLength: number;
  autoApprove: boolean;
  suggestions: boolean;
  lang: 'en' | 'el';
  title: string;
  subtitle: string;
  header: boolean;
  composer: boolean;
  actionStatus: boolean;
  emptyState: boolean;
  avatar: boolean;
  renderData: boolean;
  markdownComponents: boolean;
  delayMs: number;
}

export const DEFAULTS: PlaygroundConfig = {
  layout: 'floating',
  position: 'bottom-right',
  launcher: true,
  defaultOpen: true,
  inlineWidth: 400,
  inlineHeight: 600,
  colorScheme: 'light',
  accent: '#2563eb',
  radius: 16,
  fontSize: 13.5,
  panelWidth: 400,
  panelHeight: 640,
  offset: 24,
  surface: '',
  bubbleUser: '',
  success: '',
  allowReset: true,
  allowStop: true,
  maxInputLength: 0,
  autoApprove: false,
  suggestions: true,
  lang: 'en',
  title: '',
  subtitle: '',
  header: false,
  composer: false,
  actionStatus: false,
  emptyState: false,
  avatar: false,
  renderData: true,
  markdownComponents: false,
  delayMs: 25,
};

/** Reads the settings that differ from the defaults out of the URL. */
export const readUrl = (): PlaygroundConfig => {
  const params = new URLSearchParams(location.search);
  const config: Record<string, unknown> = { ...DEFAULTS };

  for (const [key, fallback] of Object.entries(DEFAULTS)) {
    const value = params.get(key);

    if (value === null) {
      continue;
    }

    config[key] =
      typeof fallback === 'boolean'
        ? value === '1'
        : typeof fallback === 'number'
          ? Number(value) || fallback
          : value;
  }

  return config as unknown as PlaygroundConfig;
};

/** Settings that differ from the defaults. */
export const changes = (config: PlaygroundConfig) =>
  Object.entries(config).filter(
    ([key, value]) => value !== DEFAULTS[key as keyof PlaygroundConfig],
  ) as [keyof PlaygroundConfig, PlaygroundConfig[keyof PlaygroundConfig]][];

/** Keeps only the changed settings in the URL, so a link opens the same setup. */
export const writeUrl = (config: PlaygroundConfig) => {
  const params = new URLSearchParams(
    changes(config).map(([key, value]) => [
      key,
      typeof value === 'boolean' ? (value ? '1' : '0') : String(value),
    ]),
  );

  const query = params.toString();

  history.replaceState(null, '', query ? `?${query}` : location.pathname);
};
