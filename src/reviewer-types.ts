// Shared contract for the cross-provider reviewer (docs/agent-contracts.md). Implementations: reviewer-detect.ts, reviewer.ts.
export const PROVIDERS = ['claude', 'codex', 'agy'] as const;
export type Provider = (typeof PROVIDERS)[number];
export const KINDS = ['support', 'voice', 'hook', 'redundancy', 'consistency', 'fit'] as const;
export type Kind = (typeof KINDS)[number];

// What magnetize can see about one provider on this computer. Never holds a secret value.
export type Probe = {
  provider: Provider;
  installed: boolean;
  signedIn: boolean | 'unknown';
  billing: 'subscription' | 'api-key' | 'unknown'; // which one the CLI will use right now
  envKeys: string[]; // NAMES of API-key environment variables that are set, never their values
  action: 'ready' | 'sign-in' | 'install'; // what the page card offers
  note: string; // one plain sentence for the user
};

export type Pairing = { reviewer: Provider; sameProvider: boolean; reason: string } | null;

export type Finding = { jobId: string; slot: string; kind: Kind; message: string };

export type ReviewFile = {
  copyHash: string; // hash of the writer's copy.md this review belongs to
  writer: Provider;
  reviewer: Provider;
  sameProvider: boolean;
  at: string;
  status: 'ok' | 'unavailable';
  reason?: string; // plain words when unavailable: signed out, quota hit, offline, timed out, no reviewer
  findings: Finding[];
};
