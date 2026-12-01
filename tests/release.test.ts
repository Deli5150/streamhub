import { describe, expect, it } from 'vitest'
import { changelogSection, compareVersions, isBeta, newestRelease, type GitHubRelease } from '@shared/release'

const release = (tag: string, extra: Partial<GitHubRelease> = {}): GitHubRelease => ({
  tag_name: tag,
  html_url: `https://github.com/o/streamhub/releases/tag/${tag}`,
  body: '## Fixes\n- Queue',
  assets: [
    { name: `StreamHub-${tag.slice(1)}.dmg`, browser_download_url: 'https://x/dmg', size: 1 },
    { name: `StreamHub-${tag.slice(1)}-mac.zip`, browser_download_url: 'https://x/zip', size: 2, digest: 'sha256:abc' },
    { name: `StreamHub-Setup-${tag.slice(1)}.exe`, browser_download_url: 'https://x/exe', size: 3 },
    { name: `StreamHub-${tag.slice(1)}-x86_64.AppImage`, browser_download_url: 'https://x/appimage', size: 4 },
    { name: `StreamHub-${tag.slice(1)}-Steam-Installer.sh`, browser_download_url: 'https://x/sh', size: 5 },
    { name: `StreamHub-${tag.slice(1)}.apk`, browser_download_url: 'https://x/apk', size: 6 },
    { name: `StreamHub-${tag.slice(1)}.ipa`, browser_download_url: 'https://x/ipa', size: 7 }
  ],
  ...extra
})

describe('compareVersions', () => {
  it('orders by number, not text', () => {
    expect(compareVersions('1.0.10', '1.0.9')).toBeGreaterThan(0)
    expect(compareVersions('v1.0.8', '1.0.8')).toBe(0)
    expect(compareVersions('1.0', '1.0.1')).toBeLessThan(0)
    expect(compareVersions('2.0.0', '1.9.9')).toBeGreaterThan(0)
  })
})

describe('compareVersions with betas', () => {
  it('puts betas before their release, in order', () => {
    expect(compareVersions('2.0.1-beta.1', '2.0.1')).toBeLessThan(0)
    expect(compareVersions('2.0.1-beta.10', '2.0.1-beta.2')).toBeGreaterThan(0)
    expect(compareVersions('2.0.1-beta.1', '2.0.0')).toBeGreaterThan(0)
    expect(compareVersions('v2.0.0', '1.0.22')).toBeGreaterThan(0)
    expect(isBeta('2.0.1-beta.1')).toBe(true)
    expect(isBeta('2.0.0')).toBe(false)
  })
})

// Newest first, as GitHub lists them.
const list = (): GitHubRelease[] => [
  release('v2.0.1-beta.2', { prerelease: true }),
  release('v2.0.1-beta.1', { prerelease: true }),
  release('v2.0.0'),
  release('v1.0.22', { prerelease: true }),
  release('v1.0.21', { prerelease: true })
]

describe('newestRelease', () => {
  it("picks this install's file", () => {
    expect(newestRelease([release('v1.0.8')], '1.0.7', false, 'mac-app')?.asset).toEqual({
      name: 'StreamHub-1.0.8-mac.zip',
      url: 'https://x/zip',
      size: 2,
      sha256: 'abc'
    })
    expect(newestRelease([release('v1.0.8')], '1.0.7', false, 'win-nsis')?.asset?.name).toBe('StreamHub-Setup-1.0.8.exe')
    expect(newestRelease([release('v1.0.8')], '1.0.7', false, 'steam')?.asset?.name).toBe('StreamHub-1.0.8-x86_64.AppImage')
    expect(newestRelease([release('v1.0.8')], '1.0.7', false, 'android')?.asset?.name).toBe('StreamHub-1.0.8.apk')
    expect(newestRelease([release('v1.0.8')], '1.0.7', false, 'none')?.asset).toBeUndefined()
  })

  it('reads beta file names', () => {
    expect(newestRelease(list(), '2.0.0', true, 'android')?.asset?.name).toBe('StreamHub-2.0.1-beta.2.apk')
    expect(newestRelease(list(), '2.0.0', true, 'mac-app')?.asset?.name).toBe('StreamHub-2.0.1-beta.2-mac.zip')
  })

  it('offers regular installs only regular releases', () => {
    expect(newestRelease(list(), '1.0.22', false, 'android')?.version).toBe('2.0.0')
    expect(newestRelease(list(), '2.0.0', false, 'android')).toBeNull()
  })

  it('offers betas when asked', () => {
    const r = newestRelease(list(), '2.0.0', true, 'android')
    expect(r?.version).toBe('2.0.1-beta.2')
    expect(r?.prerelease).toBe(true)
  })

  it('moves a beta install on to the release that follows it', () => {
    const withRelease = [release('v2.0.1'), ...list()]
    expect(newestRelease(withRelease, '2.0.1-beta.2', true, 'android')?.version).toBe('2.0.1')
    expect(newestRelease(withRelease, '2.0.1-beta.2', false, 'android')?.version).toBe('2.0.1')
  })

  it('skips drafts and versions that are not newer', () => {
    expect(newestRelease([release('v2.0.0', { draft: true })], '1.0.22', true, 'android')).toBeNull()
    expect(newestRelease(list(), '2.0.1-beta.2', true, 'android')).toBeNull()
  })
})

describe('changelogSection', () => {
  const md = '# Changelog\n\nintro\n\n## [1.0.8]\n\n### New\n- A\n\n## [1.0.7]\n\n- B\n'
  it("reads one version's notes", () => {
    expect(changelogSection(md, '1.0.8')).toBe('### New\n- A')
    expect(changelogSection(md, '1.0.7')).toBe('- B')
    expect(changelogSection(md, '9.9.9')).toBe('')
  })
})
