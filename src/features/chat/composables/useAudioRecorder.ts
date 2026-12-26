import { onUnmounted, ref } from 'vue'

export function useAudioRecorder(onRecorded: (file: File) => void, onError: (message: string) => void) {
  const recording = ref(false)
  const waiting = ref(false)

  let recorder: MediaRecorder | undefined
  let disposed = false

  function releaseStream(stream?: MediaStream) {
    stream?.getTracks().forEach((track) => track.stop())
  }

  async function toggleRecording() {
    if (recording.value) {
      if (recorder?.state === 'recording') {
        recorder.stop()
      }
      return
    }

    onError('')
    waiting.value = true
    let stream: MediaStream | undefined

    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      if (disposed) {
        releaseStream(stream)
        return
      }

      const mic = new MediaRecorder(stream)
      recorder = mic
      const parts: Blob[] = []

      mic.ondataavailable = (event) => {
        if (event.data.size > 0) {
          parts.push(event.data)
        }
      }

      mic.onerror = () => {
        onError('Запись прервалась')
        releaseStream(stream)
        recording.value = false
      }

      mic.onstop = () => {
        releaseStream(stream)
        recording.value = false
        if (!disposed && parts.length > 0) {
          const type = mic.mimeType || parts[0]!.type
          const ext = type.includes('mp4') ? 'm4a' : type.includes('ogg') ? 'ogg' : 'webm'
          onRecorded(new File(parts, `Запись-${Date.now()}.${ext}`, { type }))
        }
      }

      mic.start()
      recording.value = true
    } catch {
      releaseStream(stream)
      onError('Микрофон недоступен. Проверьте разрешения браузера и подключение микрофона.')
    } finally {
      waiting.value = false
    }
  }

  onUnmounted(() => {
    disposed = true
    releaseStream(recorder?.stream)
  })

  return {
    recording,
    waiting,
    toggleRecording,
  }
}
