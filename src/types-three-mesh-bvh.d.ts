declare module 'three-mesh-bvh/src/workers/GenerateMeshBVHWorker.js' {
  export class GenerateMeshBVHWorker {
    constructor();
    generate(geometry: unknown, options?: unknown): Promise<unknown>;
    dispose(): void;
  }
}
