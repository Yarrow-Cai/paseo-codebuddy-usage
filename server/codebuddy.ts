import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  hashAccountKey,
  toneFromUsedPct,
  usedPctOf,
  windowFromUsedPct,
  type UsageAccount,
  type UsageReport,
  type UsageScope,
} from "@getpaseo/plugin/server/usage";

/** File name of the login store written by the CodeBuddy IDE extension. */
const AUTH_FILE = "Tencent-Cloud.coding-copilot.info";

const DEFAULT_CN_API_BASE = "https://www.workbuddy.cn";
const DEFAULT_INTL_API_BASE = "https://www.workbuddy.ai";

interface CodeBuddyAuth {
  accessToken?: string;
  expiresAt?: number;
  domain?: string;
}

interface CodeBuddyStore {
  account?: { uid?: string; nickname?: string };
  auth?: CodeBuddyAuth;
}

interface ResourceAccount {
  PackageCode?: string;
  PackageName?: string;
  CapacityUnit?: string;
  CycleCapacityRemainPrecise?: string | number;
  CycleCapacitySizePrecise?: string | number;
  CycleCapacityRemain?: string | number;
  CycleCapacitySize?: string | number;
  CapacityRemainPrecise?: string | number;
  CapacitySizePrecise?: string | number;
  CapacityRemain?: string | number;
  CapacitySize?: string | number;
  CycleEndTime?: string;
  ExpiredTime?: string;
}

interface UserResourceResponse {
  code?: number;
  msg?: string;
  data?: {
    Response?: {
      Data?: {
        Accounts?: ResourceAccount[];
      };
    };
  };
}

export interface UsageInput {
  path: string;
  accountKey: string;
}

/** Candidate login store paths for the CodeBuddy IDE extension on this machine. */
function authStoreCandidates(): string[] {
  const override = process.env.CODEBUDDY_AUTH_STORE?.trim();
  if (override) return [override];

  const home = os.homedir();
  if (process.platform === "darwin") {
    return [
      path.join(
        home,
        "Library",
        "Application Support",
        "CodeBuddyExtension",
        "Data",
        "Public",
        "auth",
        AUTH_FILE,
      ),
    ];
  }
  if (process.platform === "win32") {
    const localAppData = process.env.LOCALAPPDATA ?? path.join(home, "AppData", "Local");
    return [path.join(localAppData, "CodeBuddyExtension", "Data", "Public", "auth", AUTH_FILE)];
  }
  const dataHome = process.env.XDG_DATA_HOME ?? path.join(home, ".local", "share");
  return [path.join(dataHome, "CodeBuddyExtension", "Data", "Public", "auth", AUTH_FILE)];
}

async function readStore(storePath: string): Promise<CodeBuddyStore> {
  const raw = await fs.readFile(storePath, "utf8");
  const parsed: unknown = JSON.parse(raw);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("CodeBuddy login store is not a JSON object");
  }
  const store = parsed as CodeBuddyStore;
  if (!store.auth || typeof store.auth !== "object" || !store.auth.accessToken) {
    throw new Error("CodeBuddy login store has no access token");
  }
  return store;
}

export async function discover(scope: UsageScope): Promise<UsageAccount[]> {
  if (scope.kind !== "global") return [];

  for (const storePath of authStoreCandidates()) {
    let store: CodeBuddyStore;
    try {
      store = await readStore(storePath);
    } catch {
      continue;
    }
    const token = store.auth?.accessToken;
    if (!token) continue;

    const uid = store.account?.uid?.trim() || "default";
    const accountKey = hashAccountKey(`codebuddy:${uid}`);
    return [
      {
        key: accountKey,
        label: "CodeBuddy",
        harness: "CodeBuddy",
        input: { path: storePath, accountKey },
      },
    ];
  }
  return [];
}

/** Token expiry from the store timestamp, the JWT exp claim, or both (earliest wins). */
function tokenExpiresAt(auth: CodeBuddyAuth): number | null {
  let expiresAt: number | null =
    typeof auth.expiresAt === "number" && Number.isFinite(auth.expiresAt) ? auth.expiresAt : null;

  const token = auth.accessToken;
  if (token) {
    const payload = token.split(".")[1];
    if (payload) {
      try {
        const decoded: unknown = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
        const exp =
          decoded && typeof decoded === "object"
            ? (decoded as { exp?: unknown }).exp
            : undefined;
        if (typeof exp === "number" && Number.isFinite(exp)) {
          const jwtExpiresAt = exp * 1000;
          expiresAt = expiresAt === null ? jwtExpiresAt : Math.min(expiresAt, jwtExpiresAt);
        }
      } catch {
        // A malformed JWT payload is not fatal; fall back to the store timestamp.
      }
    }
  }
  return expiresAt;
}

function apiBaseFor(auth: CodeBuddyAuth): string {
  const override = process.env.CODEBUDDY_USAGE_API_BASE?.trim();
  if (override) return override.replace(/\/+$/, "");
  const domain = (auth.domain ?? "").toLowerCase();
  if (domain.endsWith(".ai") || domain.includes("workbuddy.ai")) return DEFAULT_INTL_API_BASE;
  return DEFAULT_CN_API_BASE;
}

function numberOrNull(value: string | number | undefined): number | null {
  if (value === undefined || value === null) return null;
  const parsed = typeof value === "number" ? value : Number.parseFloat(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function formatNumber(value: number): string {
  return round2(value).toLocaleString("en-US", { maximumFractionDigits: 2 });
}

function shortDate(value: string | undefined): string | null {
  if (!value) return null;
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(value.trim());
  return match ? match[1] : null;
}

function retryAtFrom(response: Response): string | undefined {
  const header = response.headers.get("retry-after");
  if (!header) return undefined;
  const seconds = Number(header);
  if (Number.isFinite(seconds) && seconds > 0) {
    return new Date(Date.now() + seconds * 1000).toISOString();
  }
  const date = Date.parse(header);
  if (Number.isFinite(date) && date > Date.now()) return new Date(date).toISOString();
  return undefined;
}

export async function fetchReport(input: UsageInput): Promise<UsageReport> {
  // Re-read the store on every fetch so token rotations by the CodeBuddy client take effect.
  const store = await readStore(input.path);
  const auth = store.auth;
  if (!auth?.accessToken) throw new Error("CodeBuddy login store has no access token");

  const uid = store.account?.uid?.trim() || "default";
  if (hashAccountKey(`codebuddy:${uid}`) !== input.accountKey) {
    throw new Error("CodeBuddy login changed to another account");
  }

  const expiresAt = tokenExpiresAt(auth);
  if (expiresAt !== null && expiresAt <= Date.now()) {
    return {
      status: "unavailable",
      problem: {
        kind: "expired",
        expiresAt: new Date(expiresAt).toISOString(),
        refreshedBy: "codebuddy",
      },
    };
  }

  const apiBase = apiBaseFor(auth);
  const startedAt = Date.now();
  let response: Response;
  try {
    response = await fetch(`${apiBase}/billing/meter/get-user-resource`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${auth.accessToken}`,
        accept: "application/json, text/plain, */*",
        "content-type": "application/json",
        origin: apiBase,
        referer: `${apiBase}/profile/plans-usage`,
        "x-client-platform": "web",
        "user-agent":
          "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/153.0.0.0 Safari/537.36",
      },
      body: JSON.stringify({
        PageNumber: 1,
        PageSize: 200,
        ProductCode: "p_tcaca",
        Status: [0, 3],
        OnlyValidPeriod: true,
        PackageCodes: [],
        NeedInUsage: true,
      }),
      signal: AbortSignal.timeout(15_000),
    });
  } catch (error) {
    const reason = error instanceof Error ? error.name : "request failed";
    return { status: "error", error: `Could not reach the CodeBuddy billing service (${reason})` };
  }

  if (response.status === 401 || response.status === 403) {
    return {
      status: "unavailable",
      problem: { kind: "rejected", status: response.status, refreshedBy: "codebuddy" },
    };
  }
  if (!response.ok) {
    return {
      status: "error",
      error: `CodeBuddy billing service returned HTTP ${response.status}`,
      retryAt: response.status === 429 ? retryAtFrom(response) : undefined,
    };
  }

  let payload: UserResourceResponse;
  try {
    payload = (await response.json()) as UserResourceResponse;
  } catch {
    return { status: "error", error: "CodeBuddy billing service returned invalid JSON" };
  }
  if (typeof payload.code === "number" && payload.code !== 0) {
    const message = typeof payload.msg === "string" ? payload.msg.slice(0, 120) : "request failed";
    return { status: "error", error: `CodeBuddy billing error ${payload.code}: ${message}` };
  }

  const accounts = payload.data?.Response?.Data?.Accounts ?? [];
  let remaining = 0;
  let limit = 0;
  const details: NonNullable<Extract<UsageReport, { status: "available" }>["details"]> = [];

  accounts.forEach((account, index) => {
    // Credits and cloud-service resource points (unit "point") are separate pools.
    if (account.CapacityUnit && account.CapacityUnit !== "credits") return;

    // Prefer the current cycle's fields; only fall back to the non-cycle totals when
    // the response carries no cycle data at all. Mixing the two overstates a used-up package.
    const cycleRemain =
      numberOrNull(account.CycleCapacityRemainPrecise) ??
      numberOrNull(account.CycleCapacityRemain);
    const cycleSize =
      numberOrNull(account.CycleCapacitySizePrecise) ?? numberOrNull(account.CycleCapacitySize);
    const hasCycle = cycleRemain !== null || cycleSize !== null;
    const accountRemain = hasCycle
      ? (cycleRemain ?? 0)
      : (numberOrNull(account.CapacityRemainPrecise) ?? numberOrNull(account.CapacityRemain) ?? 0);
    const accountSize = hasCycle
      ? (cycleSize ?? 0)
      : (numberOrNull(account.CapacitySizePrecise) ?? numberOrNull(account.CapacitySize) ?? 0);
    const safeRemain = Math.max(0, accountRemain);
    const safeSize = Math.max(accountSize, safeRemain);

    remaining += safeRemain;
    limit += safeSize;

    const end = shortDate(account.CycleEndTime ?? account.ExpiredTime);
    const name = account.PackageName?.trim() || account.PackageCode?.trim() || `Package ${index + 1}`;
    details.push({
      id: `${account.PackageCode ?? "package"}-${index}`,
      label: name,
      value: end
        ? `${formatNumber(safeRemain)} / ${formatNumber(safeSize)} · ends ${end}`
        : `${formatNumber(safeRemain)} / ${formatNumber(safeSize)}`,
      tone: safeRemain > 0 ? "default" : "warning",
    });
  });

  const used = Math.max(0, limit - remaining);
  const usedPct = usedPctOf(used, limit);
  const tone = toneFromUsedPct(usedPct);

  return {
    status: "available",
    observedAt: new Date(startedAt).toISOString(),
    windows:
      usedPct === null
        ? []
        : [
            windowFromUsedPct({
              id: "credits_cycle",
              label: "Credits",
              shortLabel: "cr",
              summary: true,
              utilizationPct: usedPct,
              tone,
            }),
          ],
    balances: [
      {
        id: "credits",
        label: "Credits used",
        shortLabel: "cr",
        used: round2(used),
        remaining: round2(remaining),
        limit: round2(limit),
        unit: "credits",
        tone,
      },
    ],
    details,
  };
}
