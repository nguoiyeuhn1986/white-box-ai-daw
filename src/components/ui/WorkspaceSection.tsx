import type { ReactNode } from "react";
import { ACCENT, type AccentDomain } from "@/lib/designTokens";

const ACCENT_TITLE: Record<AccentDomain, string> = {
  ai: "text-accent-ai",
  success: "text-accent-success",
  harmony: "text-accent-harmony",
  warning: "text-accent-warning",
  error: "text-accent-error",
  control: "text-accent-control",
};

export function WorkspaceSection({
  title,
  subtitle,
  accent,
  children,
  className = "",
}: {
  title: string;
  subtitle?: string;
  accent?: AccentDomain;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`ui-section ${className}`}>
      <div className="mb-4">
        <h2
          className={`text-[10px] font-bold uppercase tracking-widest ${
            accent ? ACCENT_TITLE[accent] : "text-[#666]"
          }`}
          style={accent ? { color: ACCENT[accent] } : undefined}
        >
          {title}
        </h2>
        {subtitle && (
          <p className="mt-1 text-[10px] text-[#888]">{subtitle}</p>
        )}
      </div>
      {children}
    </section>
  );
}

export function WorkspaceCard({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return <div className={`ui-card ${className}`}>{children}</div>;
}

export function WorkspaceCardGrid({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return <div className={`ui-card-grid ${className}`}>{children}</div>;
}
