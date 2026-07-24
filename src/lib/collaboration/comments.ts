/**
 * Phase 8.7 — Review comment threads anchored to stable score identities.
 *
 * Comments are collaboration metadata. They do not alter notation, command
 * history, playback, export, or engraving revision.
 */

import {
  cloneCanonicalJson,
  deepFreezeCanonical,
} from "./canonicalJson";
import { roleHasCapability } from "./permissions";
import type {
  CollaborationActorId,
  CollaborationAnchor,
  CollaborationCommentId,
  CollaborationCommentThread,
  CollaborationCommentThreadId,
  CollaborationDiagnostic,
  CollaborationProjectId,
  CollaborationRole,
  CollaborationSessionPolicy,
} from "./types";
import { DEFAULT_COLLABORATION_SESSION_POLICY } from "./types";

export type CollaborationCommentState = Readonly<{
  threads: readonly CollaborationCommentThread[];
}>;

export type CollaborationCommentMutationResult = Readonly<{
  status: "applied" | "noop" | "rejected";
  state: CollaborationCommentState;
  diagnostics: readonly CollaborationDiagnostic[];
}>;

export function createCollaborationCommentState(
  threads: readonly CollaborationCommentThread[] = []
): CollaborationCommentState {
  return deepFreezeCanonical({
    threads: [...cloneCanonicalJson(threads)].sort((a, b) =>
      String(a.id).localeCompare(String(b.id))
    ),
  });
}

function normalizeBody(body: string, maximum: number): string {
  const normalized = body.replace(/\r\n?/g, "\n").trim();
  if (!normalized) throw new TypeError("Comment body cannot be empty");
  if (normalized.length > maximum) {
    throw new TypeError(`Comment body exceeds ${String(maximum)} characters`);
  }
  return normalized;
}

function normalizeAnchor(anchor: CollaborationAnchor): CollaborationAnchor {
  const entityIds = [...new Set(anchor.entityIds.filter(Boolean))].sort();
  const measureIds = [...new Set(anchor.measureIds.filter(Boolean))].sort();
  if (
    anchor.kind !== "project" &&
    entityIds.length === 0 &&
    measureIds.length === 0
  ) {
    throw new TypeError("Non-project comment anchor requires stable identities");
  }
  return deepFreezeCanonical({ kind: anchor.kind, entityIds, measureIds });
}

function rejected(
  state: CollaborationCommentState,
  code: string,
  message: string
): CollaborationCommentMutationResult {
  return {
    status: "rejected",
    state,
    diagnostics: [{ code, severity: "error", message }],
  };
}

export function createCollaborationCommentThread(input: {
  state: CollaborationCommentState;
  projectId: CollaborationProjectId;
  threadId: CollaborationCommentThreadId;
  commentId: CollaborationCommentId;
  actorId: CollaborationActorId;
  role: CollaborationRole;
  anchor: CollaborationAnchor;
  body: string;
  createdAtUnixMs: number;
  policy?: CollaborationSessionPolicy;
}): CollaborationCommentMutationResult {
  if (!roleHasCapability(input.role, "comment")) {
    return rejected(
      input.state,
      "COLLAB_COMMENT_PERMISSION_DENIED",
      "Role cannot create comments"
    );
  }
  if (input.state.threads.some((thread) => thread.id === input.threadId)) {
    return rejected(
      input.state,
      "COLLAB_COMMENT_THREAD_ID_DUPLICATE",
      "Comment thread id already exists"
    );
  }
  let body: string;
  let anchor: CollaborationAnchor;
  try {
    body = normalizeBody(
      input.body,
      (input.policy ?? DEFAULT_COLLABORATION_SESSION_POLICY).maxCommentLength
    );
    anchor = normalizeAnchor(input.anchor);
  } catch (error) {
    return rejected(
      input.state,
      "COLLAB_COMMENT_INVALID",
      error instanceof Error ? error.message : "Comment is invalid"
    );
  }
  const thread: CollaborationCommentThread = deepFreezeCanonical({
    id: input.threadId,
    projectId: input.projectId,
    anchor,
    messages: [
      {
        id: input.commentId,
        authorId: input.actorId,
        body,
        createdAtUnixMs: input.createdAtUnixMs,
      },
    ],
    status: "open",
    createdBy: input.actorId,
    createdAtUnixMs: input.createdAtUnixMs,
  });
  return {
    status: "applied",
    state: createCollaborationCommentState([...input.state.threads, thread]),
    diagnostics: [],
  };
}

export function replyToCollaborationCommentThread(input: {
  state: CollaborationCommentState;
  threadId: CollaborationCommentThreadId;
  commentId: CollaborationCommentId;
  actorId: CollaborationActorId;
  role: CollaborationRole;
  body: string;
  createdAtUnixMs: number;
  policy?: CollaborationSessionPolicy;
}): CollaborationCommentMutationResult {
  if (!roleHasCapability(input.role, "comment")) {
    return rejected(
      input.state,
      "COLLAB_COMMENT_PERMISSION_DENIED",
      "Role cannot reply to comments"
    );
  }
  const thread = input.state.threads.find(
    (candidate) => candidate.id === input.threadId
  );
  if (!thread) {
    return rejected(
      input.state,
      "COLLAB_COMMENT_THREAD_NOT_FOUND",
      "Comment thread was not found"
    );
  }
  if (thread.status === "resolved") {
    return rejected(
      input.state,
      "COLLAB_COMMENT_THREAD_RESOLVED",
      "Resolved thread must be reopened before replying"
    );
  }
  if (
    input.state.threads.some((candidate) =>
      candidate.messages.some((message) => message.id === input.commentId)
    )
  ) {
    return rejected(
      input.state,
      "COLLAB_COMMENT_ID_DUPLICATE",
      "Comment id already exists"
    );
  }
  let body: string;
  try {
    body = normalizeBody(
      input.body,
      (input.policy ?? DEFAULT_COLLABORATION_SESSION_POLICY).maxCommentLength
    );
  } catch (error) {
    return rejected(
      input.state,
      "COLLAB_COMMENT_INVALID",
      error instanceof Error ? error.message : "Comment is invalid"
    );
  }
  const threads = input.state.threads.map((candidate) =>
    candidate.id === input.threadId
      ? deepFreezeCanonical({
          ...candidate,
          messages: [
            ...candidate.messages,
            {
              id: input.commentId,
              authorId: input.actorId,
              body,
              createdAtUnixMs: input.createdAtUnixMs,
            },
          ],
        })
      : candidate
  );
  return {
    status: "applied",
    state: createCollaborationCommentState(threads),
    diagnostics: [],
  };
}

export function setCollaborationCommentThreadResolved(input: {
  state: CollaborationCommentState;
  threadId: CollaborationCommentThreadId;
  actorId: CollaborationActorId;
  role: CollaborationRole;
  resolved: boolean;
  changedAtUnixMs: number;
}): CollaborationCommentMutationResult {
  if (!roleHasCapability(input.role, "manageComments")) {
    return rejected(
      input.state,
      "COLLAB_COMMENT_RESOLUTION_PERMISSION_DENIED",
      "Role cannot resolve or reopen comment threads"
    );
  }
  const thread = input.state.threads.find(
    (candidate) => candidate.id === input.threadId
  );
  if (!thread) {
    return rejected(
      input.state,
      "COLLAB_COMMENT_THREAD_NOT_FOUND",
      "Comment thread was not found"
    );
  }
  const nextStatus = input.resolved ? "resolved" : "open";
  if (thread.status === nextStatus) {
    return { status: "noop", state: input.state, diagnostics: [] };
  }
  const threads = input.state.threads.map((candidate) => {
    if (candidate.id !== input.threadId) return candidate;
    if (input.resolved) {
      return deepFreezeCanonical({
        ...candidate,
        status: "resolved" as const,
        resolvedBy: input.actorId,
        resolvedAtUnixMs: input.changedAtUnixMs,
      });
    }
    const open = { ...candidate };
    delete open.resolvedBy;
    delete open.resolvedAtUnixMs;
    return deepFreezeCanonical({ ...open, status: "open" as const });
  });
  return {
    status: "applied",
    state: createCollaborationCommentState(threads),
    diagnostics: [],
  };
}

export function editCollaborationComment(input: {
  state: CollaborationCommentState;
  commentId: CollaborationCommentId;
  actorId: CollaborationActorId;
  role: CollaborationRole;
  body: string;
  editedAtUnixMs: number;
  policy?: CollaborationSessionPolicy;
}): CollaborationCommentMutationResult {
  const thread = input.state.threads.find((candidate) =>
    candidate.messages.some((message) => message.id === input.commentId)
  );
  const message = thread?.messages.find(
    (candidate) => candidate.id === input.commentId
  );
  if (!thread || !message) {
    return rejected(
      input.state,
      "COLLAB_COMMENT_NOT_FOUND",
      "Comment was not found"
    );
  }
  if (
    message.authorId !== input.actorId &&
    !roleHasCapability(input.role, "manageComments")
  ) {
    return rejected(
      input.state,
      "COLLAB_COMMENT_EDIT_PERMISSION_DENIED",
      "Only the author or a comment manager may edit this comment"
    );
  }
  let body: string;
  try {
    body = normalizeBody(
      input.body,
      (input.policy ?? DEFAULT_COLLABORATION_SESSION_POLICY).maxCommentLength
    );
  } catch (error) {
    return rejected(
      input.state,
      "COLLAB_COMMENT_INVALID",
      error instanceof Error ? error.message : "Comment is invalid"
    );
  }
  if (body === message.body) {
    return { status: "noop", state: input.state, diagnostics: [] };
  }
  const threads = input.state.threads.map((candidate) =>
    candidate.id === thread.id
      ? deepFreezeCanonical({
          ...candidate,
          messages: candidate.messages.map((item) =>
            item.id === input.commentId
              ? { ...item, body, editedAtUnixMs: input.editedAtUnixMs }
              : item
          ),
        })
      : candidate
  );
  return {
    status: "applied",
    state: createCollaborationCommentState(threads),
    diagnostics: [],
  };
}
