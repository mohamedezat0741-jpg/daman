export interface RuntimeEventRecord {
  id: string;
  type: string;
  payload: Record<string, unknown>;
  actorUserId: string | null;
  createdAt: string;
}

export class RuntimeEventRegistry {
  private readonly events: RuntimeEventRecord[] = [];

  register(event: RuntimeEventRecord) {
    this.events.unshift(event);
    if (this.events.length > 200) this.events.length = 200;
  }

  listRecent(limit = 100) {
    return this.events.slice(0, limit);
  }

  count() {
    return this.events.length;
  }
}
