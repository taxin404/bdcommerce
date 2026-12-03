import type { SnapshotBucket } from '../../src/lib/snapshot';

interface StoredObject {
  body: string;
  uploaded: Date;
}

/** Minimal in-memory R2 bucket for snapshot tests. */
export class FakeSnapshotBucket implements SnapshotBucket {
  readonly objects = new Map<string, StoredObject>();
  failReads = false;
  private clock = 1_000_000;

  async get(key: string): Promise<{ text(): Promise<string> } | null> {
    if (this.failReads) throw new Error('R2 unavailable');
    const object = this.objects.get(key);
    if (!object) return null;
    return { text: async () => object.body };
  }

  async put(key: string, value: string): Promise<unknown> {
    this.clock += 1;
    this.objects.set(key, { body: value, uploaded: new Date(this.clock) });
    return { key };
  }

  async delete(key: string): Promise<unknown> {
    this.objects.delete(key);
    return true;
  }

  async list(options: {
    prefix: string;
    limit?: number;
  }): Promise<{ objects: Array<{ key: string; uploaded?: Date }> }> {
    const objects = [...this.objects.entries()]
      .filter(([key]) => key.startsWith(options.prefix))
      .sort(([, first], [, second]) => second.uploaded.getTime() - first.uploaded.getTime())
      .slice(0, options.limit ?? 1000)
      .map(([key, object]) => ({ key, uploaded: object.uploaded }));
    return { objects };
  }
}
