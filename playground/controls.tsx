import { useId, type ReactNode } from 'react';

import { DEFAULTS, type PlaygroundConfig } from './config';

type Key = keyof PlaygroundConfig;

export type Setter = <K extends Key>(key: K, value: PlaygroundConfig[K]) => void;

export interface FieldProps {
  name: Key;
  config: PlaygroundConfig;
  set: Setter;
  label?: string;
  hint?: string;
}

/** Label row: the name, a dot while changed, and a reset button. */
const Head = ({ name, config, set, label, hint, value }: FieldProps & { value?: ReactNode }) => {
  const changed = config[name] !== DEFAULTS[name];

  return (
    <span className="field-head">
      <span className="field-name" title={hint}>
        {label ?? name}
        {changed && <span className="field-dot" aria-label="changed" />}
      </span>
      {value !== undefined && <output>{value}</output>}
      {changed && (
        <button
          type="button"
          className="field-reset"
          title="Back to default"
          aria-label={`Reset ${label ?? name}`}
          onClick={() => set(name, DEFAULTS[name])}
        >
          ↺
        </button>
      )}
    </span>
  );
};

export const Switch = (props: FieldProps) => {
  const { name, config, set, label, hint } = props;
  const changed = config[name] !== DEFAULTS[name];

  return (
    <label className="field field-switch" data-changed={changed || undefined} title={hint}>
      <span className="field-name">
        {label ?? name}
        {changed && <span className="field-dot" aria-label="changed" />}
      </span>
      <input
        type="checkbox"
        role="switch"
        checked={Boolean(config[name])}
        onChange={(event) => set(name, event.target.checked as never)}
      />
    </label>
  );
};

export const Segmented = (props: FieldProps & { options: readonly string[] }) => {
  const { name, config, set, options } = props;
  const group = useId();

  return (
    <div className="field" role="radiogroup" aria-labelledby={group}>
      <span id={group}>
        <Head {...props} />
      </span>
      <div className="segmented">
        {options.map((option) => (
          <label key={option} data-checked={config[name] === option || undefined}>
            <input
              type="radio"
              name={`${group}-${name}`}
              checked={config[name] === option}
              onChange={() => set(name, option as never)}
            />
            {option}
          </label>
        ))}
      </div>
    </div>
  );
};

export const Range = (
  props: FieldProps & { min: number; max: number; step?: number; unit?: string },
) => {
  const { name, config, set, min, max, step = 1, unit = 'px' } = props;

  return (
    <label className="field">
      <Head {...props} value={`${config[name]}${unit}`} />
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={Number(config[name])}
        onChange={(event) => set(name, Number(event.target.value) as never)}
      />
    </label>
  );
};

/** A color, or empty for the component's default. */
export const Color = (props: FieldProps) => {
  const { name, config, set } = props;
  const value = String(config[name]);

  return (
    <label className="field field-color">
      <Head {...props} />
      <span className="color-row">
        <input
          type="color"
          value={value || '#ffffff'}
          onChange={(event) => set(name, event.target.value as never)}
        />
        <code>{value || 'default'}</code>
      </span>
    </label>
  );
};

export const Text = (props: FieldProps & { placeholder?: string }) => {
  const { name, config, set, placeholder = 'default' } = props;
  const numeric = typeof DEFAULTS[name] === 'number';

  return (
    <label className="field">
      <Head {...props} />
      <input
        type={numeric ? 'number' : 'text'}
        min={numeric ? 0 : undefined}
        value={String(config[name] || '')}
        placeholder={placeholder}
        onChange={(event) =>
          set(name, (numeric ? Number(event.target.value) : event.target.value) as never)
        }
      />
    </label>
  );
};

/** A collapsible section that counts its changed settings. */
export const Group = ({
  title,
  config,
  keys = [],
  open = true,
  children,
}: {
  title: string;
  config?: PlaygroundConfig;
  keys?: Key[];
  open?: boolean;
  children: ReactNode;
}) => {
  const changed = config ? keys.filter((key) => config[key] !== DEFAULTS[key]).length : 0;

  return (
    <details className="group" open={open}>
      <summary>
        {title}
        {changed > 0 && <span className="group-count">{changed}</span>}
      </summary>
      <div className="group-body">{children}</div>
    </details>
  );
};
