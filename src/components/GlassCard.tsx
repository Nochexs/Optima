import type { ReactNode } from 'react';

interface GlassCardProps {
  children: ReactNode;
  className?: string;
}

/** Koyu temalı, cam efektli ortak kart bileşeni */
export function GlassCard({ children, className = '' }: GlassCardProps) {
  return <div className={`glass-card p-5 ${className}`}>{children}</div>;
}
