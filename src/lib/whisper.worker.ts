/**
 * Whisper Web Worker
 * 在独立线程里跑 @xenova/transformers pipeline，避免主线程卡死。
 */

type XenovaRuntime = {
  pipeline: (
    task: "automatic-speech-recognition",
    model: string,
    options?: Record<string, unknown>
  ) => Promise<(audio: Float32Array, opts?: Record<string, unknown>) => Promise<unknown>>;
  env: { allowLocalModels: boolean; useBrowserCache: boolean };
};

let pipe: ((audio: Float32Array, opts?: Record<string, unknown>) => Promise<unknown>) | null = null;

self.addEventListener("message", async (e: MessageEvent) => {
  const { id, type, payload } = e.data as {
    id: number;
    type: "load" | "transcribe";
    payload: Record<string, unknown>;
  };

  try {
    if (type === "load") {
      const mod = await import("@xenova/transformers/dist/transformers.min.js");
      const runtime = mod as unknown as XenovaRuntime;
      runtime.env.allowLocalModels = false;
      runtime.env.useBrowserCache = true;
      pipe = await runtime.pipeline(
        "automatic-speech-recognition",
        payload.model as string,
        {
          progress_callback: (data: unknown) => {
            self.postMessage({ id, type: "progress", payload: data });
          },
        }
      );
      self.postMessage({ id, type: "loaded" });
    } else if (type === "transcribe") {
      if (!pipe) throw new Error("Pipeline not loaded");
      const audio = payload.audio as Float32Array;
      const opts = payload.opts as Record<string, unknown>;
      const result = await pipe(audio, opts);
      self.postMessage({ id, type: "result", payload: result });
    }
  } catch (err) {
    self.postMessage({
      id,
      type: "error",
      payload: { message: err instanceof Error ? err.message : String(err) },
    });
  }
});
