import type { SVGProps } from 'react';

const Icon = ({ children, size = 15, ...props }: SVGProps<SVGSVGElement> & { size?: number }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 256 256"
    fill="currentColor"
    aria-hidden="true"
    focusable="false"
    {...props}
  >
    {children}
  </svg>
);

export const SparkleIcon = ({ size }: { size?: number }) => (
  <Icon size={size}>
    <path d="M208 144a15.8 15.8 0 0 1-10.5 15l-51.6 19-19 51.6a16 16 0 0 1-30 0l-19-51.6-51.6-19a16 16 0 0 1 0-30l51.6-19 19-51.6a16 16 0 0 1 30 0l19 51.6 51.6 19a15.8 15.8 0 0 1 10.5 15Z" />
  </Icon>
);

export const CloseIcon = ({ size }: { size?: number }) => (
  <Icon size={size}>
    <path d="M205.7 194.3a8 8 0 0 1-11.4 11.4L128 139.3l-66.3 66.4a8 8 0 0 1-11.4-11.4l66.4-66.3-66.4-66.3a8 8 0 0 1 11.4-11.4l66.3 66.4 66.3-66.4a8 8 0 0 1 11.4 11.4L139.3 128Z" />
  </Icon>
);

export const ResetIcon = ({ size }: { size?: number }) => (
  <Icon size={size}>
    <path d="M224 128a96 96 0 0 1-94.7 96H128a95.4 95.4 0 0 1-65.9-26.2 8 8 0 0 1 11-11.6A80 80 0 1 0 71.4 71.4l-.3.3L44.6 96H72a8 8 0 0 1 0 16H24a8 8 0 0 1-8-8V56a8 8 0 0 1 16 0v29.7l28.1-25.9A96 96 0 0 1 224 128Z" />
  </Icon>
);

export const SendIcon = ({ size }: { size?: number }) => (
  <Icon size={size}>
    <path d="M231.4 113.2 54.4 23.6a16 16 0 0 0-22.6 19.3L60.5 128l-28.7 85.1a16 16 0 0 0 22.6 19.3l177-89.6a16 16 0 0 0 0-29.6Z" />
  </Icon>
);

export const StopIcon = ({ size }: { size?: number }) => (
  <Icon size={size}>
    <rect x="48" y="48" width="160" height="160" rx="16" />
  </Icon>
);

export const ShieldIcon = ({ size }: { size?: number }) => (
  <Icon size={size}>
    <path d="M208 40H48a16 16 0 0 0-16 16v56c0 52.7 25.5 84.6 46.9 102.1 23 18.9 46 25.3 47 25.6a8 8 0 0 0 4.2 0c1-.3 24-6.7 47-25.6C198.5 196.6 224 164.7 224 112V56a16 16 0 0 0-16-16Zm-34.3 69.7-56 56a8 8 0 0 1-11.4 0l-24-24a8 8 0 0 1 11.4-11.4l18.3 18.4 50.3-50.4a8 8 0 0 1 11.4 11.4Z" />
  </Icon>
);
