import { DEFAULTS, type PlaygroundConfig } from './config';

const PROPS: Partial<Record<keyof PlaygroundConfig, (value: never) => string>> = {
  layout: (v: string) => `layout="${v}"`,
  position: (v: string) => `position="${v}"`,
  launcher: (v: boolean) => `launcher={${v}}`,
  colorScheme: (v: string) => `colorScheme="${v}"`,
  accent: (v: string) => `accentColor="${v}"`,
  allowReset: (v: boolean) => `allowReset={${v}}`,
  allowStop: (v: boolean) => `allowStop={${v}}`,
  maxInputLength: (v: number) => (v ? `maxInputLength={${v}}` : ''),
  autoApprove: (v: boolean) => (v ? `autoApprove={['cms.publishEntry']}` : ''),
  subtitle: (v: string) => `subtitle="${v}"`,
  avatar: (v: boolean) => (v ? 'avatar={<img src="/logo.svg" alt="" />}' : ''),
  markdownComponents: (v: boolean) => (v ? 'markdown={{ components: { h2: MyHeading } }}' : ''),
};

const TOKENS: Partial<Record<keyof PlaygroundConfig, [string, string]>> = {
  radius: ['--ab-radius', 'px'],
  fontSize: ['--ab-font-size', 'px'],
  panelWidth: ['--ab-panel-width', 'px'],
  panelHeight: ['--ab-panel-height', 'px'],
  offset: ['--ab-offset', 'px'],
  surface: ['--ab-surface', ''],
  bubbleUser: ['--ab-bubble-user', ''],
  success: ['--ab-success', ''],
};

const SLOTS: [keyof PlaygroundConfig, string][] = [
  ['header', 'Header: MyHeader'],
  ['composer', 'Composer: MyComposer'],
  ['actionStatus', 'ActionStatus: MyActionStatus'],
  ['emptyState', 'EmptyState: MyEmptyState'],
];

/** The JSX and CSS for the current setup, with only what differs from the defaults. */
export const toCode = (config: PlaygroundConfig) => {
  const changed = (key: keyof PlaygroundConfig) => config[key] !== DEFAULTS[key];

  const props = ['backend={backend}', 'bridge={bridge}', 'onReady={onReady}'];

  for (const [key, format] of Object.entries(PROPS) as [
    keyof PlaygroundConfig,
    (v: never) => string,
  ][]) {
    const line = changed(key) ? format(config[key] as never) : '';

    if (line) {
      props.push(line);
    }
  }

  if (config.layout === 'floating' && config.defaultOpen) {
    props.push('defaultOpen');
  }

  if (config.lang === 'el' || config.title) {
    props.push(config.title ? `labels={{ title: '${config.title}' }}` : 'labels={greekLabels}');
  }

  if (config.suggestions) {
    props.push("suggestions={['Publish home', 'Show sources']}");
  }

  if (config.renderData) {
    props.push('renderData={{ source: (values) => <Sources values={values} /> }}');
  }

  const slots = SLOTS.filter(([key]) => config[key]).map(([, text]) => text);

  if (slots.length) {
    props.push(`components={{ ${slots.join(', ')} }}`);
  }

  const jsx = `<AssistantChat\n${props.map((prop) => `  ${prop}`).join('\n')}\n/>`;

  const tokens = (Object.entries(TOKENS) as [keyof PlaygroundConfig, [string, string]][])
    .filter(([key]) => changed(key))
    .map(([key, [name, unit]]) => `  ${name}: ${config[key]}${unit};`);

  return tokens.length ? `${jsx}\n\n/* CSS */\n:root {\n${tokens.join('\n')}\n}` : jsx;
};
