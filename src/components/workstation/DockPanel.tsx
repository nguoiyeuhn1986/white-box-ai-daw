"use client";

import {
  useCallback,
  useRef,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from "react";

export function PanelResizeDivider({
  orientation,
  onResize,
  className = "",
}: {
  orientation: "horizontal" | "vertical";
  onResize: (delta: number) => void;
  className?: string;
}) {
  const dragging = useRef(false);
  const last = useRef(0);

  const onMouseDown = (e: ReactMouseEvent) => {
    e.preventDefault();
    dragging.current = true;
    last.current = orientation === "vertical" ? e.clientX : e.clientY;

    const onMove = (ev: MouseEvent) => {
      if (!dragging.current) return;
      const pos = orientation === "vertical" ? ev.clientX : ev.clientY;
      const delta = pos - last.current;
      last.current = pos;
      if (delta !== 0) onResize(delta);
    };

    const onUp = () => {
      dragging.current = false;
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };

    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  };

  return (
    <div
      role="separator"
      aria-orientation={orientation}
      onMouseDown={onMouseDown}
      className={`shrink-0 bg-[#1a1a1a] hover:bg-[#5b9cf5]/40 ${
        orientation === "vertical"
          ? "w-1 cursor-col-resize"
          : "h-1 cursor-row-resize"
      } ${className}`}
    />
  );
}

interface DockPanelChromeProps {
  title: string;
  panelId?: string;
  onHide?: () => void;
  onFloat?: () => void;
  onDock?: () => void;
  floating?: boolean;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
}

export function DockPanelChrome({
  title,
  onHide,
  onFloat,
  onDock,
  floating = false,
  children,
  className = "",
  bodyClassName = "",
}: DockPanelChromeProps) {
  return (
    <div
      className={`flex min-h-0 min-w-0 flex-col overflow-hidden border border-[#2a2a2a] bg-[#0f0f0f] ${className}`}
    >
      <div className="flex h-7 shrink-0 items-center gap-1 border-b border-[#222] bg-[#141414] px-2">
        <span className="min-w-0 flex-1 truncate text-[9px] font-bold uppercase tracking-widest text-[#777]">
          {title}
        </span>
        {floating && onDock && (
          <ChromeBtn label="Dock" onClick={onDock} title="Dock panel" />
        )}
        {!floating && onFloat && (
          <ChromeBtn label="⧉" onClick={onFloat} title="Float panel" />
        )}
        {onHide && (
          <ChromeBtn label="×" onClick={onHide} title="Hide panel" />
        )}
      </div>
      <div
        className={`flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden ${bodyClassName}`}
      >
        {children}
      </div>
    </div>
  );
}

function ChromeBtn({
  label,
  onClick,
  title,
}: {
  label: string;
  onClick: () => void;
  title: string;
}) {
  return (
    <button
      type="button"
      title={title}
      onClick={onClick}
      className="rounded px-1.5 py-0.5 text-[10px] text-[#666] hover:bg-[#222] hover:text-[#ccc]"
    >
      {label}
    </button>
  );
}

interface FloatingPanelProps {
  title: string;
  rect: { x: number; y: number; width: number; height: number };
  onMove: (patch: Partial<{ x: number; y: number }>) => void;
  onResize: (patch: Partial<{ width: number; height: number }>) => void;
  onDock: () => void;
  onHide: () => void;
  children: ReactNode;
}

export function FloatingPanel({
  title,
  rect,
  onMove,
  onResize,
  onDock,
  onHide,
  children,
}: FloatingPanelProps) {
  const dragRef = useRef<{ x: number; y: number; ox: number; oy: number } | null>(
    null
  );

  const beginDrag = (e: ReactMouseEvent) => {
    if ((e.target as HTMLElement).closest("button")) return;
    e.preventDefault();
    dragRef.current = {
      x: e.clientX,
      y: e.clientY,
      ox: rect.x,
      oy: rect.y,
    };
    const onMoveWin = (ev: MouseEvent) => {
      if (!dragRef.current) return;
      onMove({
        x: dragRef.current.ox + (ev.clientX - dragRef.current.x),
        y: dragRef.current.oy + (ev.clientY - dragRef.current.y),
      });
    };
    const onUp = () => {
      dragRef.current = null;
      window.removeEventListener("mousemove", onMoveWin);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMoveWin);
    window.addEventListener("mouseup", onUp);
  };

  const beginResize = useCallback(
    (e: ReactMouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const startX = e.clientX;
      const startY = e.clientY;
      const { width, height } = rect;
      const onMoveWin = (ev: MouseEvent) => {
        onResize({
          width: Math.max(200, width + (ev.clientX - startX)),
          height: Math.max(120, height + (ev.clientY - startY)),
        });
      };
      const onUp = () => {
        window.removeEventListener("mousemove", onMoveWin);
        window.removeEventListener("mouseup", onUp);
      };
      window.addEventListener("mousemove", onMoveWin);
      window.addEventListener("mouseup", onUp);
    },
    [onResize, rect]
  );

  return (
    <div
      className="fixed z-[90] flex flex-col overflow-hidden rounded-md border border-[#444] bg-[#0f0f0f] shadow-2xl"
      style={{
        left: rect.x,
        top: rect.y,
        width: rect.width,
        height: rect.height,
      }}
    >
      <div
        className="flex h-7 shrink-0 cursor-grab items-center gap-1 border-b border-[#333] bg-[#1a1a1a] px-2 active:cursor-grabbing"
        onMouseDown={beginDrag}
      >
        <span className="flex-1 truncate text-[9px] font-bold uppercase tracking-widest text-[#aaa]">
          {title}
        </span>
        <ChromeBtn label="Dock" onClick={onDock} title="Dock" />
        <ChromeBtn label="×" onClick={onHide} title="Hide" />
      </div>
      <div className="min-h-0 flex-1 overflow-hidden">{children}</div>
      <div
        className="absolute bottom-0 right-0 h-3 w-3 cursor-nwse-resize"
        onMouseDown={beginResize}
        aria-hidden
      />
    </div>
  );
}
