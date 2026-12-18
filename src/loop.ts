import type { Logger } from '@nestjs/common';

const MAX_BACKOFF_MS = 5 * 60_000;

// Never overlaps itself. A task that returns 'more' runs again straight away;
// consecutive failures back off so a rate-limited RPC gets room to recover.
export class Loop {
  private timer?: NodeJS.Timeout;
  private stopped = false;
  private failures = 0;

  constructor(
    private readonly task: () => Promise<'more' | void>,
    private readonly intervalMs: number,
    private readonly logger: Logger,
  ) {
    this.schedule(0);
  }

  stop() {
    this.stopped = true;
    clearTimeout(this.timer);
  }

  private schedule(delay: number) {
    if (this.stopped) return;
    this.timer = setTimeout(() => void this.run(), delay);
  }

  private async run() {
    let delay = this.intervalMs;
    try {
      if ((await this.task()) === 'more') delay = 0;
      this.failures = 0;
    } catch (error) {
      this.failures += 1;
      delay = Math.min(this.intervalMs * 2 ** this.failures, MAX_BACKOFF_MS);
      this.logger.error(`${(error as Error).message.slice(0, 300)} (retrying in ${Math.round(delay / 1000)}s)`);
    }
    this.schedule(delay);
  }
}
