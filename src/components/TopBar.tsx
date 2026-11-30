import type { ReactNode } from 'react';
import { ArrowLeftIcon } from './Icons';

type Props = {
  title: string;
  onBack: () => void;
  children?: ReactNode;
};

export default function TopBar({ title, onBack, children }: Props) {
  return (
    <header className="topbar">
      <button className="back-button" onClick={onBack}>
        <ArrowLeftIcon />
        <span>Home</span>
      </button>
      <h2 className="topbar-title">{title}</h2>
      <div className="topbar-status">{children}</div>
    </header>
  );
}