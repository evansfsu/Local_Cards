import crypto from 'crypto';

const ALGO_VERSION = '1.0.0';

export function getAlgoVersion(): string {
  return ALGO_VERSION;
}

/**
 * HMAC-SHA256(serverSeed, clientSeed:nonce:gameId:canonicalParams:algoVersion)
 * then use digest as deterministic byte stream for RNG.
 */
export function makeRng(
  serverSeed: string,
  clientSeed: string,
  nonce: number,
  gameId: string,
  canonicalParams: string,
  algoVersion: string
): RngStream {
  const msg = [clientSeed, String(nonce), gameId, canonicalParams, algoVersion].join(':');
  const hmac = crypto.createHmac('sha256', serverSeed).update(msg).digest();
  return new RngStream(hmac);
}

export class RngStream {
  private offset = 0;
  constructor(private buf: Buffer) {}

  /** Next 4 bytes as big-endian uint32 */
  nextU32(): number {
    const bytes = this.consume(4);
    return bytes.readUInt32BE(0);
  }

  /** Float in [0, 1) using 4 bytes */
  nextFloat01(): number {
    return this.nextU32() / (0xffff_ffff + 1);
  }

  /** Integer in [0, maxExclusive) using rejection sampling to avoid modulo bias */
  uniformInt(maxExclusive: number): number {
    if (maxExclusive <= 0) return 0;
    const limit = 0xffff_ffff - (0xffff_ffff % maxExclusive);
    let v: number;
    do {
      v = this.nextU32();
    } while (v >= limit);
    return v % maxExclusive;
  }

  /** One random bit (0 or 1) */
  nextBit(): number {
    const b = this.consume(1)[0];
    return (b >> 7) & 1;
  }

  private consume(n: number): Buffer {
    if (this.offset + n > this.buf.length) {
      const extra = crypto.createHash('sha256').update(this.buf).digest();
      this.buf = Buffer.concat([this.buf, extra]);
    }
    const slice = this.buf.subarray(this.offset, this.offset + n);
    this.offset += n;
    return slice;
  }
}

export function serverSeedHash(serverSeed: string): string {
  return crypto.createHash('sha256').update(serverSeed).digest('hex');
}

export function randomServerSeed(): string {
  return crypto.randomBytes(32).toString('hex');
}
