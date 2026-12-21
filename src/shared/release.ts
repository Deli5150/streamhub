// Where StreamHub's updates come from: the GitHub repo's Releases (published by scripts/release.mjs).
// Shared by the desktop updater (main/updater.ts) and the phones (mobile/src/lib/updater.ts).

/** owner/name of the public GitHub repo. */
export const RELEASE_REPO = 'Deli5150/streamhub'
export const RELEASES_PAGE = `https://github.com/${RELEASE_REPO}/releases/latest`
export const LATEST_RELEASE_API = `https://api.github.com/repos/${RELEASE_REPO}/releases/latest`
/** The newest releases, betas (GitHub pre-releases) included: the updaters pick from these. */
export const RELEASES_API = `https://api.github.com/repos/${RELEASE_REPO}/releases?per_page=30`

/** The parts of GitHub's release JSON the updaters read. */
export interface GitHubRelease {
  tag_name: string
  name?: string
  body?: string
  html_url: string
  draft?: boolean
  prerelease?: boolean
  assets: Array<{ name: string; browser_download_url: string; size: number; digest?: string | null }>
}

/** What a new version offers this install: its version, notes and the file to download. */
export interface ReleaseInfo {
  version: string
  notes: string
  page: string
  /** A beta (published as a GitHub pre-release). */
  prerelease: boolean
  asset?: { name: string; url: string; size: number; sha256?: string }
}

/** Which file each kind of install updates from. */
export type InstallKind = 'mac-app' | 'win-nsis' | 'flatpak' | 'appimage' | 'steam' | 'android' | 'ios' | 'none'

const ASSET_PATTERNS: Record<InstallKind, RegExp | null> = {
  // Versions are 2.0.0 or, for betas, 2.0.1-beta.1.
  'mac-app': /^StreamHub-\d[\w.-]*-mac\.zip$/,
  'win-nsis': /^StreamHub-Setup-\d[\w.-]*\.exe$/,
  flatpak: /^StreamHub-\d[\w.-]*-x86_64\.flatpak$/,
  appimage: /^StreamHub-\d[\w.-]*-x86_64\.AppImage$/,
  steam: /^StreamHub-\d[\w.-]*-x86_64\.AppImage$/,
  android: /^StreamHub-\d[\w.-]*\.apk$/,
  // Downloaded to keep (Files), for sideloading again: an iPhone can't install it itself.
  ios: /^StreamHub-\d[\w.-]*\.ipa$/,
  none: null
}

/** "v2.0.1-beta.3" → main [2, 0, 1], pre ["beta", 3]. */
function parse(v: string): { main: number[]; pre: (string | number)[] } {
  const [main, ...rest] = v.replace(/^v/i, '').split('-')
  const pre = rest.join('-')
  return {
    main: main.split('.').map((n) => Number.parseInt(n, 10) || 0),
    pre: pre ? pre.split('.').map((p) => (/^\d+$/.test(p) ? Number(p) : p)) : []
  }
}

/**
 * Negative when a < b, positive when a > b, 0 when equal. Betas come before their release:
 * 2.0.1-beta.2 < 2.0.1-beta.10 < 2.0.1.
 */
export function compareVersions(a: string, b: string): number {
  const x = parse(a)
  const y = parse(b)
  for (let i = 0; i < Math.max(x.main.length, y.main.length); i++) {
    const d = (x.main[i] ?? 0) - (y.main[i] ?? 0)
    if (d) return d
  }
  if (!x.pre.length || !y.pre.length) return (x.pre.length ? -1 : 0) - (y.pre.length ? -1 : 0)
  for (let i = 0; i < Math.max(x.pre.length, y.pre.length); i++) {
    const p = x.pre[i]
    const q = y.pre[i]
    if (p === undefined) return -1
    if (q === undefined) return 1
    if (p === q) continue
    if (typeof p === 'number' && typeof q === 'number') return p - q
    return String(p) < String(q) ? -1 : 1
  }
  return 0
}

/** A beta version (2.0.1-beta.1). */
export const isBeta = (v: string): boolean => v.includes('-')

/**
 * The newest release newer than `current`, with the file for this kind of install (if it has one).
 * Betas (GitHub pre-releases) only when `beta`: a beta install keeps getting betas, and others
 * get them once Beta updates is on in Settings.
 */
export function newestRelease(releases: GitHubRelease[], current: string, beta: boolean, kind: InstallKind): ReleaseInfo | null {
  const release = releases
    .filter((r) => !r.draft && (beta || !r.prerelease))
    .filter((r) => compareVersions(r.tag_name, current) > 0)
    .sort((a, b) => compareVersions(b.tag_name, a.tag_name))[0]
  if (!release) return null
  const pattern = ASSET_PATTERNS[kind]
  const file = pattern ? release.assets.find((a) => pattern.test(a.name)) : undefined
  return {
    version: release.tag_name.replace(/^v/i, ''),
    notes: (release.body ?? '').trim(),
    page: release.html_url,
    prerelease: Boolean(release.prerelease),
    asset: file && {
      name: file.name,
      url: file.browser_download_url,
      size: file.size,
      sha256: file.digest?.startsWith('sha256:') ? file.digest.slice(7) : undefined
    }
  }
}

/** One version's section of CHANGELOG.md (from its "## [x.y.z]" heading to the next), or "" if it has none. */
export function changelogSection(changelog: string, version: string): string {
  const start = changelog.indexOf(`## [${version}]`)
  if (start < 0) return ''
  const rest = changelog.slice(start)
  const next = rest.indexOf('\n## [', 1)
  return (next > 0 ? rest.slice(0, next) : rest).split('\n').slice(1).join('\n').trim()
}
