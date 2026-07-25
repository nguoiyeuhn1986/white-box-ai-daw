/**
 * Phase 10.1 — Production deployment configuration for collaboration services.
 *
 * Core accepts a plain env record and never reads process.env directly.
 */

export const COLLABORATION_DEPLOYMENT_ENV_KEYS = {
  NODE_ID: "COLLAB_NODE_ID",
  ENVIRONMENT: "COLLAB_ENVIRONMENT",
  ALLOWED_ORIGINS: "COLLAB_ALLOWED_ORIGINS",
  PUBLIC_WS_URL: "COLLAB_PUBLIC_WS_URL",
  DATABASE_URL: "COLLAB_DATABASE_URL",
  REDIS_URL: "COLLAB_REDIS_URL",
  OIDC_ISSUER: "COLLAB_OIDC_ISSUER",
  OIDC_AUDIENCE: "COLLAB_OIDC_AUDIENCE",
  OPERATION_TIMEOUT_MS: "COLLAB_OPERATION_TIMEOUT_MS",
  CONNECTION_TIMEOUT_MS: "COLLAB_CONNECTION_TIMEOUT_MS",
  MAX_CONNECTIONS: "COLLAB_MAX_CONNECTIONS",
  MAX_ROOMS: "COLLAB_MAX_ROOMS",
  MAX_CLIENTS_PER_ROOM: "COLLAB_MAX_CLIENTS_PER_ROOM",
} as const;

export const COLLABORATION_DEPLOYMENT_DIAGNOSTIC_CODES = {
  DEPLOYMENT_NODE_ID_MISSING: "DEPLOYMENT_NODE_ID_MISSING",
  DEPLOYMENT_NODE_ID_INVALID: "DEPLOYMENT_NODE_ID_INVALID",
  DEPLOYMENT_ENVIRONMENT_MISSING: "DEPLOYMENT_ENVIRONMENT_MISSING",
  DEPLOYMENT_ENVIRONMENT_INVALID: "DEPLOYMENT_ENVIRONMENT_INVALID",
  DEPLOYMENT_ALLOWED_ORIGINS_MISSING: "DEPLOYMENT_ALLOWED_ORIGINS_MISSING",
  DEPLOYMENT_ALLOWED_ORIGIN_INVALID: "DEPLOYMENT_ALLOWED_ORIGIN_INVALID",
  DEPLOYMENT_ALLOWED_ORIGIN_INSECURE: "DEPLOYMENT_ALLOWED_ORIGIN_INSECURE",
  DEPLOYMENT_PUBLIC_WS_URL_MISSING: "DEPLOYMENT_PUBLIC_WS_URL_MISSING",
  DEPLOYMENT_PUBLIC_WS_URL_INVALID: "DEPLOYMENT_PUBLIC_WS_URL_INVALID",
  DEPLOYMENT_PUBLIC_WS_URL_INSECURE: "DEPLOYMENT_PUBLIC_WS_URL_INSECURE",
  DEPLOYMENT_DATABASE_URL_MISSING: "DEPLOYMENT_DATABASE_URL_MISSING",
  DEPLOYMENT_DATABASE_URL_INVALID: "DEPLOYMENT_DATABASE_URL_INVALID",
  DEPLOYMENT_REDIS_URL_MISSING: "DEPLOYMENT_REDIS_URL_MISSING",
  DEPLOYMENT_REDIS_URL_INVALID: "DEPLOYMENT_REDIS_URL_INVALID",
  DEPLOYMENT_OIDC_ISSUER_MISSING: "DEPLOYMENT_OIDC_ISSUER_MISSING",
  DEPLOYMENT_OIDC_ISSUER_INVALID: "DEPLOYMENT_OIDC_ISSUER_INVALID",
  DEPLOYMENT_OIDC_AUDIENCE_MISSING: "DEPLOYMENT_OIDC_AUDIENCE_MISSING",
  DEPLOYMENT_OIDC_AUDIENCE_INVALID: "DEPLOYMENT_OIDC_AUDIENCE_INVALID",
  DEPLOYMENT_TIMEOUT_INVALID: "DEPLOYMENT_TIMEOUT_INVALID",
  DEPLOYMENT_CAPACITY_INVALID: "DEPLOYMENT_CAPACITY_INVALID",
} as const;

export type CollaborationDeploymentEnvironment =
  | "development"
  | "staging"
  | "production";

export type DeploymentDiagnosticSeverity = "error" | "warning" | "info";

export type DeploymentDiagnostic = {
  readonly code: string;
  readonly severity: DeploymentDiagnosticSeverity;
  readonly message: string;
  readonly path: readonly string[];
};

export type CollaborationTimeoutPolicy = {
  readonly operationTimeoutMs: number;
  readonly connectionTimeoutMs: number;
};

export type CollaborationCapacityPolicy = {
  readonly maxConnections: number;
  readonly maxRooms: number;
  readonly maxClientsPerRoom: number;
};

export type CollaborationDeploymentConfig = {
  readonly nodeId: string;
  readonly environment: CollaborationDeploymentEnvironment;
  readonly allowedOrigins: readonly string[];
  readonly publicWebSocketUrl: string;
  readonly database: {
    readonly present: true;
    readonly scheme: "postgresql" | "postgres";
  };
  readonly redis: {
    readonly present: true;
    readonly scheme: "redis" | "rediss";
  };
  readonly oidc: {
    readonly issuer: string;
    readonly audience: string;
  };
  readonly timeouts: CollaborationTimeoutPolicy;
  readonly capacity: CollaborationCapacityPolicy;
};

export type DeploymentPreflightResult = {
  readonly ok: boolean;
  readonly config: CollaborationDeploymentConfig | null;
  readonly diagnostics: readonly DeploymentDiagnostic[];
};

const DEFAULT_OPERATION_TIMEOUT_MS = 30_000;
const DEFAULT_CONNECTION_TIMEOUT_MS = 10_000;
const DEFAULT_MAX_CONNECTIONS = 1_024;
const DEFAULT_MAX_ROOMS = 256;
const DEFAULT_MAX_CLIENTS_PER_ROOM = 32;

const LOCAL_HOSTNAMES = new Set(["localhost", "127.0.0.1", "::1"]);

function deploymentDiagnostic(
  code: string,
  severity: DeploymentDiagnosticSeverity,
  message: string,
  path: string[] = []
): DeploymentDiagnostic {
  return Object.freeze({
    code,
    severity,
    message,
    path: Object.freeze([...path]),
  });
}

function parsePositiveInt(
  value: string | undefined,
  fallback: number,
  path: string,
  diagnostics: DeploymentDiagnostic[]
): number {
  if (value === undefined || value.trim() === "") {
    return fallback;
  }
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    diagnostics.push(
      deploymentDiagnostic(
        COLLABORATION_DEPLOYMENT_DIAGNOSTIC_CODES.DEPLOYMENT_CAPACITY_INVALID,
        "error",
        `${path} must be a positive integer`,
        [path]
      )
    );
    return fallback;
  }
  return parsed;
}

function parseTimeoutMs(
  value: string | undefined,
  fallback: number,
  path: string,
  diagnostics: DeploymentDiagnostic[]
): number {
  if (value === undefined || value.trim() === "") {
    return fallback;
  }
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    diagnostics.push(
      deploymentDiagnostic(
        COLLABORATION_DEPLOYMENT_DIAGNOSTIC_CODES.DEPLOYMENT_TIMEOUT_INVALID,
        "error",
        `${path} must be a positive integer millisecond value`,
        [path]
      )
    );
    return fallback;
  }
  return parsed;
}

function isLocalHostname(hostname: string): boolean {
  return LOCAL_HOSTNAMES.has(hostname.toLowerCase());
}

function parseHttpOrigin(
  value: string,
  environment: CollaborationDeploymentEnvironment,
  index: number,
  diagnostics: DeploymentDiagnostic[]
): string | null {
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    diagnostics.push(
      deploymentDiagnostic(
        COLLABORATION_DEPLOYMENT_DIAGNOSTIC_CODES.DEPLOYMENT_ALLOWED_ORIGIN_INVALID,
        "error",
        `Allowed origin at index ${index} is not a valid URL`,
        [COLLABORATION_DEPLOYMENT_ENV_KEYS.ALLOWED_ORIGINS, String(index)]
      )
    );
    return null;
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    diagnostics.push(
      deploymentDiagnostic(
        COLLABORATION_DEPLOYMENT_DIAGNOSTIC_CODES.DEPLOYMENT_ALLOWED_ORIGIN_INVALID,
        "error",
        `Allowed origin at index ${index} must use http or https`,
        [COLLABORATION_DEPLOYMENT_ENV_KEYS.ALLOWED_ORIGINS, String(index)]
      )
    );
    return null;
  }

  if (environment === "production" && parsed.protocol !== "https:") {
    diagnostics.push(
      deploymentDiagnostic(
        COLLABORATION_DEPLOYMENT_DIAGNOSTIC_CODES.DEPLOYMENT_ALLOWED_ORIGIN_INSECURE,
        "error",
        "Production deployments require https:// allowed origins",
        [COLLABORATION_DEPLOYMENT_ENV_KEYS.ALLOWED_ORIGINS, String(index)]
      )
    );
    return null;
  }

  if (
    environment !== "production" &&
    parsed.protocol === "http:" &&
    !isLocalHostname(parsed.hostname)
  ) {
    diagnostics.push(
      deploymentDiagnostic(
        COLLABORATION_DEPLOYMENT_DIAGNOSTIC_CODES.DEPLOYMENT_ALLOWED_ORIGIN_INSECURE,
        "error",
        "Non-local http:// origins are not permitted outside production HTTPS policy",
        [COLLABORATION_DEPLOYMENT_ENV_KEYS.ALLOWED_ORIGINS, String(index)]
      )
    );
    return null;
  }

  return parsed.origin;
}

function parsePublicWebSocketUrl(
  value: string | undefined,
  environment: CollaborationDeploymentEnvironment,
  diagnostics: DeploymentDiagnostic[]
): string | null {
  if (!value || value.trim() === "") {
    diagnostics.push(
      deploymentDiagnostic(
        COLLABORATION_DEPLOYMENT_DIAGNOSTIC_CODES.DEPLOYMENT_PUBLIC_WS_URL_MISSING,
        "error",
        "Public WebSocket URL is required",
        [COLLABORATION_DEPLOYMENT_ENV_KEYS.PUBLIC_WS_URL]
      )
    );
    return null;
  }

  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    diagnostics.push(
      deploymentDiagnostic(
        COLLABORATION_DEPLOYMENT_DIAGNOSTIC_CODES.DEPLOYMENT_PUBLIC_WS_URL_INVALID,
        "error",
        "Public WebSocket URL is not a valid URL",
        [COLLABORATION_DEPLOYMENT_ENV_KEYS.PUBLIC_WS_URL]
      )
    );
    return null;
  }

  if (environment === "production") {
    if (parsed.protocol !== "wss:") {
      diagnostics.push(
        deploymentDiagnostic(
          COLLABORATION_DEPLOYMENT_DIAGNOSTIC_CODES.DEPLOYMENT_PUBLIC_WS_URL_INSECURE,
          "error",
          "Production deployments require a wss:// public WebSocket URL",
          [COLLABORATION_DEPLOYMENT_ENV_KEYS.PUBLIC_WS_URL]
        )
      );
      return null;
    }
    return parsed.toString();
  }

  if (parsed.protocol === "wss:") {
    return parsed.toString();
  }

  if (parsed.protocol === "ws:" && isLocalHostname(parsed.hostname)) {
    return parsed.toString();
  }

  diagnostics.push(
    deploymentDiagnostic(
      COLLABORATION_DEPLOYMENT_DIAGNOSTIC_CODES.DEPLOYMENT_PUBLIC_WS_URL_INSECURE,
      "error",
      "ws:// is only permitted for localhost deployments",
      [COLLABORATION_DEPLOYMENT_ENV_KEYS.PUBLIC_WS_URL]
    )
  );
  return null;
}

function parseDatabasePresence(
  value: string | undefined,
  environment: CollaborationDeploymentEnvironment,
  diagnostics: DeploymentDiagnostic[]
): CollaborationDeploymentConfig["database"] | null {
  if (!value || value.trim() === "") {
    if (environment === "production") {
      diagnostics.push(
        deploymentDiagnostic(
          COLLABORATION_DEPLOYMENT_DIAGNOSTIC_CODES.DEPLOYMENT_DATABASE_URL_MISSING,
          "error",
          "PostgreSQL connection is required in production",
          [COLLABORATION_DEPLOYMENT_ENV_KEYS.DATABASE_URL]
        )
      );
    } else {
      diagnostics.push(
        deploymentDiagnostic(
          COLLABORATION_DEPLOYMENT_DIAGNOSTIC_CODES.DEPLOYMENT_DATABASE_URL_MISSING,
          "warning",
          "PostgreSQL connection is not configured",
          [COLLABORATION_DEPLOYMENT_ENV_KEYS.DATABASE_URL]
        )
      );
    }
    return null;
  }

  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    diagnostics.push(
      deploymentDiagnostic(
        COLLABORATION_DEPLOYMENT_DIAGNOSTIC_CODES.DEPLOYMENT_DATABASE_URL_INVALID,
        "error",
        "PostgreSQL connection URL is not valid",
        [COLLABORATION_DEPLOYMENT_ENV_KEYS.DATABASE_URL]
      )
    );
    return null;
  }

  if (parsed.protocol !== "postgresql:" && parsed.protocol !== "postgres:") {
    diagnostics.push(
      deploymentDiagnostic(
        COLLABORATION_DEPLOYMENT_DIAGNOSTIC_CODES.DEPLOYMENT_DATABASE_URL_INVALID,
        "error",
        "PostgreSQL connection must use postgres:// or postgresql://",
        [COLLABORATION_DEPLOYMENT_ENV_KEYS.DATABASE_URL]
      )
    );
    return null;
  }

  return Object.freeze({
    present: true as const,
    scheme: parsed.protocol === "postgres:" ? "postgres" : "postgresql",
  });
}

function parseRedisPresence(
  value: string | undefined,
  environment: CollaborationDeploymentEnvironment,
  diagnostics: DeploymentDiagnostic[]
): CollaborationDeploymentConfig["redis"] | null {
  if (!value || value.trim() === "") {
    if (environment === "production") {
      diagnostics.push(
        deploymentDiagnostic(
          COLLABORATION_DEPLOYMENT_DIAGNOSTIC_CODES.DEPLOYMENT_REDIS_URL_MISSING,
          "error",
          "Redis connection is required in production",
          [COLLABORATION_DEPLOYMENT_ENV_KEYS.REDIS_URL]
        )
      );
    } else {
      diagnostics.push(
        deploymentDiagnostic(
          COLLABORATION_DEPLOYMENT_DIAGNOSTIC_CODES.DEPLOYMENT_REDIS_URL_MISSING,
          "warning",
          "Redis connection is not configured",
          [COLLABORATION_DEPLOYMENT_ENV_KEYS.REDIS_URL]
        )
      );
    }
    return null;
  }

  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    diagnostics.push(
      deploymentDiagnostic(
        COLLABORATION_DEPLOYMENT_DIAGNOSTIC_CODES.DEPLOYMENT_REDIS_URL_INVALID,
        "error",
        "Redis connection URL is not valid",
        [COLLABORATION_DEPLOYMENT_ENV_KEYS.REDIS_URL]
      )
    );
    return null;
  }

  if (parsed.protocol !== "redis:" && parsed.protocol !== "rediss:") {
    diagnostics.push(
      deploymentDiagnostic(
        COLLABORATION_DEPLOYMENT_DIAGNOSTIC_CODES.DEPLOYMENT_REDIS_URL_INVALID,
        "error",
        "Redis connection must use redis:// or rediss://",
        [COLLABORATION_DEPLOYMENT_ENV_KEYS.REDIS_URL]
      )
    );
    return null;
  }

  if (environment === "production" && parsed.protocol !== "rediss:") {
    diagnostics.push(
      deploymentDiagnostic(
        COLLABORATION_DEPLOYMENT_DIAGNOSTIC_CODES.DEPLOYMENT_REDIS_URL_INVALID,
        "error",
        "Production deployments require rediss:// for Redis",
        [COLLABORATION_DEPLOYMENT_ENV_KEYS.REDIS_URL]
      )
    );
    return null;
  }

  return Object.freeze({
    present: true as const,
    scheme: parsed.protocol === "rediss:" ? "rediss" : "redis",
  });
}

function parseOidc(
  issuerValue: string | undefined,
  audienceValue: string | undefined,
  environment: CollaborationDeploymentEnvironment,
  diagnostics: DeploymentDiagnostic[]
): CollaborationDeploymentConfig["oidc"] | null {
  const issuerRequired =
    environment === "production" || environment === "staging";
  const audienceRequired =
    environment === "production" || environment === "staging";

  if (!issuerValue || issuerValue.trim() === "") {
    if (issuerRequired) {
      diagnostics.push(
        deploymentDiagnostic(
          COLLABORATION_DEPLOYMENT_DIAGNOSTIC_CODES.DEPLOYMENT_OIDC_ISSUER_MISSING,
          "error",
          "OIDC issuer is required",
          [COLLABORATION_DEPLOYMENT_ENV_KEYS.OIDC_ISSUER]
        )
      );
    }
  } else {
    try {
      const issuer = new URL(issuerValue);
      if (environment === "production" && issuer.protocol !== "https:") {
        diagnostics.push(
          deploymentDiagnostic(
            COLLABORATION_DEPLOYMENT_DIAGNOSTIC_CODES.DEPLOYMENT_OIDC_ISSUER_INVALID,
            "error",
            "Production OIDC issuer must use https://",
            [COLLABORATION_DEPLOYMENT_ENV_KEYS.OIDC_ISSUER]
          )
        );
      }
    } catch {
      diagnostics.push(
        deploymentDiagnostic(
          COLLABORATION_DEPLOYMENT_DIAGNOSTIC_CODES.DEPLOYMENT_OIDC_ISSUER_INVALID,
          "error",
          "OIDC issuer is not a valid URL",
          [COLLABORATION_DEPLOYMENT_ENV_KEYS.OIDC_ISSUER]
        )
      );
    }
  }

  if (!audienceValue || audienceValue.trim() === "") {
    if (audienceRequired) {
      diagnostics.push(
        deploymentDiagnostic(
          COLLABORATION_DEPLOYMENT_DIAGNOSTIC_CODES.DEPLOYMENT_OIDC_AUDIENCE_MISSING,
          "error",
          "OIDC audience is required",
          [COLLABORATION_DEPLOYMENT_ENV_KEYS.OIDC_AUDIENCE]
        )
      );
    }
  }

  const hasIssuerError = diagnostics.some(
    (entry) =>
      entry.path[0] === COLLABORATION_DEPLOYMENT_ENV_KEYS.OIDC_ISSUER &&
      entry.severity === "error"
  );
  const hasAudienceError = diagnostics.some(
    (entry) =>
      entry.path[0] === COLLABORATION_DEPLOYMENT_ENV_KEYS.OIDC_AUDIENCE &&
      entry.severity === "error"
  );

  if (hasIssuerError || hasAudienceError || !issuerValue || !audienceValue) {
    if (issuerRequired || audienceRequired) {
      return null;
    }
    return Object.freeze({
      issuer: issuerValue?.trim() || "http://localhost/oidc",
      audience: audienceValue?.trim() || "collaboration-dev",
    });
  }

  return Object.freeze({
    issuer: issuerValue.trim(),
    audience: audienceValue.trim(),
  });
}

function parseEnvironment(
  value: string | undefined,
  diagnostics: DeploymentDiagnostic[]
): CollaborationDeploymentEnvironment | null {
  if (!value || value.trim() === "") {
    diagnostics.push(
      deploymentDiagnostic(
        COLLABORATION_DEPLOYMENT_DIAGNOSTIC_CODES.DEPLOYMENT_ENVIRONMENT_MISSING,
        "error",
        "Deployment environment is required",
        [COLLABORATION_DEPLOYMENT_ENV_KEYS.ENVIRONMENT]
      )
    );
    return null;
  }

  if (value === "development" || value === "staging" || value === "production") {
    return value;
  }

  diagnostics.push(
    deploymentDiagnostic(
      COLLABORATION_DEPLOYMENT_DIAGNOSTIC_CODES.DEPLOYMENT_ENVIRONMENT_INVALID,
      "error",
      "Deployment environment must be development, staging, or production",
      [COLLABORATION_DEPLOYMENT_ENV_KEYS.ENVIRONMENT]
    )
  );
  return null;
}

function parseNodeId(
  value: string | undefined,
  diagnostics: DeploymentDiagnostic[]
): string | null {
  if (!value || value.trim() === "") {
    diagnostics.push(
      deploymentDiagnostic(
        COLLABORATION_DEPLOYMENT_DIAGNOSTIC_CODES.DEPLOYMENT_NODE_ID_MISSING,
        "error",
        "Collaboration node id is required",
        [COLLABORATION_DEPLOYMENT_ENV_KEYS.NODE_ID]
      )
    );
    return null;
  }

  const trimmed = value.trim();
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/.test(trimmed)) {
    diagnostics.push(
      deploymentDiagnostic(
        COLLABORATION_DEPLOYMENT_DIAGNOSTIC_CODES.DEPLOYMENT_NODE_ID_INVALID,
        "error",
        "Collaboration node id contains unsupported characters",
        [COLLABORATION_DEPLOYMENT_ENV_KEYS.NODE_ID]
      )
    );
    return null;
  }

  return trimmed;
}

function redactDiagnostics(
  diagnostics: readonly DeploymentDiagnostic[],
  env: Record<string, string | undefined>
): readonly DeploymentDiagnostic[] {
  const secretValues = [
    env[COLLABORATION_DEPLOYMENT_ENV_KEYS.DATABASE_URL],
    env[COLLABORATION_DEPLOYMENT_ENV_KEYS.REDIS_URL],
  ].filter((value): value is string => Boolean(value && value.trim()));

  return diagnostics.map((entry) => {
    let message = entry.message;
    for (const secret of secretValues) {
      if (message.includes(secret)) {
        message = message.split(secret).join("[redacted]");
      }
      const passwordMatch = secret.match(/:\/\/([^:]+):([^@]+)@/);
      if (passwordMatch?.[2] && message.includes(passwordMatch[2])) {
        message = message.split(passwordMatch[2]).join("[redacted]");
      }
    }
    return Object.freeze({
      ...entry,
      message,
      path: Object.freeze([...entry.path]),
    });
  });
}

export function runDeploymentPreflight(
  env: Record<string, string | undefined>
): DeploymentPreflightResult {
  const diagnostics: DeploymentDiagnostic[] = [];

  const environment = parseEnvironment(
    env[COLLABORATION_DEPLOYMENT_ENV_KEYS.ENVIRONMENT],
    diagnostics
  );
  const nodeId = parseNodeId(
    env[COLLABORATION_DEPLOYMENT_ENV_KEYS.NODE_ID],
    diagnostics
  );

  const originsRaw = env[COLLABORATION_DEPLOYMENT_ENV_KEYS.ALLOWED_ORIGINS];
  const allowedOrigins: string[] = [];
  if (!originsRaw || originsRaw.trim() === "") {
    diagnostics.push(
      deploymentDiagnostic(
        COLLABORATION_DEPLOYMENT_DIAGNOSTIC_CODES.DEPLOYMENT_ALLOWED_ORIGINS_MISSING,
        "error",
        "At least one allowed origin is required",
        [COLLABORATION_DEPLOYMENT_ENV_KEYS.ALLOWED_ORIGINS]
      )
    );
  } else if (environment) {
    originsRaw
      .split(",")
      .map((entry) => entry.trim())
      .filter(Boolean)
      .forEach((origin, index) => {
        const parsed = parseHttpOrigin(origin, environment, index, diagnostics);
        if (parsed) allowedOrigins.push(parsed);
      });
  }

  const publicWebSocketUrl =
    environment &&
    parsePublicWebSocketUrl(
      env[COLLABORATION_DEPLOYMENT_ENV_KEYS.PUBLIC_WS_URL],
      environment,
      diagnostics
    );

  const database =
    environment &&
    parseDatabasePresence(
      env[COLLABORATION_DEPLOYMENT_ENV_KEYS.DATABASE_URL],
      environment,
      diagnostics
    );

  const redis =
    environment &&
    parseRedisPresence(
      env[COLLABORATION_DEPLOYMENT_ENV_KEYS.REDIS_URL],
      environment,
      diagnostics
    );

  const oidc =
    environment &&
    parseOidc(
      env[COLLABORATION_DEPLOYMENT_ENV_KEYS.OIDC_ISSUER],
      env[COLLABORATION_DEPLOYMENT_ENV_KEYS.OIDC_AUDIENCE],
      environment,
      diagnostics
    );

  const operationTimeoutMs = parseTimeoutMs(
    env[COLLABORATION_DEPLOYMENT_ENV_KEYS.OPERATION_TIMEOUT_MS],
    DEFAULT_OPERATION_TIMEOUT_MS,
    COLLABORATION_DEPLOYMENT_ENV_KEYS.OPERATION_TIMEOUT_MS,
    diagnostics
  );
  const connectionTimeoutMs = parseTimeoutMs(
    env[COLLABORATION_DEPLOYMENT_ENV_KEYS.CONNECTION_TIMEOUT_MS],
    DEFAULT_CONNECTION_TIMEOUT_MS,
    COLLABORATION_DEPLOYMENT_ENV_KEYS.CONNECTION_TIMEOUT_MS,
    diagnostics
  );
  const maxConnections = parsePositiveInt(
    env[COLLABORATION_DEPLOYMENT_ENV_KEYS.MAX_CONNECTIONS],
    DEFAULT_MAX_CONNECTIONS,
    COLLABORATION_DEPLOYMENT_ENV_KEYS.MAX_CONNECTIONS,
    diagnostics
  );
  const maxRooms = parsePositiveInt(
    env[COLLABORATION_DEPLOYMENT_ENV_KEYS.MAX_ROOMS],
    DEFAULT_MAX_ROOMS,
    COLLABORATION_DEPLOYMENT_ENV_KEYS.MAX_ROOMS,
    diagnostics
  );
  const maxClientsPerRoom = parsePositiveInt(
    env[COLLABORATION_DEPLOYMENT_ENV_KEYS.MAX_CLIENTS_PER_ROOM],
    DEFAULT_MAX_CLIENTS_PER_ROOM,
    COLLABORATION_DEPLOYMENT_ENV_KEYS.MAX_CLIENTS_PER_ROOM,
    diagnostics
  );

  const hasErrors = diagnostics.some((entry) => entry.severity === "error");

  const canBuildConfig =
    !hasErrors &&
    Boolean(
      environment &&
        nodeId &&
        publicWebSocketUrl &&
        oidc &&
        allowedOrigins.length > 0 &&
        database &&
        redis
    );

  if (
    canBuildConfig &&
    environment &&
    nodeId &&
    publicWebSocketUrl &&
    oidc &&
    database &&
    redis
  ) {
    const config: CollaborationDeploymentConfig = Object.freeze({
      nodeId,
      environment,
      allowedOrigins: Object.freeze([...allowedOrigins]),
      publicWebSocketUrl,
      database,
      redis,
      oidc,
      timeouts: Object.freeze({
        operationTimeoutMs,
        connectionTimeoutMs,
      }),
      capacity: Object.freeze({
        maxConnections,
        maxRooms,
        maxClientsPerRoom,
      }),
    });

    return Object.freeze({
      ok: true,
      config,
      diagnostics: Object.freeze(redactDiagnostics(diagnostics, env)),
    });
  }

  return Object.freeze({
    ok: false,
    config: null,
    diagnostics: Object.freeze(redactDiagnostics(diagnostics, env)),
  });
}

export function parseDeploymentConfig(
  env: Record<string, string | undefined>
): DeploymentPreflightResult {
  return runDeploymentPreflight(env);
}
