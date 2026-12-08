import { Logger } from '@nestjs/common';

export enum CircuitState {
  CLOSED = 'CLOSED',
  OPEN = 'OPEN',
  HALF_OPEN = 'HALF_OPEN',
}

export class CircuitBreaker {
  private readonly logger = new Logger(CircuitBreaker.name);
  private state: CircuitState = CircuitState.CLOSED;
  private failureCount = 0;
  private lastFailureTime = 0;
  private readonly failureThreshold: number;
  private readonly cooldownPeriodMs: number;

  constructor(failureThreshold = 3, cooldownPeriodMs = 60000) {
    this.failureThreshold = failureThreshold;
    this.cooldownPeriodMs = cooldownPeriodMs;
  }

  getState(): CircuitState {
    if (this.state === CircuitState.OPEN) {
      const now = Date.now();
      if (now - this.lastFailureTime > this.cooldownPeriodMs) {
        this.state = CircuitState.HALF_OPEN;
        this.logger.log('Circuit breaker entered HALF_OPEN state. Testing connection...');
      }
    }
    return this.state;
  }

  async execute<T>(
    primaryFn: () => Promise<T>,
    fallbackFn: () => Promise<T>,
  ): Promise<{ result: T; isFallback: boolean }> {
    const currentState = this.getState();

    if (currentState === CircuitState.OPEN) {
      this.logger.warn('Circuit breaker is OPEN. Bypassing primary call, executing fallback immediately.');
      const fallbackResult = await fallbackFn();
      return { result: fallbackResult, isFallback: true };
    }

    try {
      const primaryResult = await primaryFn();
      this.onSuccess();
      return { result: primaryResult, isFallback: false };
    } catch (err) {
      this.onFailure(err);
      this.logger.warn('Primary execution failed. Executing fallback matrix.', err);
      const fallbackResult = await fallbackFn();
      return { result: fallbackResult, isFallback: true };
    }
  }

  private onSuccess(): void {
    if (this.state === CircuitState.HALF_OPEN) {
      this.logger.log('Half-open probe succeeded. Closing circuit breaker.');
    }
    this.failureCount = 0;
    this.state = CircuitState.CLOSED;
  }

  private onFailure(error: unknown): void {
    this.failureCount++;
    this.lastFailureTime = Date.now();
    this.logger.warn(`Failure count: ${this.failureCount}/${this.failureThreshold} (Error: ${error instanceof Error ? error.message : error})`);

    if (this.failureCount >= this.failureThreshold) {
      this.state = CircuitState.OPEN;
      this.logger.error(`Circuit breaker TRIP to OPEN! All requests will use fallback for ${this.cooldownPeriodMs / 1000}s.`);
    }
  }
}