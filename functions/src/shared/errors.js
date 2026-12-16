export class PoisonMessageError extends Error {
  constructor(message) {
    super(message);
    this.name = 'PoisonMessageError';
    this.permanent = true;
  }
}

export class TransientError extends Error {
  constructor(message) {
    super(message);
    this.name = 'TransientError';
    this.permanent = false;
  }
}
