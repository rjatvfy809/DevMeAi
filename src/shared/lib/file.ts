const TEXT_FILE_PATTERN = /\.(txt|md)$/i

export function isTextFile(file: File): boolean {
  return file.type.startsWith('text/') || TEXT_FILE_PATTERN.test(file.name)
}

export function readFileAsDataUrl(file: File, errorMessage = 'Не удалось открыть вложение.'): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(new Error(errorMessage))
    reader.readAsDataURL(file)
  })
}

export function downloadFile(file: File): void {
  const link = document.createElement('a')
  const url = URL.createObjectURL(file)
  link.href = url
  link.download = file.name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 30_000)
}
