export class DomainError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number = 400,
  ) {
    super(message);
    this.name = "DomainError";
  }
}

export class InvalidInputError extends DomainError {
  constructor(message: string) {
    super(message, 400);
    this.name = "InvalidInputError";
  }
}

export class DuplicateAgreementError extends DomainError {
  constructor(public readonly hash: string) {
    super(`Agreement hash ${hash} has already been submitted or anchored`, 409);
    this.name = "DuplicateAgreementError";
  }
}

export class SignatureVerificationError extends DomainError {
  constructor(message: string = "Invalid cryptographic signature") {
    super(message, 401);
    this.name = "SignatureVerificationError";
  }
}

export class BatchNotFoundError extends DomainError {
  constructor(public readonly identifier: string | number) {
    super(`Batch or agreement ${identifier} not found`, 404);
    this.name = "BatchNotFoundError";
  }
}

export class BlockchainRelayError extends DomainError {
  constructor(message: string) {
    super(`Blockchain transaction failed: ${message}`, 502);
    this.name = "BlockchainRelayError";
  }
}
