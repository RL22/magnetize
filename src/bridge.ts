// Blocking localhost browser bridge for desktop/agent sessions.
// Starts the local server, opens the browser, and resolves when the user submits from the page.
import { spawn } from 'node:child_process';
import { serve, type ReviewerDeps } from './serve';

export type BridgeRoute = '/onboarding' | '/review';

export type BridgeSubmission =
  | { kind: 'onboarding.submitted'; kitName: string; kitDir: string; url?: string; sampleCount: number }
  | { kind: 'review.intake'; storyId: string; audience: string; goal: string }
  | { kind: 'review.revise'; storyId: string; agent: string; feedback: string }
  | { kind: 'review.approved'; storyId: string; exported: boolean };

export type BridgeOptions = {
  root: string;
  route: BridgeRoute;
  storyId?: string;
  port?: number;
  open?: boolean;
  timeoutMs?: number;
  reviewerDeps?: Partial<ReviewerDeps>;
  onReady?: (url: string) => void;
};

export function openBrowser(url: string): void {
  if (process.env.MAGNETIZE_NO_OPEN === '1') return;
  const cmd = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'cmd' : 'xdg-open';
  const args = process.platform === 'win32' ? ['/c', 'start', '', url] : [url];
  try {
    const child = spawn(cmd, args, { stdio: 'ignore', detached: true });
    child.unref();
  } catch {
    // Non-fatal: URL is still printed to stderr/caller.
  }
}

export async function runBridge(options: BridgeOptions): Promise<BridgeSubmission> {
  const { root, route, storyId, port = 0, open = true, timeoutMs = 30 * 60 * 1000, reviewerDeps = {}, onReady } = options;

  let resolveSubmission!: (payload: BridgeSubmission) => void;
  let rejectSubmission!: (error: Error) => void;
  const done = new Promise<BridgeSubmission>((resolve, reject) => {
    resolveSubmission = resolve;
    rejectSubmission = reject;
  });

  const server = serve(root, port, reviewerDeps, {
    onBridgeSubmit(payload: BridgeSubmission) {
      resolveSubmission(payload);
    },
  });

  const targetUrl = new URL(route, server.url);
  if (storyId) targetUrl.searchParams.set('story', storyId);
  const fullUrl = targetUrl.toString();

  onReady?.(fullUrl);
  if (open) openBrowser(fullUrl);

  const timer = setTimeout(() => {
    rejectSubmission(new Error(`bridge timed out after ${Math.round(timeoutMs / 1000)}s`));
  }, timeoutMs);

  try {
    const result = await done;
    // Allow the HTTP 200 response to flush to the browser before closing.
    await Bun.sleep(100);
    return result;
  } finally {
    clearTimeout(timer);
    await server.stop();
  }
}
