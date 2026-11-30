import type { ReactNode } from 'react';

function Icon({ children, size = 20 }: { children: ReactNode; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {children}
    </svg>
  );
}

export const ArrowLeftIcon = () => (
  <Icon size={18}><path d="M19 12H5M11 6l-6 6 6 6" /></Icon>
);

export const BrushIcon = () => (
  <Icon size={32}>
    <path d="M14.5 4.5l5 5L10 19l-5 1 1-5z" />
    <path d="M12.5 6.5l5 5" />
  </Icon>
);

export const PtzIcon = () => (
  <Icon size={32}>
    <rect x="3" y="7" width="13" height="10" rx="1" />
    <path d="M16 10.5l5-3v9l-5-3" />
    <path d="M9.5 3v2M9.5 19v2" />
  </Icon>
);

export const BookIcon = () => (
  <Icon size={32}>
    <path d="M12 6.5C10 5 7 4.5 3.5 5v13c3.5-.5 6.5 0 8.5 1.5 2-1.5 5-2 8.5-1.5V5C17 4.5 14 5 12 6.5z" />
    <path d="M12 6.5v13" />
  </Icon>
);

export const StringsIcon = () => (
  <Icon size={32}>
    <path d="M3 9l18 2M3 17l18-8M6 21L18 3" />
  </Icon>
);

export const ChevronIcon = ({ rotate = 0 }: { rotate?: number }) => (
  <span style={{ display: 'inline-flex', transform: `rotate(${rotate}deg)` }}>
    <Icon><path d="M6 15l6-6 6 6" /></Icon>
  </span>
);

export const CenterIcon = () => (
  <Icon><circle cx="12" cy="12" r="7" /><circle cx="12" cy="12" r="1.5" /></Icon>
);

export const PlusIcon = () => <Icon><path d="M12 5v14M5 12h14" /></Icon>;

export const MinusIcon = () => <Icon><path d="M5 12h14" /></Icon>;
