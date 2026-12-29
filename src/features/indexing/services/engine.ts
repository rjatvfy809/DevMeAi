import type { IndexedChunk, Passage } from '../../../types/index.ts'
import { ReadError, split } from './indexer.ts'
import { ensureAccess } from '../../../shared/lib/gate.ts'

type PendingRequest = {
  resolve: (value: Float32Array | void) => void
  reject: (reason: Error) => void
}

type WorkerResponse =
  | { id: number; type: 'ready' }
  | { id: number; type: 'vector'; vector: Float32Array }
  | { id: number; type: 'error'; message: string }

let worker: Worker | undefined
let modelReady = false
let nextRequestId = 1
const pending = new Map<number, PendingRequest>()

function resetWorker(reason: Error) {
  for (const request of pending.values()) {
    request.reject(reason)
  }
  pending.clear()
  worker?.terminate()
  worker = undefined
  modelReady = false
}

function getWorker(): Worker {
  if (worker) return worker

  const instance = new Worker(new URL('./embed.worker.ts', import.meta.url), {
    type: 'module',
  })

  instance.addEventListener('message', (event: MessageEvent<WorkerResponse>) => {
    const data = event.data
    const request = pending.get(data.id)
    if (!request) return
    pending.delete(data.id)

    if (data.type === 'error') {
      request.reject(new Error(data.message))
    } else if (data.type === 'ready') {
      modelReady = true
      request.resolve()
    } else {
      modelReady = true
      request.resolve(data.vector)
    }
  })

  instance.addEventListener('error', (event) => {
    console.error(event)
    resetWorker(new Error('Ошибка фонового потока модели. Повторите попытку.'))
  })

  worker = instance
  return instance
}

function sendToWorker(payload: { type: 'prepare' }): Promise<void>
function sendToWorker(payload: { type: 'embed'; text: string }): Promise<Float32Array>
function sendToWorker(
  payload: { type: 'prepare' } | { type: 'embed'; text: string },
): Promise<Float32Array | void> {
  return new Promise((resolve, reject) => {
    const id = nextRequestId++
    pending.set(id, { resolve, reject })
    getWorker().postMessage({ ...payload, id })
  })
}

export async function prepareModel(onStatus: (message: string) => void): Promise<void> {
  await ensureAccess()
  if (!modelReady) {
    onStatus('Подготовка локальной модели…')
  }
  await sendToWorker({ type: 'prepare' })
}

export async function embed(
  text: string,
  onStatus: (message: string) => void,
): Promise<Float32Array> {
  await ensureAccess()
  if (!modelReady) {
    onStatus('Подготовка локальной модели…')
  }
  return sendToWorker({ type: 'embed', text })
}

async function readFilePassages(file: File): Promise<Passage[]> {
  if (!/\.pdf$/i.test(file.name)) {
    return split(await file.text())
  }

  const pdf = await import('pdfjs-dist')
  pdf.GlobalWorkerOptions.workerSrc = (
    await import('pdfjs-dist/build/pdf.worker.min.mjs?url')
  ).default

  const task = pdf.getDocument({ data: await file.arrayBuffer() })
  try {
    const doc = await task.promise
    const passages: Passage[] = []
    for (let pageNum = 1; pageNum <= doc.numPages; pageNum++) {
      const page = await doc.getPage(pageNum)
      const content = await page.getTextContent()
      const pageText = content.items
        .map((item) => ('str' in item ? item.str : ''))
        .join(' ')
      passages.push(...split(pageText, pageNum))
      page.cleanup()
      // Yield to the event loop between PDF pages so UI stays responsive.
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
    return passages
  } finally {
    await task.destroy()
  }
}

export async function build(
  file: File,
  onStatus: (message: string) => void,
): Promise<IndexedChunk[]> {
  const passages = await readFilePassages(file).catch(() => {
    throw new ReadError()
  })

  const chunks: IndexedChunk[] = []
  for (const [index, passage] of passages.entries()) {
    onStatus(`${file.name} · фрагмент ${index + 1} из ${passages.length}`)
    const vector = await embed(`passage: ${passage.text}`, onStatus)
    chunks.push({ ...passage, vector })
  }
  return chunks
}
