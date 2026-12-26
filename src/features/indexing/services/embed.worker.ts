import { env, pipeline, type FeatureExtractionPipeline } from '@huggingface/transformers'

type WorkerRequest =
  | { id: number; type: 'prepare' }
  | { id: number; type: 'embed'; text: string }

type WorkerResponse =
  | { id: number; type: 'ready' }
  | { id: number; type: 'vector'; vector: Float32Array }
  | { id: number; type: 'error'; message: string }

let encoderPromise: Promise<FeatureExtractionPipeline> | undefined

async function getEncoder(): Promise<FeatureExtractionPipeline> {
  if (!encoderPromise) {
    encoderPromise = (async () => {
      env.useBrowserCache = false
      env.allowLocalModels = true
      env.allowRemoteModels = false
      env.localModelPath = import.meta.env.BASE_URL + 'models/'
      env.backends.onnx.wasm!.wasmPaths = {
        wasm: new URL(
          '../../../../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.jsep.wasm',
          import.meta.url,
        ).href,
      }
      const createPipeline = pipeline as (
        task: 'feature-extraction',
        model: string,
        options: { dtype: 'q8'; local_files_only: boolean },
      ) => Promise<FeatureExtractionPipeline>
      return createPipeline('feature-extraction', 'multilingual-e5-small', {
        dtype: 'q8',
        local_files_only: true,
      })
    })().catch((error) => {
      encoderPromise = undefined
      throw error
    })
  }
  return encoderPromise
}

self.addEventListener('message', async (event: MessageEvent<WorkerRequest>) => {
  const message = event.data
  try {
    const encoder = await getEncoder()
    if (message.type === 'prepare') {
      const reply: WorkerResponse = { id: message.id, type: 'ready' }
      self.postMessage(reply)
      return
    }

    const output = await encoder(message.text, { pooling: 'mean', normalize: true })
    const vector = new Float32Array(output.data as Float32Array)
    const reply: WorkerResponse = { id: message.id, type: 'vector', vector }
    self.postMessage(reply, { transfer: [vector.buffer] })
  } catch (error) {
    console.error(error)
    const reply: WorkerResponse = {
      id: message.id,
      type: 'error',
      message: 'Не удалось запустить модель. Проверьте файлы модели на сайте.',
    }
    self.postMessage(reply)
  }
})
