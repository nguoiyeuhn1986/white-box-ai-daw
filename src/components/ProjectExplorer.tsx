"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type MouseEvent,
} from "react";
import {
  canDropInside,
  isDescendant,
  PROJECT_NODE_ICONS,
  type DropPosition,
} from "@/lib/projectExplorerTree";
import { filterExplorerTree } from "@/lib/projectExplorerFilter";
import {
  buildExplorerDisplayTree,
  explorerNodeIcon,
  isDraftExplorerNodeId,
} from "@/lib/projectExplorerView";
import {
  collectNodeIdsWithIssues,
  formatExplorerNodeLabel,
  measureEndForNode,
  totalMeasuresFromTracks,
} from "@/lib/projectExplorerMeasure";
import { ACCENT } from "@/lib/designTokens";
import { useMusicStore } from "@/store/useMusicStore";
import {
  EXPLORER_COLOR_TAGS,
  EXPLORER_FILTER_LABELS,
  EXPLORER_FILTERS,
  type ProjectNode,
} from "@/types/projectExplorer";

type ContextMenuState = {
  x: number;
  y: number;
  nodeId: string;
} | null;

type DropHint = {
  targetId: string;
  position: DropPosition;
} | null;

function nodeTypeLabel(type: ProjectNode["type"]): string {
  return type.charAt(0).toUpperCase() + type.slice(1);
}

function dropLineClass(position: DropPosition): string {
  if (position === "inside") return "ring-1 ring-[#ff764d]/60 bg-[#ff764d]/10";
  return "";
}

function shouldShowMeasureRange(type: ProjectNode["type"]): boolean {
  return (
    type === "movement" ||
    type === "section" ||
    type === "theme" ||
    type === "phrase" ||
    type === "motif"
  );
}

function collectPinnedNodes(root: ProjectNode): ProjectNode[] {
  const hits: ProjectNode[] = [];
  const walk = (node: ProjectNode) => {
    if (node.meta?.pinned) hits.push(node);
    node.children.forEach(walk);
  };
  walk(root);
  return hits;
}

interface TreeRowProps {
  node: ProjectNode;
  depth: number;
  expandedIds: string[];
  selectedId: string | null;
  renamingId: string | null;
  dropHint: DropHint;
  variant: "panel" | "rail";
  projectTree: ProjectNode;
  totalMeasures: number;
  issueNodeIds: Set<string>;
  onToggle: (id: string) => void;
  onSelect: (id: string) => void;
  onToggleBookmark: (id: string) => void;
  onToggleFavorite: (id: string) => void;
  onTogglePin: (id: string) => void;
  onRenameStart: (id: string) => void;
  onRenameCommit: (id: string, name: string) => void;
  onRenameCancel: () => void;
  onContextMenu: (e: MouseEvent, nodeId: string) => void;
  onDragStart: (e: DragEvent, nodeId: string) => void;
  onDragOver: (e: DragEvent, node: ProjectNode, el: HTMLElement) => void;
  onDragLeave: () => void;
  onDrop: (e: DragEvent, targetId: string, position: DropPosition) => void;
  onDragEnd: () => void;
}

function ExplorerRenameInput({
  name,
  onCommit,
  onCancel,
}: {
  name: string;
  onCommit: (name: string) => void;
  onCancel: () => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [draftName, setDraftName] = useState(name);

  useLayoutEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);

  return (
    <input
      ref={inputRef}
      value={draftName}
      onChange={(ev) => setDraftName(ev.target.value)}
      onBlur={() => onCommit(draftName)}
      onKeyDown={(ev) => {
        if (ev.key === "Enter") onCommit(draftName);
        if (ev.key === "Escape") onCancel();
      }}
      onClick={(ev) => ev.stopPropagation()}
      className="min-w-0 flex-1 rounded border border-[#555] bg-[#111] px-1 py-0 font-mono text-[11px] text-[#eee] outline-none focus:border-[#ff764d]"
    />
  );
}

function TreeRow({
  node,
  depth,
  expandedIds,
  selectedId,
  renamingId,
  dropHint,
  variant,
  projectTree,
  totalMeasures,
  issueNodeIds,
  onToggle,
  onSelect,
  onToggleBookmark,
  onToggleFavorite,
  onTogglePin,
  onRenameStart,
  onRenameCommit,
  onRenameCancel,
  onContextMenu,
  onDragStart,
  onDragOver,
  onDragLeave,
  onDrop,
  onDragEnd,
}: TreeRowProps) {
  const rowRef = useRef<HTMLDivElement>(null);
  const hasChildren = node.children.length > 0;
  const expanded = expandedIds.includes(node.id);
  const selected = selectedId === node.id;
  const renaming = renamingId === node.id;
  const isDropTarget = dropHint?.targetId === node.id;
  const dropPosition = isDropTarget ? dropHint.position : null;
  const isVirtual = isDraftExplorerNodeId(node.id);
  const compact = variant === "rail";
  const hasIssue = issueNodeIds.has(node.id);
  const icon = explorerNodeIcon(node.type, node.id, hasIssue);
  const nodeIcon = icon !== "•" ? icon : PROJECT_NODE_ICONS[node.type];
  const colorTag = node.meta?.colorTag;
  const version = node.meta?.version ?? 1;
  const measureEnd = measureEndForNode(projectTree, node, totalMeasures);
  const showRange = shouldShowMeasureRange(node.type) || isVirtual;
  const displayLabel = showRange
    ? formatExplorerNodeLabel(node, measureEnd)
    : node.name;


  const resolveDropPosition = (e: DragEvent, el: HTMLElement): DropPosition => {
    const rect = el.getBoundingClientRect();
    const y = e.clientY - rect.top;
    const ratio = y / rect.height;
    if (canDropInside(node) && ratio > 0.28 && ratio < 0.72) return "inside";
    return ratio < 0.5 ? "before" : "after";
  };

  return (
    <>
      <div
        ref={rowRef}
        draggable={node.type !== "project" && !renaming && !isVirtual}
        onDragStart={(e) => onDragStart(e, node.id)}
        onDragOver={(e) => {
          e.preventDefault();
          if (rowRef.current) onDragOver(e, node, rowRef.current);
        }}
        onDragLeave={onDragLeave}
        onDrop={(e) => {
          e.preventDefault();
          if (!rowRef.current) return;
          onDrop(e, node.id, resolveDropPosition(e, rowRef.current));
        }}
        onDragEnd={onDragEnd}
        onContextMenu={(e) => onContextMenu(e, node.id)}
        className={`group relative flex items-center gap-0.5 rounded-sm py-0.5 pr-1 ${
          compact ? "text-[10px]" : "text-[11px]"
        } ${
          selected
            ? "bg-[#264f78] text-white ring-1 ring-[#5b9cf5]/70 shadow-[inset_3px_0_0_#5b9cf5]"
            : "text-[#cccccc] hover:bg-[#2a2d2e]"
        } ${dropLineClass(dropPosition ?? "before")} ${
          dropPosition === "before" ? "border-t-2 border-[#ff764d]" : ""
        } ${dropPosition === "after" ? "border-b-2 border-[#ff764d]" : ""}`}
        style={{
          paddingLeft: depth * (compact ? 12 : 14) + 4,
          borderLeft: !selected && colorTag ? `2px solid ${colorTag}` : undefined,
        }}
        title={`${nodeTypeLabel(node.type)} · ${displayLabel}`}
      >
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            if (hasChildren) onToggle(node.id);
          }}
          className={`flex h-4 w-4 shrink-0 items-center justify-center font-mono text-[10px] text-[#858585] ${
            hasChildren ? "hover:text-[#c5c5c5]" : "invisible"
          }`}
          aria-label={expanded ? "Collapse" : "Expand"}
        >
          {hasChildren ? (expanded ? "▾" : "▸") : ""}
        </button>

        <button
          type="button"
          onClick={() => onSelect(node.id)}
          onDoubleClick={(e) => {
            e.stopPropagation();
            if (node.type !== "project") onRenameStart(node.id);
          }}
          className="flex min-w-0 flex-1 items-center gap-1 text-left"
        >
          <span
            className={`shrink-0 text-[10px] ${hasIssue ? "text-[#fbbf24]" : "opacity-90"}`}
          >
            {nodeIcon}
          </span>
          {renaming ? (
            <ExplorerRenameInput
              key={`${node.id}:${node.name}`}
              name={node.name}
              onCommit={(name) => onRenameCommit(node.id, name)}
              onCancel={onRenameCancel}
            />
          ) : (
            <>
              <span
                className={`truncate font-mono ${compact ? "text-[10px]" : "text-[11px]"} ${
                  selected ? "font-semibold" : ""
                }`}
              >
                {displayLabel}
              </span>
              {version > 1 && (
                <span className="shrink-0 rounded bg-[#2a2a2a] px-1 font-mono text-[8px] text-[#888]">
                  v{version}
                </span>
              )}
            </>
          )}
        </button>

        {!renaming && node.type !== "project" && !isVirtual && (
          <div
            className={`flex shrink-0 items-center gap-0.5 ${
              node.meta?.pinned || node.meta?.bookmarked || node.meta?.favorite
                ? "opacity-100"
                : "opacity-0 transition-opacity group-hover:opacity-100"
            }`}
          >
            {node.meta?.pinned && (
              <span className="h-4 w-4 text-[9px] text-[#5b9cf5]" title="Pinned">
                📌
              </span>
            )}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onTogglePin(node.id);
              }}
              className={`h-4 w-4 text-[9px] ${
                node.meta?.pinned ? "text-[#5b9cf5]" : "text-[#555] hover:text-[#aaa]"
              }`}
              title="Pin"
            >
              P
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleBookmark(node.id);
              }}
              className={`h-4 w-4 text-[9px] ${
                node.meta?.bookmarked ? "text-[#c9a227]" : "text-[#555] hover:text-[#aaa]"
              }`}
              title="Bookmark"
            >
              B
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleFavorite(node.id);
              }}
              className={`h-4 w-4 text-[9px] ${
                node.meta?.favorite ? "text-[#ff6b9d]" : "text-[#555] hover:text-[#aaa]"
              }`}
              title="Favorite"
            >
              F
            </button>
          </div>
        )}
      </div>

      {hasChildren &&
        expanded &&
        node.children.map((child) => (
          <TreeRow
            key={child.id}
            node={child}
            depth={depth + 1}
            expandedIds={expandedIds}
            selectedId={selectedId}
            renamingId={renamingId}
            dropHint={dropHint}
            variant={variant}
            projectTree={projectTree}
            totalMeasures={totalMeasures}
            issueNodeIds={issueNodeIds}
            onToggle={onToggle}
            onSelect={onSelect}
            onToggleBookmark={onToggleBookmark}
            onToggleFavorite={onToggleFavorite}
            onTogglePin={onTogglePin}
            onRenameStart={onRenameStart}
            onRenameCommit={onRenameCommit}
            onRenameCancel={onRenameCancel}
            onContextMenu={onContextMenu}
            onDragStart={onDragStart}
            onDragOver={onDragOver}
            onDragLeave={onDragLeave}
            onDrop={onDrop}
            onDragEnd={onDragEnd}
          />
        ))}
    </>
  );
}

export function ProjectExplorer({ variant = "panel" }: { variant?: "panel" | "rail" }) {
  const projectTree = useMusicStore((s) => s.projectTree);
  const themeLibrary = useMusicStore((s) => s.themeLibrary);
  const tracks = useMusicStore((s) => s.tracks);
  const timeSignature = useMusicStore((s) => s.timeSignature);
  const validationIssues = useMusicStore((s) => s.validationIssues);
  const expandedProjectIds = useMusicStore((s) => s.expandedProjectIds);
  const selectedProjectNodeId = useMusicStore((s) => s.selectedProjectNodeId);
  const explorerSearch = useMusicStore((s) => s.explorerSearch);
  const explorerFilter = useMusicStore((s) => s.explorerFilter);
  const toggleProjectExpand = useMusicStore((s) => s.toggleProjectExpand);
  const selectProjectNode = useMusicStore((s) => s.selectProjectNode);
  const renameProjectNode = useMusicStore((s) => s.renameProjectNode);
  const duplicateProjectNode = useMusicStore((s) => s.duplicateProjectNode);
  const deleteProjectNode = useMusicStore((s) => s.deleteProjectNode);
  const moveProjectNode = useMusicStore((s) => s.moveProjectNode);
  const setExplorerSearch = useMusicStore((s) => s.setExplorerSearch);
  const setExplorerFilter = useMusicStore((s) => s.setExplorerFilter);
  const toggleProjectNodeBookmark = useMusicStore((s) => s.toggleProjectNodeBookmark);
  const toggleProjectNodeFavorite = useMusicStore((s) => s.toggleProjectNodeFavorite);
  const toggleProjectNodePin = useMusicStore((s) => s.toggleProjectNodePin);
  const setProjectNodeColorTag = useMusicStore((s) => s.setProjectNodeColorTag);
  const saveProjectNodeVersion = useMusicStore((s) => s.saveProjectNodeVersion);

  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [contextMenu, setContextMenu] = useState<ContextMenuState>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const [dropHint, setDropHint] = useState<DropHint>(null);
  const [showVersions, setShowVersions] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  const closeContextMenu = useCallback(() => {
    setContextMenu(null);
    setShowVersions(false);
  }, []);

  const rawDisplayTree = useMemo(
    () => buildExplorerDisplayTree(projectTree, themeLibrary),
    [projectTree, themeLibrary]
  );

  const totalMeasures = useMemo(
    () => totalMeasuresFromTracks(tracks, timeSignature),
    [tracks, timeSignature]
  );

  const issueNodeIds = useMemo(
    () =>
      collectNodeIdsWithIssues(
        rawDisplayTree,
        validationIssues,
        tracks,
        timeSignature,
        totalMeasures
      ),
    [rawDisplayTree, validationIssues, tracks, timeSignature, totalMeasures]
  );

  const displayTree = useMemo(
    () =>
      filterExplorerTree(rawDisplayTree, explorerSearch, explorerFilter, {
        issueNodeIds,
      }) ?? rawDisplayTree,
    [rawDisplayTree, explorerSearch, explorerFilter, issueNodeIds]
  );

  const pinnedNodes = useMemo(
    () => collectPinnedNodes(rawDisplayTree),
    [rawDisplayTree]
  );

  useEffect(() => {
    const onDocClick = (e: Event) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        closeContextMenu();
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeContextMenu();
    };
    document.addEventListener("mousedown", onDocClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [closeContextMenu]);

  const handleDragStart = (e: DragEvent, nodeId: string) => {
    setDragId(nodeId);
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", nodeId);
  };

  const handleDragOver = (e: DragEvent, node: ProjectNode, el: HTMLElement) => {
    if (!dragId || dragId === node.id) return;
    if (isDescendant(projectTree, dragId, node.id)) return;

    const rect = el.getBoundingClientRect();
    const y = e.clientY - rect.top;
    const ratio = y / rect.height;
    let position: DropPosition;
    if (canDropInside(node) && ratio > 0.28 && ratio < 0.72) {
      position = "inside";
    } else {
      position = ratio < 0.5 ? "before" : "after";
    }
    setDropHint({ targetId: node.id, position });
  };

  const handleDrop = (targetId: string, position: DropPosition) => {
    if (!dragId) return;
    if (dragId !== targetId && !isDescendant(projectTree, dragId, targetId)) {
      moveProjectNode(dragId, targetId, position);
      if (position === "inside") {
        toggleProjectExpand(targetId);
      }
    }
    setDragId(null);
    setDropHint(null);
  };

  const contextNode =
    contextMenu && findNodeById(rawDisplayTree, contextMenu.nodeId);

  const treeRowProps = {
    expandedIds: expandedProjectIds,
    selectedId: selectedProjectNodeId,
    renamingId,
    dropHint,
    variant,
    projectTree: rawDisplayTree,
    totalMeasures,
    issueNodeIds,
    onToggle: toggleProjectExpand,
    onSelect: selectProjectNode,
    onToggleBookmark: toggleProjectNodeBookmark,
    onToggleFavorite: toggleProjectNodeFavorite,
    onTogglePin: toggleProjectNodePin,
    onRenameStart: setRenamingId,
    onRenameCommit: (id: string, name: string) => {
      renameProjectNode(id, name);
      setRenamingId(null);
    },
    onRenameCancel: () => setRenamingId(null),
    onContextMenu: (e: MouseEvent, nodeId: string) => {
      e.preventDefault();
      setContextMenu({ x: e.clientX, y: e.clientY, nodeId });
      selectProjectNode(nodeId);
    },
    onDragStart: handleDragStart,
    onDragOver: handleDragOver,
    onDragLeave: () => setDropHint(null),
    onDrop: (e: DragEvent, targetId: string, position: DropPosition) => {
      e.stopPropagation();
      handleDrop(targetId, position);
    },
    onDragEnd: () => {
      setDragId(null);
      setDropHint(null);
    },
  };

  const toolbar = (
    <div className="shrink-0 space-y-1.5 border-b border-[#222] p-2">
      <input
        type="search"
        value={explorerSearch}
        onChange={(e) => setExplorerSearch(e.target.value)}
        placeholder="Search project…"
        className="w-full rounded border border-[#333] bg-[#111] px-2 py-1 font-mono text-[10px] text-[#ddd] outline-none focus:border-[#5b9cf5]"
      />
      <div className="flex flex-wrap gap-1">
        {EXPLORER_FILTERS.map((filter) => (
          <button
            key={filter}
            type="button"
            onClick={() => setExplorerFilter(filter)}
            className={`rounded px-1.5 py-0.5 text-[8px] font-semibold uppercase tracking-wide ${
              explorerFilter === filter
                ? "text-white"
                : "bg-[#1a1a1a] text-[#666] hover:text-[#aaa]"
            }`}
            style={
              explorerFilter === filter
                ? { backgroundColor: `${ACCENT.control}33`, color: ACCENT.control }
                : undefined
            }
          >
            {EXPLORER_FILTER_LABELS[filter]}
          </button>
        ))}
      </div>
    </div>
  );

  const pinnedStrip =
    pinnedNodes.length > 0 && explorerFilter === "structure" ? (
      <div className="mb-2 space-y-1 border-b border-[#2a2a2a] px-1 pb-2">
        <p className="px-1 text-[8px] font-bold uppercase tracking-wider text-[#666]">
          Pinned
        </p>
        {pinnedNodes.map((node) => (
          <button
            key={`pin-${node.id}`}
            type="button"
            onClick={() => selectProjectNode(node.id)}
            className={`flex w-full items-center gap-1 rounded px-1 py-0.5 text-left font-mono text-[10px] ${
              selectedProjectNodeId === node.id
                ? "bg-[#264f78] text-white"
                : "text-[#aaa] hover:bg-[#2a2d2e] hover:text-[#ddd]"
            }`}
          >
            <span>📌</span>
            <span className="truncate">
              {formatExplorerNodeLabel(
                node,
                measureEndForNode(rawDisplayTree, node, totalMeasures)
              )}
            </span>
          </button>
        ))}
      </div>
    ) : null;

  const treeBody = (
    <div
      className={
        variant === "rail"
          ? "flex h-full min-h-0 flex-col"
          : "max-h-80 overflow-hidden rounded border border-[#2d2d2d] bg-[#1e1e1e]"
      }
      onDragLeave={() => setDropHint(null)}
    >
      {variant === "rail" && toolbar}
      <div
        className={
          variant === "rail"
            ? "min-h-0 flex-1 overflow-y-auto px-1 py-1"
            : "max-h-80 overflow-y-auto p-0.5"
        }
      >
        {pinnedStrip}
        <TreeRow node={displayTree} depth={0} {...treeRowProps} />
      </div>
    </div>
  );

  const contextMenuUi =
    contextMenu && contextNode ? (
      <div
        ref={menuRef}
        className="fixed z-50 min-w-[160px] rounded border border-[#444] bg-[#1e1e1e] py-1 shadow-xl"
        style={{ left: contextMenu.x, top: contextMenu.y }}
      >
        {contextNode.type !== "project" && !isDraftExplorerNodeId(contextMenu.nodeId) && (
          <>
            <button
              type="button"
              className="block w-full px-3 py-1.5 text-left text-[11px] text-[#ddd] hover:bg-[#333]"
              onClick={() => {
                setRenamingId(contextMenu.nodeId);
                closeContextMenu();
              }}
            >
              Rename
            </button>
            <button
              type="button"
              className="block w-full px-3 py-1.5 text-left text-[11px] text-[#ddd] hover:bg-[#333]"
              onClick={() => {
                duplicateProjectNode(contextMenu.nodeId);
                closeContextMenu();
              }}
            >
              Duplicate
            </button>
            <button
              type="button"
              className="block w-full px-3 py-1.5 text-left text-[11px] text-[#ddd] hover:bg-[#333]"
              onClick={() => {
                toggleProjectNodePin(contextMenu.nodeId);
                closeContextMenu();
              }}
            >
              {contextNode.meta?.pinned ? "Unpin" : "Pin"}
            </button>
            <button
              type="button"
              className="block w-full px-3 py-1.5 text-left text-[11px] text-[#ddd] hover:bg-[#333]"
              onClick={() => {
                toggleProjectNodeBookmark(contextMenu.nodeId);
                closeContextMenu();
              }}
            >
              {contextNode.meta?.bookmarked ? "Remove bookmark" : "Bookmark"}
            </button>
            <button
              type="button"
              className="block w-full px-3 py-1.5 text-left text-[11px] text-[#ddd] hover:bg-[#333]"
              onClick={() => {
                toggleProjectNodeFavorite(contextMenu.nodeId);
                closeContextMenu();
              }}
            >
              {contextNode.meta?.favorite ? "Unfavorite" : "Favorite"}
            </button>
            <div className="my-1 border-t border-[#333]" />
            <p className="px-3 py-1 text-[9px] font-bold uppercase tracking-wider text-[#666]">
              Color tag
            </p>
            <div className="flex flex-wrap gap-1 px-2 pb-1">
              {EXPLORER_COLOR_TAGS.map((tag) => (
                <button
                  key={tag.id}
                  type="button"
                  title={tag.label}
                  onClick={() => {
                    setProjectNodeColorTag(contextMenu.nodeId, tag.color);
                    closeContextMenu();
                  }}
                  className="h-4 w-4 rounded-full ring-1 ring-[#444] hover:ring-white"
                  style={{ backgroundColor: tag.color }}
                />
              ))}
              <button
                type="button"
                onClick={() => {
                  setProjectNodeColorTag(contextMenu.nodeId, null);
                  closeContextMenu();
                }}
                className="rounded px-1 text-[8px] text-[#666] hover:text-[#aaa]"
              >
                Clear
              </button>
            </div>
            <div className="my-1 border-t border-[#333]" />
            <button
              type="button"
              className="block w-full px-3 py-1.5 text-left text-[11px] text-[#ddd] hover:bg-[#333]"
              onClick={() => {
                saveProjectNodeVersion(contextMenu.nodeId);
                closeContextMenu();
              }}
            >
              Save version
            </button>
            <button
              type="button"
              className="block w-full px-3 py-1.5 text-left text-[11px] text-[#ddd] hover:bg-[#333]"
              onClick={() => setShowVersions((v) => !v)}
            >
              Version history
            </button>
            {showVersions && (
              <div className="max-h-24 overflow-y-auto border-t border-[#333] px-3 py-1">
                {(contextNode.meta?.versionHistory ?? []).length === 0 ? (
                  <p className="text-[9px] text-[#666]">No saved versions</p>
                ) : (
                  contextNode.meta?.versionHistory?.map((v) => (
                    <p key={v.savedAt} className="font-mono text-[9px] text-[#888]">
                      v{v.version} · {v.name}
                    </p>
                  ))
                )}
              </div>
            )}
            <div className="my-1 border-t border-[#333]" />
            <button
              type="button"
              className="block w-full px-3 py-1.5 text-left text-[11px] text-[#f88] hover:bg-[#331818]"
              onClick={() => {
                deleteProjectNode(contextMenu.nodeId);
                closeContextMenu();
              }}
            >
              Delete
            </button>
          </>
        )}
        {contextNode.type === "project" && (
          <p className="px-3 py-1.5 text-[10px] text-[#666]">Project root</p>
        )}
      </div>
    ) : null;

  if (variant === "rail") {
    return (
      <>
        {treeBody}
        {contextMenuUi}
      </>
    );
  }

  return (
    <div className="border-b border-[#333] p-3">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-[#888]">
          Project Explorer
        </h2>
      </div>
      {toolbar}
      {treeBody}
      {contextMenuUi}
    </div>
  );
}

function findNodeById(root: ProjectNode, id: string): ProjectNode | null {
  if (root.id === id) return root;
  for (const child of root.children) {
    const found = findNodeById(child, id);
    if (found) return found;
  }
  return null;
}
