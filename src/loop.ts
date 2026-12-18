import type { Logger } from '@nestjs/common';

// Never overlaps itself. A task that returns 'more' runs again straight away.
export class Loop {
  private timer?: NodeJS.Timeout;
  private stopped = false;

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
    } catch (error) {
      this.logger.error((error as Error).message, (error as Error).stack);
    }
    this.schedule(delay);
  }
}
