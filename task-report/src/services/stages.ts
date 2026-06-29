export class StageService {
  async preload(_groupId: string): Promise<void> {
    /* task.stages.get is not available via VibeCode entity API — skip */
  }

  async resolve(_groupId: string, stageId: string): Promise<string> {
    return `Стадия #${stageId}`;
  }
}
