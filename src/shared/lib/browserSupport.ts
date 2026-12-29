// DevMeAi needs folder access, which only desktop Chromium browsers give to a secure page.
export type BrowserProblem = 'mobile' | 'insecure' | 'unsupported'

export interface BrowserTraits {
  userAgent: string
  touchPoints: number
  secure: boolean
  hasDirectoryPicker: boolean
}

export function browserProblem(traits: BrowserTraits): BrowserProblem | null {
  const { userAgent, touchPoints } = traits
  // An iPad asks for the desktop site and calls itself a Macintosh, but it has a touch screen.
  if (/Android|iPhone|iPad|iPod|Mobile/.test(userAgent) || (/Macintosh/.test(userAgent) && touchPoints > 1)) {
    return 'mobile'
  }
  if (!traits.secure) return 'insecure'
  return traits.hasDirectoryPicker ? null : 'unsupported'
}
